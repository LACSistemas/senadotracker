import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { PostgresCollectorStore } from './postgres-collector.ts';
import { parseChamberContractPage, type ChamberContractPage } from './chamber-contract-details.ts';
import { InstitutionalHttp } from './institutional-http.ts';
import { stableInstitutionalId } from './institutional-normalize.ts';
import { checkpointPg, emptyInstitutionalMetrics, finishInstitutionalMetricsPg, persistInstitutionalRawPg, stageInstitutionalSourceRecordPg, startInstitutionalMetricsPg } from './postgres-institutional-run.ts';

export interface ChamberContractDetailOptions { year?: number; rawDirectory?: string; limit?: number | null; force?: boolean; ids?: string[]; http?: InstitutionalHttp; progress?: (message: string) => void }

async function pendingContracts(client: PoolClient, limit: number, force: boolean, year?: number) {
  const conditions = [`c.source_system='camara_arquivos'`, `c.instrument_type='Contrato'`];
  const params: unknown[] = [];
  if (year) { params.push(year); conditions.push(`c.contract_year=$${params.length}`); }
  if (!force) conditions.push(`NOT EXISTS(SELECT 1 FROM civica_finance_poc.institutional_source_records s WHERE s.source_system='camara_portal' AND s.entity_type='contract_detail' AND s.external_key=c.source_contract_id AND s.fetched_at>=c.fetched_at)`);
  params.push(limit);
  const sql = `SELECT c.* FROM civica_finance_poc.institutional_contracts c WHERE ${conditions.join(' AND ')} ORDER BY c.fetched_at DESC NULLS LAST,c.id LIMIT $${params.length}`;
  return (await client.query(sql, params)).rows;
}

