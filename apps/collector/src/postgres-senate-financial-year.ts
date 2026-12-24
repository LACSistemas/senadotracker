import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { PostgresCollectorStore } from './postgres-collector.ts';
import { InstitutionalHttp } from './institutional-http.ts';
import { stableInstitutionalId } from './institutional-normalize.ts';
import { checkpointPg, emptyInstitutionalMetrics, finishInstitutionalMetricsPg, getCheckpointPg, persistInstitutionalRawPg, stageInstitutionalSourceRecordPg, startInstitutionalMetricsPg } from './postgres-institutional-run.ts';
import { aggregateSenateExecutionRows, parseSenateContractualExpenses, parseSenateExecutionDetail, type SenateExecutionRow, type SenateExecutionMovement } from './senate-financial-execution.ts';

export interface SenateFinancialYearOptions { year: number; rawDirectory?: string; limit?: number | null; ids?: string[]; dryRun?: boolean; force?: boolean; resume?: boolean; http?: InstitutionalHttp; progress?: (message: string) => void }
const base = 'https://www6g.senado.leg.br/transparencia/orcfin/despesas-contratuais';
const absolute = (href: string) => new URL(href.replace(/^detalhe_documento\.asp/i, 'detalhaDocumento.asp'), 'https://www.senado.gov.br/transparencia/gestgov/recdesp/despesas/').href;
const normalizeNe = (value: string) => { const m = /(\d{4})NE0*(\d+)/i.exec(value.replace(/\s|\//g, '')); return m ? `${m[1]}NE${m[2]!.padStart(6, '0')}` : null; };

/** Porte do exercício financeiro anual por favorecido do Senado, sem exigir que o contrato seja do mesmo ano. */
export async function collectSenateFinancialYearPostgres(options: SenateFinancialYearOptions) {
  const store = new PostgresCollectorStore();
  const rawDirectory = options.rawDirectory ?? (process.env.SENADOTRACKER_DATA_DIR ?? 'data');
  const scope = `${options.year}`;
  const metrics = emptyInstitutionalMetrics();
  let runId: string | null = null;
  try {
    const prior = await store.transaction(client => getCheckpointPg(client, 'senate-financial-year', scope));
    if (options.resume && !options.force && prior?.status === 'complete') return { skipped: true, reason: 'up-to-date', year: options.year };

    runId = `pg:senado:${randomUUID()}`;
    await store.query(`INSERT INTO civica.ingestion_runs(id,source,started_at,status,parser_version,roster_complete) VALUES($1,'senado',$2,'running','collector-pg-senate-financial-year-v1',0)`, [runId, new Date().toISOString()]);
    const http = options.http ?? new InstitutionalHttp({ delayMs: 150, maxAttempts: 4 });
    await store.transaction(async client => { await startInstitutionalMetricsPg(client, runId!, 'senate-financial-year', scope); await checkpointPg(client, 'senate-financial-year', scope, { status: 'running' }); });

    const docs = await store.transaction(client => client.query<Record<string, unknown>>(
      `SELECT DISTINCT si.normalized_value AS document, s.canonical_name AS name FROM civica_finance_poc.supplier_identifiers si JOIN civica_finance_poc.suppliers s ON s.id=si.supplier_id JOIN civica_finance_poc.supplier_roles r ON r.supplier_id=s.id WHERE si.identifier_type='cnpj' AND si.validation_status='valid' AND si.is_masked='0' AND r.institution='SENADO' ORDER BY si.normalized_value`,
    ).then(result => result.rows));
    const selectedBase = options.ids?.length ? docs.filter(row => options.ids!.includes(String(row.document))) : docs;
    const selected = options.limit ? selectedBase.slice(0, options.limit) : selectedBase;
    const collected: Array<{ doc: string; rows: SenateExecutionRow[]; rawId: string; url: string; fetchedAt: string; details: { ne: string; movements: SenateExecutionMovement[] }[] }> = [];
    const concurrency = Math.max(1, Math.min(options.limit ? options.limit : 6, 6));
    let cursor = 0;
    const worker = async () => {
      while (cursor < selected.length) {
        const item = selected[cursor++]!, doc = String(item.document), url = `${base}/${options.year}/favorecido/${doc}`;
        try {
          const response = await http.bytes(url, { Accept: 'text/html' });
          const raw = await store.transaction(client => persistInstitutionalRawPg(client, runId!, rawDirectory, response));
          const rows = aggregateSenateExecutionRows(parseSenateContractualExpenses(new TextDecoder().decode(response.bytes)));
          metrics.requests++; metrics.bytes += response.bytes.length;
          const details: { ne: string; movements: SenateExecutionMovement[] }[] = [];
          for (const row of rows) {
            if (row.paidScaled === 0 || !row.detailUrl) continue;
            try {
              const detailUrl = absolute(row.detailUrl);
              const detailResponse = await http.bytes(detailUrl, { Accept: 'text/html' });
              await store.transaction(client => persistInstitutionalRawPg(client, runId!, rawDirectory, detailResponse));
              const movements = parseSenateExecutionDetail(new TextDecoder().decode(detailResponse.bytes), options.year).filter(m => m.phase === 'payment' && m.movementYear === options.year);
              if (movements.length) { details.push({ ne: row.commitmentNumber, movements }); metrics.requests++; metrics.bytes += detailResponse.bytes.length; }
            } catch { metrics.apiEmptyResponses++; }
          }
          collected.push({ doc, rows, rawId: raw.rawId, url, fetchedAt: response.fetchedAt, details });
          options.progress?.(`${doc}: ${rows.length} NEs, ${details.reduce((n, x) => n + x.movements.length, 0)} pagamentos datados em ${options.year}`);
        } catch { metrics.apiEmptyResponses++; }
      }
    };
    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    const dated = collected.flatMap(item => item.details.flat());
    metrics.recordsFetched = dated.length;
    if (metrics.requests === 0) throw new Error('Fonte financeira anual do Senado indisponível; lote não publicado');

    if (options.dryRun) {
      await store.transaction(client => finishInstitutionalMetricsPg(client, runId!, 'senate-financial-year', scope, metrics, 'complete'));
      await store.query(`UPDATE civica.ingestion_runs SET status='failed',finished_at=$2,error='dry-run' WHERE id=$1`, [runId, new Date().toISOString()]).catch(() => {});
      await store.transaction(client => checkpointPg(client, 'senate-financial-year', scope, { status: 'pending', metadata: { dryRun: true, documents: selected.length, datedPayments: dated.length } }));
      return { dryRun: true, documents: selected.length, datedPayments: dated.length, metrics };
    }

    await store.transaction(async client => {
      const now = new Date().toISOString();
      await client.query(`INSERT INTO civica_finance_poc.institutional_collection_batches VALUES ($1,'SENADO','senado_siafi','financial_year',$2,$3,$4,$5,$6,$7)`, [runId, `${options.year}-01-01`, `${options.year}-12-31`, now, metrics.apiEmptyResponses ? 'partial' : 'available', metrics.recordsFetched, JSON.stringify(metrics)]);
      for (const item of collected) {
        for (const detail of item.details) {
          const ne = normalizeNe(detail.ne);
          if (!ne) continue;
          for (const movement of detail.movements) {
            const supplier = (await client.query<{ supplier_id: string }>("SELECT supplier_id FROM civica_finance_poc.supplier_identifiers WHERE identifier_type='cnpj' AND normalized_value=$1 AND validation_status='valid' AND is_masked='0' LIMIT 1", [item.doc])).rows[0];
            const commitmentYear = Number(ne.slice(0, 4)) || options.year;
            const commitmentKey = `${options.year}:annual:${ne}`;
            const existing = (await client.query<{ id: string }>("SELECT id FROM civica_finance_poc.commitments WHERE source_system='senado_siafi' AND source_commitment_id=$1", [commitmentKey])).rows[0];
            const commitmentId = existing?.id ?? stableInstitutionalId('commitment', 'senado_siafi', options.year, ne);
            const record = await stageInstitutionalSourceRecordPg(client, { batchId: runId!, sourceSystem: 'senado_siafi', entityType: 'financial_payment_year', externalKey: `${item.doc}:${movement.sourceId}`, payload: { document: item.doc, ne, movement }, fetchedAt: item.fetchedAt, rawId: item.rawId });
            if (!existing) await client.query(
              `INSERT INTO civica_finance_poc.commitments(id,institution,source_system,source_commitment_id,contract_id,supplier_id,commitment_number,commitment_year,issued_at,currency,committed_value_scaled,value_scale,status,link_evidence,source_record_id) VALUES ($1,'SENADO','senado_siafi',$2,NULL,$3,$4,$5,NULL,'BRL',NULL,2,'direct_financial_year',$6,$7)
               ON CONFLICT(id) DO UPDATE SET source_system=excluded.source_system,source_commitment_id=excluded.source_commitment_id,supplier_id=coalesce(excluded.supplier_id,civica_finance_poc.commitments.supplier_id),commitment_number=excluded.commitment_number,commitment_year=excluded.commitment_year,link_evidence=excluded.link_evidence,source_record_id=excluded.source_record_id`,
              [commitmentId, commitmentKey, supplier?.supplier_id ?? null, ne, commitmentYear, item.url, record.id],
            );
            else if (supplier?.supplier_id) await client.query('UPDATE civica_finance_poc.commitments SET supplier_id=$1,source_record_id=$2 WHERE id=$3', [supplier.supplier_id, record.id, commitmentId]);
            await client.query(
              `INSERT INTO civica_finance_poc.financial_movements(id,commitment_id,source_system,source_movement_id,phase,movement_kind,movement_year,occurred_at,currency,amount_signed_scaled,value_scale,restos_a_pagar,source_record_id) VALUES ($1,$2,'senado_siafi',$3,'payment',$4,$5,$6,'BRL',$7,2,$8,$9) ON CONFLICT(id) DO UPDATE SET source_system=excluded.source_system,source_movement_id=excluded.source_movement_id,movement_kind=excluded.movement_kind,occurred_at=excluded.occurred_at,movement_year=excluded.movement_year,amount_signed_scaled=excluded.amount_signed_scaled,source_record_id=excluded.source_record_id`,
              [stableInstitutionalId('movement', 'senado_siafi', 'year', options.year, movement.sourceId), commitmentId, movement.sourceId, movement.kind, movement.movementYear, movement.occurredAt, movement.amountSignedScaled, movement.restosAPagar, record.id],
            );
            metrics.recordsInserted++;
          }
        }
      }
      await client.query(`INSERT INTO civica_finance_poc.active_institutional_publications VALUES ('SENADO','senado_siafi','financial_year',$1) ON CONFLICT(institution,source_system,dataset) DO UPDATE SET batch_id=excluded.batch_id`, [runId]);
      await client.query("UPDATE civica.ingestion_runs SET status='published',finished_at=$1,expected_count=$2,roster_complete=1,reconciliation_json=$3 WHERE id=$4", [now, metrics.recordsFetched, JSON.stringify(metrics), runId]);
    });
    await store.transaction(client => finishInstitutionalMetricsPg(client, runId!, 'senate-financial-year', scope, metrics, 'complete'));
    await store.transaction(client => checkpointPg(client, 'senate-financial-year', scope, { status: 'complete', metadata: { runId, documents: selected.length, datedPayments: dated.length } }));
    return { runId, documents: selected.length, datedPayments: dated.length, metrics };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (runId) {
      try { await store.transaction(client => finishInstitutionalMetricsPg(client, runId!, 'senate-financial-year', scope, metrics, 'failed', message)); } catch {}
      await store.query("UPDATE civica.ingestion_runs SET status='failed',finished_at=$2,error=$3 WHERE id=$1", [runId, new Date().toISOString(), message]).catch(() => {});
      await store.transaction(client => checkpointPg(client, 'senate-financial-year', scope, { status: 'failed', error: message })).catch(() => {});
    }
    throw error;
  } finally {
    await store.pool.end();
  }
}
