import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { PostgresCollectorStore } from './postgres-collector.ts';
import { InstitutionalHttp } from './institutional-http.ts';
import { stableInstitutionalId } from './institutional-normalize.ts';
import { checkpointPg, emptyInstitutionalMetrics, finishInstitutionalMetricsPg, persistInstitutionalRawPg, stageInstitutionalSourceRecordPg, startInstitutionalMetricsPg } from './postgres-institutional-run.ts';
import {
  aggregateSenateExecutionRows, parseSenateContractualExpenses, parseSenateDocumentCommitments, parseSenateExecutionDetail, reconciledDetailedPhases,
  type SenateExecutionMovement, type SenateExecutionRow,
} from './senate-financial-execution.ts';

export { aggregateSenateExecutionRows, parseSenateContractualExpenses, parseSenateDocumentCommitments, parseSenateExecutionDetail, reconciledDetailedPhases, type SenateExecutionMovement, type SenateExecutionRow };

export interface SenateFinancialOptions { year?: number; rawDirectory?: string; ids?: string[]; limit?: number | null; dryRun?: boolean; force?: boolean; http?: InstitutionalHttp; progress?: (message: string) => void }

const normalizeNe = (value: string) => { const compact = value.replace(/\s/g, ''); const official = /(\d{4})NE0*(\d+)/i.exec(compact.replaceAll('/', '')); if (official) return `${official[1]!}NE${official[2]!.padStart(6, '0')}`; const portal = /NE0*(\d+)\/(\d{4})/i.exec(compact); return portal ? `${portal[2]!}NE${portal[1]!.padStart(6, '0')}` : null; };
const absoluteSenateUrl = (href: string) => new URL(href.replace(/^detalhe_documento\.asp/i, 'detalhaDocumento.asp'), 'https://www.senado.gov.br/transparencia/gestgov/recdesp/despesas/').href;

async function linkedCommitments(client: PoolClient, year: number | undefined, ids: string[] | undefined, limit: number) {
  const params: unknown[] = [];
  let yearWhere = '';
  if (year) { params.push(year); yearWhere = ` AND cm.commitment_year=$${params.length}`; }
  let filters = '';
  if (ids?.length) {
    const idPlaceholders = ids.map((_, i) => `$${params.length + i + 1}`).join(',');
    params.push(...ids);
    const snPlaceholders = ids.map((_, i) => `$${params.length + i + 1}`).join(',');
    params.push(...ids);
    filters = ` AND (c.id IN (${idPlaceholders}) OR substr(c.source_contract_id,11) IN (${snPlaceholders}))`;
  }
  params.push(limit);
  const sql = `SELECT * FROM (
    SELECT DISTINCT ON (cm.id) cm.*, c.source_contract_id, si.normalized_value AS supplier_document
    FROM civica_finance_poc.commitments cm
    JOIN civica_finance_poc.institutional_contracts c ON c.id=cm.contract_id
    JOIN civica_finance_poc.supplier_identifiers si ON si.supplier_id=cm.supplier_id AND si.identifier_type='cnpj' AND si.is_masked='0'
    WHERE cm.institution='SENADO' AND cm.source_system='senado_portal'${yearWhere}${filters}
    ORDER BY cm.id
  ) sub ORDER BY sub.commitment_year DESC LIMIT $${params.length}`;
  return (await client.query<Record<string, unknown>>(sql, params)).rows;
}

