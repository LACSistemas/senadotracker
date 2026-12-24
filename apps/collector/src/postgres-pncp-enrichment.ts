import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { PostgresCollectorStore } from './postgres-collector.ts';
import { InstitutionalHttp } from './institutional-http.ts';
import { requireArray, requireRecord } from './institutional-normalize.ts';
import { checkpointPg, emptyInstitutionalMetrics, finishInstitutionalMetricsPg, startInstitutionalMetricsPg, persistInstitutionalRawPg, stageInstitutionalSourceRecordPg } from './postgres-institutional-run.ts';
import { normalizeSupplierIdentifier } from '@senadotracker/domain';

const api = 'https://pncp.gov.br/api/consulta/v1';
const houses = [{ institution: 'CAMARA', cnpj: '00530352000159' }, { institution: 'SENADO', cnpj: '00530279000115' }] as const;
const digits = (value: unknown) => String(value ?? '').replace(/\D/g, '').replace(/^0+/, '') || '0';
const field = (row: Record<string, unknown>, key: string) => row[key] == null ? null : String(row[key]).trim() || null;
export interface PncpOptions { from: string; to: string; rawDirectory?: string; limit?: number | null; dryRun?: boolean; http?: InstitutionalHttp; progress?: (message: string) => void }

/** Descoberta não bloqueante. Só vincula quando Casa, ano, número e fornecedor forte formam um único contrato local. */
export async function collectPncpEnrichmentPostgres(options: PncpOptions) {
  const store = new PostgresCollectorStore();
  const results: unknown[] = [];
  const http = options.http ?? new InstitutionalHttp({ delayMs: 180, maxAttempts: 4 });
  const rawDirectory = options.rawDirectory ?? (process.env.SENADOTRACKER_DATA_DIR ?? 'data');
  try {
    for (const house of houses) {
      const runId = `pg:${house.institution === 'CAMARA' ? 'camara' : 'senado'}:${randomUUID()}`;
      const collector = 'pncp-enrichment', scope = `${house.institution.toLowerCase()}:${options.from}:${options.to}`, metrics = emptyInstitutionalMetrics();
      await store.query(`INSERT INTO civica.ingestion_runs(id,source,started_at,status,parser_version,roster_complete) VALUES($1,$2,$3,'running','collector-pg-pncp-enrichment-v1',0)`, [runId, house.institution === 'CAMARA' ? 'camara' : 'senado', new Date().toISOString()]);
      await store.transaction(async client => { await startInstitutionalMetricsPg(client, runId, collector, scope); await checkpointPg(client, collector, scope, { status: 'running' }); });
      try {
        const rows: Record<string, unknown>[] = [];
        const pages: { rows: Record<string, unknown>[]; rawId: string; fetchedAt: string }[] = [];
        let page = 1, totalPages = 1;
        do {
          const query = new URLSearchParams({ dataInicial: options.from.replaceAll('-', ''), dataFinal: options.to.replaceAll('-', ''), cnpjOrgao: house.cnpj, pagina: String(page), tamanhoPagina: '500' });
          const response = await http.bytes(`${api}/contratos/atualizacao?${query}`);
          const raw = await store.transaction(client => persistInstitutionalRawPg(client, runId, rawDirectory, response));
          const payload = requireRecord(JSON.parse(new TextDecoder().decode(response.bytes)), 'página PNCP');
          const current = requireArray(payload.data, 'dados PNCP').map(value => requireRecord(value, 'contrato PNCP'));
          metrics.requests++; metrics.bytes += response.bytes.length; rows.push(...current); pages.push({ rows: current, rawId: raw.rawId, fetchedAt: response.fetchedAt });
          totalPages = Math.max(1, Number(payload.totalPaginas ?? 1)); page++;
          if (options.limit && rows.length >= options.limit) break;
        } while (page <= totalPages);
        const selected = options.limit ? rows.slice(0, options.limit) : rows;
        metrics.recordsFetched = selected.length;

        const matches = await store.transaction(async client => Promise.all(selected.map(async pncp => {
          const supplier = normalizeSupplierIdentifier(field(pncp, 'niFornecedor') ?? '');
          if (supplier.validationStatus !== 'valid') return { pncp, local: [] as { id: string; contract_number: string | null }[] };
          const pncpNumber = String(pncp.numeroContratoEmpenho ?? '').split('/')[0];
          const result = await client.query<{ id: string; contract_number: string | null }>(
            `SELECT DISTINCT c.id,c.contract_number FROM civica_finance_poc.institutional_contracts c JOIN civica_finance_poc.supplier_identifiers i ON i.supplier_id=c.supplier_id WHERE c.institution=$1 AND c.contract_year=$2 AND i.identifier_type=$3 AND i.normalized_value=$4 AND i.validation_status='valid'`,
            [house.institution, Number(pncp.anoContrato), supplier.type, supplier.normalizedValue],
          );
          const local = result.rows.filter(contract => digits(contract.contract_number) === digits(pncpNumber));
          return { pncp, local };
        })));

        if (options.dryRun) {
          await store.query(`UPDATE civica.ingestion_runs SET status='failed',finished_at=$2,error='dry-run' WHERE id=$1`, [runId, new Date().toISOString()]).catch(() => {});
          await store.transaction(client => finishInstitutionalMetricsPg(client, runId, collector, scope, metrics, 'complete'));
          await store.transaction(client => checkpointPg(client, collector, scope, { status: 'pending', metadata: { dryRun: true, records: selected.length } }));
          results.push({ institution: house.institution, dryRun: true, records: selected.length });
          continue;
        }

        await store.transaction(async client => {
          const now = new Date().toISOString();
          await client.query(`INSERT INTO civica_finance_poc.institutional_collection_batches VALUES ($1,$2,'pncp','contract_enrichment',$3,$4,$5,'available',$6,$7)`, [runId, house.institution, options.from, options.to, now, selected.length, JSON.stringify(metrics)]);
          let offset = 0;
          for (const pageInfo of pages) for (const pncp of pageInfo.rows) {
            if (offset++ >= selected.length) break;
            const control = field(pncp, 'numeroControlePNCP') ?? `${house.cnpj}:${field(pncp, 'anoContrato')}:${field(pncp, 'sequencialContrato')}`;
            await stageInstitutionalSourceRecordPg(client, { batchId: runId, sourceSystem: 'pncp', entityType: 'contract_enrichment', externalKey: control, payload: pncp, sourceUpdatedAt: field(pncp, 'dataAtualizacaoGlobal') ?? field(pncp, 'dataAtualizacao'), fetchedAt: pageInfo.fetchedAt, rawId: pageInfo.rawId });
          }
          for (const match of matches) {
            if (match.local.length === 1) { await client.query('UPDATE civica_finance_poc.institutional_contracts SET pncp_control_number=$1 WHERE id=$2 AND pncp_control_number IS NULL', [field(match.pncp, 'numeroControlePNCP'), match.local[0]!.id]); metrics.recordsUpdated++; }
            else if (match.local.length > 1) metrics.valueConflicts++;
          }
          await client.query(`INSERT INTO civica_finance_poc.active_institutional_publications VALUES ($1,'pncp','contract_enrichment',$2) ON CONFLICT(institution,source_system,dataset) DO UPDATE SET batch_id=excluded.batch_id`, [house.institution, runId]);
          await client.query("UPDATE civica.ingestion_runs SET status='published',finished_at=$1,expected_count=$2,roster_complete=1,reconciliation_json=$3 WHERE id=$4", [now, selected.length, JSON.stringify(metrics), runId]);
        });

        await store.transaction(client => finishInstitutionalMetricsPg(client, runId, collector, scope, metrics, 'complete'));
        await store.transaction(client => checkpointPg(client, collector, scope, { status: 'complete', metadata: { records: selected.length, matched: metrics.recordsUpdated, conflicts: metrics.valueConflicts } }));
        results.push({ institution: house.institution, runId, records: selected.length, matched: metrics.recordsUpdated, conflicts: metrics.valueConflicts });
        options.progress?.(`${house.institution}: ${selected.length} contratos PNCP; ${metrics.recordsUpdated} vínculos inequívocos`);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        try { await store.transaction(client => finishInstitutionalMetricsPg(client, runId, collector, scope, metrics, 'failed', message)); } catch {}
        await store.query("UPDATE civica.ingestion_runs SET status='failed',finished_at=$2,error=$3 WHERE id=$1", [runId, new Date().toISOString(), message]).catch(() => {});
        await store.transaction(client => checkpointPg(client, collector, scope, { status: 'pending', error: message, metadata: { nonBlocking: true } }));
        results.push({ institution: house.institution, pending: true, error: message });
      }
    }
    return { nonBlocking: true, results };
  } finally {
    await store.pool.end();
  }
}
