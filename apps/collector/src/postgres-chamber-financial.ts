import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { PostgresCollectorStore } from './postgres-collector.ts';
import { InstitutionalHttp } from './institutional-http.ts';
import { stableInstitutionalId } from './institutional-normalize.ts';
import { checkpointPg, emptyInstitutionalMetrics, finishInstitutionalMetricsPg, persistInstitutionalRawPg, stageInstitutionalSourceRecordPg, startInstitutionalMetricsPg } from './postgres-institutional-run.ts';
import { parseChamberFinancialPage, type ChamberFinancialMovement } from './chamber-financial-execution.ts';

export interface ChamberFinancialOptions { year?: number; financialYear?: number; rawDirectory?: string; limit?: number | null; dryRun?: boolean; resume?: boolean; force?: boolean; http?: InstitutionalHttp; progress?: (message: string) => void }

async function pendingCommitments(client: PoolClient, limit: number, force: boolean, year?: number) {
  const params: unknown[] = [];
  let yearWhere = '';
  if (year) { params.push(year); yearWhere = ` AND c.commitment_year=$${params.length}`; }
  const forceWhere = force ? '' : `AND NOT EXISTS(SELECT 1 FROM civica_finance_poc.institutional_source_records done WHERE done.source_system='camara_financeiro' AND done.entity_type='commitment_execution' AND done.external_key=c.source_commitment_id AND done.fetched_at>=origin.fetched_at)`;
  params.push(limit);
  const sql = `SELECT c.* FROM civica_finance_poc.commitments c JOIN civica_finance_poc.institutional_source_records origin ON origin.id=c.source_record_id WHERE c.institution='CAMARA' AND c.link_evidence IS NOT NULL${yearWhere} ${forceWhere} ORDER BY c.commitment_year DESC,c.commitment_number LIMIT $${params.length}`;
  return (await client.query<Record<string, unknown>>(sql, params)).rows;
}