export async function collectChamberContractDetailsPostgres(options: ChamberContractDetailOptions) {
  const store = new PostgresCollectorStore(); await store.assertTarget();
  const scope = 'contract-details';
  const rawDirectory = options.rawDirectory ?? (process.env.SENADOTRACKER_DATA_DIR ?? 'data');
  const rows = await store.transaction(async client => options.ids?.length
    ? (await client.query(`SELECT * FROM civica_finance_poc.institutional_contracts WHERE source_system='camara_arquivos' AND id = ANY($1)`, [options.ids])).rows
    : pendingContracts(client, options.limit ?? 25, Boolean(options.force), options.year));
  if (!rows.length) { await store.pool.end(); return { skipped: true }; }

  const runId = `pg:camara:${randomUUID()}`;
  await store.query(`INSERT INTO civica.ingestion_runs(id,source,started_at,status,parser_version,roster_complete) VALUES($1,'camara',$2,'running','collector-pg-chamber-contract-details-v1',0)`, [runId, new Date().toISOString()]);
  const metrics = emptyInstitutionalMetrics();
  await store.transaction(async client => { await startInstitutionalMetricsPg(client, runId, 'chamber-contract-details', scope); await checkpointPg(client, 'chamber-contract-details', scope, { status: 'running' }); });
  try {
    const http = options.http ?? new InstitutionalHttp({ delayMs: 180 });
    const collected: { contract: Record<string, unknown>; page: ChamberContractPage; rawId: string; fetchedAt: string; url: string }[] = [];
    for (const contract of rows) {
      const url = `https://www.camara.leg.br/licitacoes-e-contratos/contratos/01-${Number(contract.contract_number)}-${Number(contract.contract_year)}`;
      try {
        const response = await http.bytes(url, { Accept: 'text/html' });
        const raw = await store.transaction(client => persistInstitutionalRawPg(client, runId, rawDirectory, response));
        const page = parseChamberContractPage(new TextDecoder('utf-8').decode(response.bytes));
        metrics.requests++; metrics.bytes += response.bytes.length;
        collected.push({ contract, page, rawId: raw.rawId, fetchedAt: response.fetchedAt, url });
        options.progress?.(`${contract.contract_number}/${contract.contract_year}: ${page.amendments.length} aditivos, ${page.commitments.length} empenhos`);
      } catch { metrics.apiEmptyResponses++; }
    }
    metrics.recordsFetched = collected.length;
    if (!collected.length) throw new Error('Nenhuma página contratual válida');

    await store.transaction(async client => {
      const now = new Date().toISOString();
      await client.query(
        `INSERT INTO civica_finance_poc.institutional_collection_batches(id,institution,source_system,dataset,period_from,period_to,published_at,availability,record_count,reconciliation) VALUES ($1,'CAMARA','camara_portal','contract_details',NULL,NULL,$2,$3,$4,$5)`,
        [runId, now, metrics.apiEmptyResponses ? 'partial' : 'available', collected.length, metrics],
      );
      for (const item of collected) {
        const contractId = String(item.contract.id);
        const contractKey = String(item.contract.source_contract_id);
        const record = await stageInstitutionalSourceRecordPg(client, { batchId: runId, sourceSystem: 'camara_portal', entityType: 'contract_detail', externalKey: contractKey, payload: { url: item.url, ...item.page }, fetchedAt: item.fetchedAt, rawId: item.rawId });
        if (item.page.currentValueScaled !== null) {
          await client.query(`UPDATE civica_finance_poc.institutional_contracts SET current_published_value_scaled=$1,current_value_semantics='valor vigente exibido na página oficial da Câmara',source_updated_at=$2,fetched_at=$2 WHERE id=$3`, [item.page.currentValueScaled, item.fetchedAt, contractId]);
        }
        for (const amendment of item.page.amendments) {
          const sourceId = `${contractKey}:${amendment.number}`;
          const id = stableInstitutionalId('amendment', 'camara_portal', sourceId);
          await client.query(
            `INSERT INTO civica_finance_poc.contract_amendments(id,contract_id,source_system,source_amendment_id,amendment_number,kind,description,signed_at,published_at,start_at,end_at,currency,added_value_scaled,suppressed_value_scaled,resulting_value_scaled,value_scale,source_record_id)
             VALUES ($1,$2,'camara_portal',$3,$4,'aditivo',NULL,$5,$6,$7,$8,'BRL',NULL,NULL,NULL,2,$9)
             ON CONFLICT(source_system,source_amendment_id) DO UPDATE SET signed_at=excluded.signed_at,published_at=excluded.published_at,start_at=excluded.start_at,end_at=excluded.end_at,source_record_id=excluded.source_record_id`,
            [id, contractId, sourceId, amendment.number, amendment.signedAt, amendment.publishedAt, amendment.startAt, amendment.endAt, record.id],
          );
          metrics.recordsInserted++;
        }
        for (const commitment of item.page.commitments) {
          const sourceId = `${contractKey}:${commitment.number}`;
          const id = stableInstitutionalId('commitment', 'camara_portal', sourceId);
          const year = Number(commitment.number.slice(0, 4));
          await client.query(
            // commitments pode conter linhas migradas da era SQLite com o mesmo id e
            // source_system/source_commitment_id em NULL (perdidos na migração); conflito
            // em id cobre esse caso e corrige o backfill dessas colunas.
            `INSERT INTO civica_finance_poc.commitments(id,institution,source_system,source_commitment_id,contract_id,supplier_id,commitment_number,commitment_year,issued_at,currency,committed_value_scaled,value_scale,status,link_evidence,source_record_id)
             VALUES ($1,'CAMARA','camara_portal',$2,$3,$4,$5,$6,NULL,'BRL',NULL,2,NULL,$7,$8)
             ON CONFLICT(id) DO UPDATE SET source_system=excluded.source_system,source_commitment_id=excluded.source_commitment_id,contract_id=excluded.contract_id,supplier_id=excluded.supplier_id,commitment_number=excluded.commitment_number,link_evidence=excluded.link_evidence,source_record_id=excluded.source_record_id`,
            [id, sourceId, contractId, item.contract.supplier_id ? String(item.contract.supplier_id) : null, commitment.number, year, commitment.url, record.id],
          );
          metrics.recordsInserted++;
        }
        for (const document of item.page.documents) await stageInstitutionalSourceRecordPg(client, { batchId: runId, sourceSystem: 'camara_portal', entityType: 'contract_document', externalKey: `${contractKey}:${document.id}`, payload: { ...document, contractId }, fetchedAt: item.fetchedAt, rawId: item.rawId });
      }
      await client.query(`INSERT INTO civica_finance_poc.active_institutional_publications VALUES ('CAMARA','camara_portal','contract_details',$1) ON CONFLICT(institution,source_system,dataset) DO UPDATE SET batch_id=excluded.batch_id`, [runId]);
      await client.query(`UPDATE civica.ingestion_runs SET status='published',finished_at=$1,expected_count=$2,roster_complete=1,reconciliation_json=$3 WHERE id=$4`, [now, collected.length, metrics, runId]);
      await finishInstitutionalMetricsPg(client, runId, 'chamber-contract-details', scope, metrics, 'complete');
      await checkpointPg(client, 'chamber-contract-details', scope, { status: 'complete', metadata: { runId, records: collected.length } });
    });
    await store.pool.end();
    return { runId, records: collected.length, metrics };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await store.transaction(async client => { try { await finishInstitutionalMetricsPg(client, runId, 'chamber-contract-details', scope, metrics, 'failed', message); } catch {} await checkpointPg(client, 'chamber-contract-details', scope, { status: 'failed', error: message }); }).catch(() => {});
    await store.query(`UPDATE civica.ingestion_runs SET status='failed',finished_at=$1,error=$2 WHERE id=$3`, [new Date().toISOString(), message, runId]).catch(() => {});
    await store.pool.end();
    throw error;
  }
}