/** Porte do exercício financeiro vinculado do Senado: só empenhos já ligados a um contrato institucional conhecido. */
export async function collectSenateFinancialExecutionPostgres(options: SenateFinancialOptions) {
  const store = new PostgresCollectorStore();
  const rawDirectory = options.rawDirectory ?? (process.env.SENADOTRACKER_DATA_DIR ?? 'data');
  const scope = 'linked-commitments';
  const metrics = emptyInstitutionalMetrics();
  let runId: string | null = null;
  try {
    const commitments = await store.transaction(client => linkedCommitments(client, options.year, options.ids, options.limit ?? 250));
    if (!commitments.length) return { skipped: true, reason: 'no-linked-commitments' };
    const groups = new Map<string, Record<string, unknown>[]>();
    for (const commitment of commitments) { const key = `${commitment.supplier_document}:${commitment.commitment_year}`; groups.set(key, [...(groups.get(key) ?? []), commitment]); }

    runId = `pg:senado:${randomUUID()}`;
    await store.query(`INSERT INTO civica.ingestion_runs(id,source,started_at,status,parser_version,roster_complete) VALUES($1,'senado',$2,'running','collector-pg-senate-financial-v1',0)`, [runId, new Date().toISOString()]);
    await store.transaction(async client => { await startInstitutionalMetricsPg(client, runId!, 'senate-financial', scope); await checkpointPg(client, 'senate-financial', scope, { status: 'running' }); });

    const http = options.http ?? new InstitutionalHttp({ delayMs: 180 });
    const collected: Array<{ key: string; commitments: Record<string, unknown>[]; rows: SenateExecutionRow[]; rawId: string; fetchedAt: string; url: string }> = [];
    for (const [key, linked] of groups) {
      const [document, year] = key.split(':');
      const url = `https://www6g.senado.leg.br/transparencia/orcfin/despesas-contratuais/${year}/favorecido/${document}`;
      const response = await http.bytes(url, { Accept: 'text/html' });
      const raw = await store.transaction(client => persistInstitutionalRawPg(client, runId!, rawDirectory, response));
      const rawRows = parseSenateContractualExpenses(new TextDecoder().decode(response.bytes));
      const rows = aggregateSenateExecutionRows(rawRows);
      collected.push({ key, commitments: linked, rows, rawId: raw.rawId, fetchedAt: response.fetchedAt, url });
      metrics.requests++; metrics.bytes += response.bytes.length;
      options.progress?.(`${key}: ${rows.length} empenhos distintos (${rawRows.length} linhas financeiras)`);
    }
    const matched = collected.flatMap(group => group.commitments.map(commitment => ({ group, commitment, row: group.rows.find(row => row.commitmentNumber === normalizeNe(String(commitment.commitment_number))), detail: null as null | { movements: SenateExecutionMovement[]; rawId: string; fetchedAt: string } })).filter(item => item.row));

    for (const item of matched) {
      if (!item.row!.detailUrl) continue;
      try {
        const response = await http.bytes(absoluteSenateUrl(item.row!.detailUrl), { Accept: 'text/html' });
        const raw = await store.transaction(client => persistInstitutionalRawPg(client, runId!, rawDirectory, response));
        const movements = parseSenateExecutionDetail(new TextDecoder().decode(response.bytes), Number(item.commitment.commitment_year));
        item.detail = { movements, rawId: raw.rawId, fetchedAt: response.fetchedAt };
        metrics.requests++; metrics.bytes += response.bytes.length;
      } catch { metrics.apiEmptyResponses++; }
    }
    const movementUrls = [...new Set(matched.flatMap(item => item.detail?.movements.map(movement => movement.detailUrl).filter((url): url is string => Boolean(url)) ?? []))];
    const verified = new Map<string, string | null>();
    for (const url of movementUrls) {
      try {
        const response = await http.bytes(url, { Accept: 'text/html' });
        await store.transaction(client => persistInstitutionalRawPg(client, runId!, rawDirectory, response));
        const related = parseSenateDocumentCommitments(new TextDecoder().decode(response.bytes));
        verified.set(url, related.length === 1 ? related[0]! : null);
        metrics.requests++; metrics.bytes += response.bytes.length;
      } catch { verified.set(url, null); metrics.apiEmptyResponses++; }
    }
    for (const item of matched) if (item.detail) item.detail.movements = item.detail.movements.filter(movement => movement.detailUrl && verified.get(movement.detailUrl) === item.row!.commitmentNumber);

    metrics.recordsFetched = matched.reduce((sum, item) => sum + 2 + (item.detail?.movements.length || 1), 0);
    metrics.orphanCommitments = commitments.length - matched.length;

    if (options.dryRun) {
      await store.transaction(client => finishInstitutionalMetricsPg(client, runId!, 'senate-financial', scope, metrics, 'complete'));
      await store.query(`UPDATE civica.ingestion_runs SET status='failed',finished_at=$2,error='dry-run' WHERE id=$1`, [runId, new Date().toISOString()]).catch(() => {});
      await store.transaction(client => checkpointPg(client, 'senate-financial', scope, { status: 'pending', metadata: { dryRun: true, matched: matched.length } }));
      return { dryRun: true, matched: matched.length, metrics };
    }

    await store.transaction(async client => {
      const now = new Date().toISOString();
      await client.query(`INSERT INTO civica_finance_poc.institutional_collection_batches VALUES ($1,'SENADO','senado_siafi','financial_execution',NULL,NULL,$2,$3,$4,$5)`, [runId, now, metrics.orphanCommitments ? 'partial' : 'available', metrics.recordsFetched, JSON.stringify(metrics)]);
      for (const item of matched) {
        const row = item.row!;
        const record = await stageInstitutionalSourceRecordPg(client, {
          batchId: runId!, sourceSystem: 'senado_siafi', entityType: 'commitment_execution', externalKey: `${item.group.key}:${row.commitmentNumber}`,
          payload: { url: item.group.url, row, detailMovements: item.detail?.movements ?? [], note: 'Totais por NE são agregados. Documentos relacionados só substituem uma fase quando a ligação reversa é inequívoca e a soma líquida reconcilia exatamente com o total oficial.' },
          fetchedAt: item.group.fetchedAt, rawId: item.group.rawId,
        });
        await client.query('UPDATE civica_finance_poc.commitments SET committed_value_scaled=$1,link_evidence=$2,source_record_id=$3 WHERE id=$4', [row.committedScaled, row.detailUrl || item.group.url, record.id, String(item.commitment.id)]);
        await client.query("DELETE FROM civica_finance_poc.financial_movements WHERE commitment_id=$1 AND source_system IN ('senado_portal','senado_siafi')", [String(item.commitment.id)]);

        const expected: Record<SenateExecutionMovement['phase'], number> = { commitment: row.committedScaled, liquidation: row.liquidatedScaled, payment: row.paidScaled };
        const detailMovements = item.detail?.movements ?? [];
        const reconciled = reconciledDetailedPhases(detailMovements, expected);
        const detailedPhases = reconciled.accepted;
        metrics.valueConflicts += reconciled.conflicts.length;
        for (const phase of reconciled.conflicts) {
          const observed = detailMovements.filter(movement => movement.phase === phase).reduce((sum, movement) => sum + movement.amountSignedScaled, 0);
          const issueKind = `detail_${phase}_does_not_reconcile`;
          await client.query(
            `INSERT INTO civica_finance_poc.financial_reconciliation_issues(id,institution,contract_id,commitment_id,source_system,issue_kind,expected_scaled,observed_scaled,value_scale,status,evidence,observed_at) VALUES ($1,'SENADO',$2,$3,'senado_siafi',$4,$5,$6,2,'open',$7,$8) ON CONFLICT(source_system,issue_kind,commitment_id) DO UPDATE SET expected_scaled=excluded.expected_scaled,observed_scaled=excluded.observed_scaled,status='open',evidence=excluded.evidence,observed_at=excluded.observed_at`,
            [stableInstitutionalId('financial_issue', 'senado_siafi', String(item.commitment.id), issueKind), String(item.commitment.contract_id), String(item.commitment.id), issueKind, expected[phase], observed, JSON.stringify({ phase, commitmentNumber: row.commitmentNumber, documents: detailMovements.filter(movement => movement.phase === phase).map(movement => movement.sourceId) }), item.group.fetchedAt],
          );
        }
        for (const [phase, amount] of Object.entries(expected) as [SenateExecutionMovement['phase'], number][]) {
          if (detailedPhases.has(phase)) continue;
          const sourceId = `${row.commitmentNumber}:${phase}:aggregate`;
          await client.query(
            `INSERT INTO civica_finance_poc.financial_movements(id,commitment_id,source_system,source_movement_id,phase,movement_kind,movement_year,occurred_at,currency,amount_signed_scaled,value_scale,restos_a_pagar,source_record_id) VALUES ($1,$2,'senado_siafi',$3,$4,'agregado oficial por NE; exercício do movimento e restos a pagar não separáveis',$5,NULL,'BRL',$6,2,false,$7) ON CONFLICT(id) DO UPDATE SET source_system=excluded.source_system,source_movement_id=excluded.source_movement_id,movement_kind=excluded.movement_kind,amount_signed_scaled=excluded.amount_signed_scaled,restos_a_pagar=excluded.restos_a_pagar,source_record_id=excluded.source_record_id`,
            [stableInstitutionalId('movement', 'senado_siafi', sourceId), String(item.commitment.id), sourceId, phase, Number(item.commitment.commitment_year), amount, record.id],
          );
          metrics.recordsInserted++;
        }
        for (const movement of detailMovements.filter(movement => detailedPhases.has(movement.phase))) {
          const sourceId = `${row.commitmentNumber}:${movement.sourceId}`;
          await client.query(
            `INSERT INTO civica_finance_poc.financial_movements(id,commitment_id,source_system,source_movement_id,phase,movement_kind,movement_year,occurred_at,currency,amount_signed_scaled,value_scale,restos_a_pagar,source_record_id) VALUES ($1,$2,'senado_siafi',$3,$4,$5,$6,$7,'BRL',$8,2,$9,$10) ON CONFLICT(id) DO UPDATE SET source_system=excluded.source_system,source_movement_id=excluded.source_movement_id,phase=excluded.phase,movement_kind=excluded.movement_kind,movement_year=excluded.movement_year,occurred_at=excluded.occurred_at,amount_signed_scaled=excluded.amount_signed_scaled,restos_a_pagar=excluded.restos_a_pagar,source_record_id=excluded.source_record_id`,
            [stableInstitutionalId('movement', 'senado_siafi', sourceId), String(item.commitment.id), sourceId, movement.phase, movement.kind, movement.movementYear, movement.occurredAt, movement.amountSignedScaled, movement.restosAPagar, record.id],
          );
          metrics.recordsInserted++;
        }
      }
      await client.query(`INSERT INTO civica_finance_poc.active_institutional_publications VALUES ('SENADO','senado_siafi','financial_execution',$1) ON CONFLICT(institution,source_system,dataset) DO UPDATE SET batch_id=excluded.batch_id`, [runId]);
      await client.query("UPDATE civica.ingestion_runs SET status='published',finished_at=$1,expected_count=$2,roster_complete=1,reconciliation_json=$3 WHERE id=$4", [now, metrics.recordsFetched, JSON.stringify(metrics), runId]);
    });
    await store.transaction(client => finishInstitutionalMetricsPg(client, runId!, 'senate-financial', scope, metrics, 'complete'));
    await store.transaction(client => checkpointPg(client, 'senate-financial', scope, { status: 'complete', metadata: { runId, matched: matched.length } }));
    return { runId, matched: matched.length, metrics };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (runId) {
      try { await store.transaction(client => finishInstitutionalMetricsPg(client, runId!, 'senate-financial', scope, metrics, 'failed', message)); } catch {}
      await store.query("UPDATE civica.ingestion_runs SET status='failed',finished_at=$2,error=$3 WHERE id=$1", [runId, new Date().toISOString(), message]).catch(() => {});
      await store.transaction(client => checkpointPg(client, 'senate-financial', scope, { status: 'failed', error: message })).catch(() => {});
    }
    throw error;
  } finally {
    await store.pool.end();
  }
}