/** Porte do exercício financeiro vinculado (empenhos já ligados a um contrato institucional conhecido). */
export async function collectChamberFinancialExecutionPostgres(options: ChamberFinancialOptions) {
  const store = new PostgresCollectorStore();
  const rawDirectory = options.rawDirectory ?? (process.env.SENADOTRACKER_DATA_DIR ?? 'data');
  const scope = options.financialYear ? `financial-year:${options.financialYear}` : 'linked-commitments';
  const metrics = emptyInstitutionalMetrics();
  let runId: string | null = null;
  try {
    const commitments = await store.transaction(client => pendingCommitments(client, options.limit ?? 25, Boolean(options.force), options.financialYear ? undefined : options.year));
    if (!commitments.length) return { skipped: true, reason: 'up-to-date' };
    runId = `pg:camara:${randomUUID()}`;
    await store.query(`INSERT INTO civica.ingestion_runs(id,source,started_at,status,parser_version,roster_complete) VALUES($1,'camara',$2,'running','collector-pg-chamber-financial-v1',0)`, [runId, new Date().toISOString()]);
    await store.transaction(async client => { await startInstitutionalMetricsPg(client, runId!, 'chamber-financial', scope); await checkpointPg(client, 'chamber-financial', scope, { status: 'running' }); });

    const http = options.http ?? new InstitutionalHttp({ delayMs: 180 });
    const collected: { commitment: Record<string, unknown>; movements: ChamberFinancialMovement[]; rawId: string; fetchedAt: string; url: string }[] = [];
    for (const commitment of commitments) {
      const url = String(commitment.link_evidence);
      try {
        const response = await http.bytes(url, { Accept: 'text/html' });
        const raw = await store.transaction(client => persistInstitutionalRawPg(client, runId!, rawDirectory, response));
        const movements = parseChamberFinancialPage(new TextDecoder('utf-8').decode(response.bytes));
        metrics.requests++; metrics.bytes += response.bytes.length;
        collected.push({ commitment, movements, rawId: raw.rawId, fetchedAt: response.fetchedAt, url });
        options.progress?.(`${commitment.commitment_number}: ${movements.length} movimentos`);
      } catch { metrics.apiEmptyResponses++; }
    }
    const eligible = (item: typeof collected[number]) => options.financialYear ? item.movements.filter(m => m.movementYear === options.financialYear) : item.movements;
    metrics.recordsFetched = collected.reduce((sum, item) => sum + eligible(item).length, 0);
    if (!collected.length) throw new Error('Nenhuma execução financeira vinculada disponível');

    if (options.dryRun) {
      await store.transaction(client => finishInstitutionalMetricsPg(client, runId!, 'chamber-financial', scope, metrics, 'complete'));
      await store.query(`UPDATE civica.ingestion_runs SET status='failed',finished_at=$2,error='dry-run' WHERE id=$1`, [runId, new Date().toISOString()]).catch(() => {});
      await store.transaction(client => checkpointPg(client, 'chamber-financial', scope, { status: 'pending', metadata: { dryRun: true, commitments: collected.length } }));
      return { dryRun: true, commitments: collected.length, movements: metrics.recordsFetched };
    }

    await store.transaction(async client => {
      const now = new Date().toISOString();
      await client.query(`INSERT INTO civica_finance_poc.institutional_collection_batches VALUES ($1,'CAMARA','camara_financeiro','financial_execution',NULL,NULL,$2,$3,$4,$5)`, [runId, now, metrics.apiEmptyResponses ? 'partial' : 'available', metrics.recordsFetched, JSON.stringify(metrics)]);
      for (const item of collected) {
        const itemMovements = eligible(item);
        const record = await stageInstitutionalSourceRecordPg(client, { batchId: runId!, sourceSystem: 'camara_financeiro', entityType: 'commitment_execution', externalKey: String(item.commitment.source_commitment_id), payload: { url: item.url, movements: itemMovements, financialYear: options.financialYear ?? null }, fetchedAt: item.fetchedAt, rawId: item.rawId });
        for (const movement of itemMovements) {
          const sourceId = `${item.commitment.source_commitment_id}:${movement.phase}:${movement.document}:${movement.amountScaled}`;
          const id = stableInstitutionalId('movement', 'camara_financeiro', sourceId);
          await client.query(
            `INSERT INTO civica_finance_poc.financial_movements(id,commitment_id,source_system,source_movement_id,phase,movement_kind,movement_year,occurred_at,currency,amount_signed_scaled,value_scale,restos_a_pagar,source_record_id) VALUES ($1,$2,'camara_financeiro',$3,$4,$5,$6,$7,'BRL',$8,2,$9,$10) ON CONFLICT(id) DO UPDATE SET source_system=excluded.source_system,source_movement_id=excluded.source_movement_id,movement_kind=excluded.movement_kind,occurred_at=excluded.occurred_at,amount_signed_scaled=excluded.amount_signed_scaled,restos_a_pagar=excluded.restos_a_pagar,source_record_id=excluded.source_record_id`,
            [id, String(item.commitment.id), sourceId, movement.phase, movement.kind, movement.movementYear, movement.occurredAt, movement.amountScaled, movement.movementYear !== Number(item.commitment.commitment_year), record.id],
          );
          metrics.recordsInserted++;
        }
      }
      await client.query(`INSERT INTO civica_finance_poc.active_institutional_publications VALUES ('CAMARA','camara_financeiro','financial_execution',$1) ON CONFLICT(institution,source_system,dataset) DO UPDATE SET batch_id=excluded.batch_id`, [runId]);
      await client.query("UPDATE civica.ingestion_runs SET status='published',finished_at=$1,expected_count=$2,roster_complete=1,reconciliation_json=$3 WHERE id=$4", [now, metrics.recordsFetched, JSON.stringify(metrics), runId]);
    });
    await store.transaction(client => finishInstitutionalMetricsPg(client, runId!, 'chamber-financial', scope, metrics, 'complete'));
    await store.transaction(client => checkpointPg(client, 'chamber-financial', scope, { status: 'complete', metadata: { runId, commitments: collected.length, movements: metrics.recordsFetched } }));
    return { runId, commitments: collected.length, movements: metrics.recordsFetched, metrics };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (runId) {
      try { await store.transaction(client => finishInstitutionalMetricsPg(client, runId!, 'chamber-financial', scope, metrics, 'failed', message)); } catch {}
      await store.query("UPDATE civica.ingestion_runs SET status='failed',finished_at=$2,error=$3 WHERE id=$1", [runId, new Date().toISOString(), message]).catch(() => {});
      await store.transaction(client => checkpointPg(client, 'chamber-financial', scope, { status: 'failed', error: message })).catch(() => {});
    }
    throw error;
  } finally {
    await store.pool.end();
  }
}
