import { createHash, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import type { PoolClient } from 'pg';
import type { InstitutionalRawResponse } from './institutional-http.ts';
import { stableInstitutionalId } from './institutional-normalize.ts';
export { emptyInstitutionalMetrics, type InstitutionalMetrics } from './institutional-run.ts';

export async function persistInstitutionalRawPg(client: PoolClient, runId: string, rawDirectory: string, response: InstitutionalRawResponse) {
  if (response.status !== 200 || !response.bytes.length) throw new Error('Somente resposta completa pode ser persistida como raw');
  const sha256 = createHash('sha256').update(response.bytes).digest('hex');
  const rawId = randomUUID();
  // Caminho endereçado por conteúdo (sha256), não por runId: runId carrega ':'
  // (convenção "pg:<source>:<uuid>") que o Windows rejeita como separador de unidade.
  const path = resolve(rawDirectory, 'raw-postgres', 'institutional', `${sha256}.bin`);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, response.bytes);
  await client.query(`INSERT INTO civica.raw_objects(id,run_id,url,fetched_at,status,content_type,sha256,path,bytes) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [rawId, runId, response.url, response.fetchedAt, response.status, response.contentType, sha256, path, response.bytes.byteLength]);
  return { rawId, sha256, path };
}

export async function stageInstitutionalSourceRecordPg(client: PoolClient, input: { batchId: string; sourceSystem: string; entityType: string; externalKey: string; payload: unknown; sourceUpdatedAt?: string | null; fetchedAt: string; rawId: string }) {
  const payload = input.payload;
  const hash = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  const id = stableInstitutionalId('isr', input.batchId, input.entityType, input.externalKey);
  await client.query(
    `INSERT INTO civica_finance_poc.institutional_source_records(id,batch_id,source_system,entity_type,external_key,payload_hash,source_updated_at,fetched_at,raw_id,payload)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     ON CONFLICT(batch_id,entity_type,external_key) DO UPDATE SET payload_hash=excluded.payload_hash,source_updated_at=excluded.source_updated_at,fetched_at=excluded.fetched_at,raw_id=excluded.raw_id,payload=excluded.payload`,
    [id, input.batchId, input.sourceSystem, input.entityType, input.externalKey, hash, input.sourceUpdatedAt ?? null, input.fetchedAt, input.rawId, payload],
  );
  return { id, hash };
}

export async function checkpointPg(client: PoolClient, collector: string, scope: string, state: { cursor?: string | null; status: 'pending' | 'running' | 'complete' | 'failed'; error?: string | null; metadata?: Record<string, unknown> }) {
  await client.query(
    `INSERT INTO civica_finance_poc.institutional_collector_checkpoints(collector,scope,cursor,updated_at,status,attempts,last_error,metadata) VALUES ($1,$2,$3,$4,$5,1,$6,$7)
     ON CONFLICT(collector,scope) DO UPDATE SET cursor=excluded.cursor,updated_at=excluded.updated_at,status=excluded.status,attempts=civica_finance_poc.institutional_collector_checkpoints.attempts+1,last_error=excluded.last_error,metadata=excluded.metadata`,
    [collector, scope, state.cursor ?? null, new Date().toISOString(), state.status, state.error ?? null, state.metadata ?? {}],
  );
}

export async function getCheckpointPg(client: PoolClient, collector: string, scope: string) {
  return (await client.query<{ status: string }>('SELECT status FROM civica_finance_poc.institutional_collector_checkpoints WHERE collector=$1 AND scope=$2', [collector, scope])).rows[0] ?? null;
}

export async function startInstitutionalMetricsPg(client: PoolClient, runId: string, collector: string, scope: string, startedAt = new Date().toISOString()) {
  await client.query(`INSERT INTO civica_finance_poc.institutional_collector_metrics(run_id,collector,scope,started_at,status) VALUES ($1,$2,$3,$4,'running')`, [runId, collector, scope, startedAt]);
}

export async function finishInstitutionalMetricsPg(client: PoolClient, runId: string, collector: string, scope: string, metrics: import('./institutional-run.ts').InstitutionalMetrics, status: 'complete' | 'failed', error: string | null = null) {
  await client.query(
    `UPDATE civica_finance_poc.institutional_collector_metrics SET records_fetched=$1,records_inserted=$2,records_updated=$3,records_unchanged=$4,suppliers_created=$5,suppliers_matched=$6,invalid_identifiers=$7,masked_identifiers=$8,contracts_without_supplier=$9,contracts_without_tender=$10,orphan_items=$11,orphan_commitments=$12,duplicate_external_keys=$13,api_empty_responses=$14,portal_fallbacks=$15,value_conflicts=$16,requests=$17,retries=$18,bytes=$19,oldest_record=$20,newest_record=$21,finished_at=$22,status=$23,error=$24 WHERE run_id=$25 AND collector=$26 AND scope=$27`,
    [metrics.recordsFetched, metrics.recordsInserted, metrics.recordsUpdated, metrics.recordsUnchanged, metrics.suppliersCreated, metrics.suppliersMatched, metrics.invalidIdentifiers, metrics.maskedIdentifiers, metrics.contractsWithoutSupplier, metrics.contractsWithoutTender, metrics.orphanItems, metrics.orphanCommitments, metrics.duplicateExternalKeys, metrics.apiEmptyResponses, metrics.portalFallbacks, metrics.valueConflicts, metrics.requests, metrics.retries, metrics.bytes, metrics.oldestRecord, metrics.newestRecord, new Date().toISOString(), status, error, runId, collector, scope],
  );
}
