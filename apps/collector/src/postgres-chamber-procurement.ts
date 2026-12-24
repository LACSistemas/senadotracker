import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { PostgresCollectorStore } from './postgres-collector.ts';
import { resolveStrongSupplierPg } from './postgres-suppliers.ts';
import { InstitutionalHttp } from './institutional-http.ts';
import { isoDate, requireArray, requireRecord, scaledDecimal, stableInstitutionalId } from './institutional-normalize.ts';
import { checkpointPg, emptyInstitutionalMetrics, finishInstitutionalMetricsPg, getCheckpointPg, persistInstitutionalRawPg, stageInstitutionalSourceRecordPg, startInstitutionalMetricsPg, type InstitutionalMetrics } from './postgres-institutional-run.ts';

export const chamberProcurementDatasets = ['licitacoes', 'licitacoesPedidos', 'licitacoesItens', 'licitacoesPropostas', 'licitacoesContratos'] as const;
type Dataset = typeof chamberProcurementDatasets[number];
export interface ChamberProcurementOptions { year: number; rawDirectory?: string; resume?: boolean; force?: boolean; limit?: number | null; http?: InstitutionalHttp; progress?: (message: string) => void }

const string = (row: Record<string, unknown>, ...keys: string[]) => { for (const key of keys) { const value = row[key]; if (value !== null && value !== undefined && String(value).trim()) return String(value).trim(); } return null; };
const number = (row: Record<string, unknown>, ...keys: string[]) => { const value = string(row, ...keys); return value !== null && Number.isFinite(Number(value)) ? Number(value) : null; };
const datasetUrl = (dataset: Dataset, year: number) => `https://dadosabertos.camara.leg.br/arquivos/${dataset}/json/${dataset}-${year}.json`;
const externalKey = (dataset: Dataset, row: Record<string, unknown>, index: number) => dataset === 'licitacoesContratos'
  ? `${string(row, 'anoContrato', 'ano') ?? ''}:${string(row, 'numContrato') ?? ''}:${string(row, 'tipoContrato') ?? ''}`
  : `${string(row, 'idLicitacao') ?? 'sem-licitacao'}:${string(row, 'idPedido', 'numPedido', 'numeroPedido', 'idItem', 'numItem', 'numeroItem', 'idProposta', 'numProposta', 'numeroProposta') ?? index}:${string(row, 'fornecedorCpfCnpj') ?? ''}:${string(row, 'anoContrato') ?? ''}:${string(row, 'numContrato') ?? ''}`;

async function normalizeContract(client: PoolClient, row: Record<string, unknown>, sourceRecordId: string, fetchedAt: string, metrics: InstitutionalMetrics) {
  const idLicitacao = string(row, 'idLicitacao');
  const contractYear = number(row, 'anoContrato', 'ano');
  const contractNumber = string(row, 'numContrato');
  const sourceContractId = `${contractYear ?? ''}:${contractNumber ?? ''}:${string(row, 'tipoContrato') ?? ''}`;
  const tenderId = idLicitacao ? ((await client.query('SELECT id FROM civica_finance_poc.tenders WHERE source_system=$1 AND source_tender_id=$2', ['camara_arquivos', idLicitacao])).rows[0]?.id ?? null) : null;
  const supplier = await resolveStrongSupplierPg(client, { document: string(row, 'fornecedorCpfCnpj'), name: string(row, 'fornecedorNome'), source: 'camara_arquivos', sourceRecordId, institution: 'CAMARA', role: 'INSTITUTIONAL_CONTRACT', observedAt: fetchedAt });
  if (supplier) { metrics.suppliersMatched++; if (supplier.created) metrics.suppliersCreated++; } else metrics.contractsWithoutSupplier++;
  if (!tenderId) metrics.contractsWithoutTender++;
  const id = stableInstitutionalId('contract', 'camara_arquivos', sourceContractId);
  // Conflito alvo em id (determinístico), não em (source_system,source_contract_id): linhas
  // migradas da era SQLite já ocupam o mesmo id com essas duas colunas em NULL (perdidas na
  // migração), então o conflito teria que recair sobre a PK mesmo assim — ON CONFLICT(id)
  // cobre os dois casos e já corrige o backfill dessas colunas na linha legada.
  const prior = (await client.query('SELECT source_record_id FROM civica_finance_poc.institutional_contracts WHERE id=$1', [id])).rows[0];
  await client.query(
    `INSERT INTO civica_finance_poc.institutional_contracts(id,institution,source_system,source_contract_id,pncp_control_number,tender_id,supplier_id,contract_number,contract_year,instrument_type,status,object,process_number,signed_at,published_at,start_at,original_end_at,current_end_at,currency,original_value_scaled,current_published_value_scaled,value_scale,current_value_semantics,source_updated_at,fetched_at,source_record_id)
     VALUES ($1,'CAMARA','camara_arquivos',$2,NULL,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'BRL',$16,$17,2,$18,NULL,$19,$20)
     ON CONFLICT(id) DO UPDATE SET source_system=excluded.source_system,source_contract_id=excluded.source_contract_id,supplier_id=excluded.supplier_id,status=excluded.status,object=excluded.object,signed_at=excluded.signed_at,published_at=excluded.published_at,start_at=excluded.start_at,original_end_at=excluded.original_end_at,current_end_at=excluded.current_end_at,original_value_scaled=excluded.original_value_scaled,current_published_value_scaled=excluded.current_published_value_scaled,fetched_at=excluded.fetched_at,source_record_id=excluded.source_record_id,
       tender_id=coalesce(excluded.tender_id,civica_finance_poc.institutional_contracts.tender_id),contract_number=coalesce(excluded.contract_number,civica_finance_poc.institutional_contracts.contract_number),contract_year=coalesce(excluded.contract_year,civica_finance_poc.institutional_contracts.contract_year),instrument_type=coalesce(excluded.instrument_type,civica_finance_poc.institutional_contracts.instrument_type),process_number=coalesce(excluded.process_number,civica_finance_poc.institutional_contracts.process_number)`,
    [id, sourceContractId, tenderId, supplier?.supplierId ?? null, contractNumber, contractYear, string(row, 'tipoContrato'), string(row, 'situacaoContrato'), string(row, 'objeto'), string(row, 'numProcesso', 'numeroProcesso'),
      isoDate(row.dataAssinatura), isoDate(row.dataPublicacao), isoDate(row.dataInicioVigenciaOriginal), isoDate(row.dataFimVigenciaOriginal), isoDate(row.dataFimUltimaVigencia),
      scaledDecimal(row.vlrOriginal), scaledDecimal(row.vlrTotal), 'valor total publicado pela Câmara; não significa valor pago', fetchedAt, sourceRecordId],
  );
  prior ? metrics.recordsUpdated++ : metrics.recordsInserted++;
}

async function normalizeTender(client: PoolClient, row: Record<string, unknown>, sourceRecordId: string, fetchedAt: string, metrics: InstitutionalMetrics) {
  const sourceTenderId = string(row, 'idLicitacao');
  if (!sourceTenderId) return;
  const id = stableInstitutionalId('tender', 'camara_arquivos', sourceTenderId);
  const prior = (await client.query('SELECT 1 FROM civica_finance_poc.tenders WHERE source_system=$1 AND source_tender_id=$2', ['camara_arquivos', sourceTenderId])).rows[0];
  await client.query(
    `INSERT INTO civica_finance_poc.tenders(id,process_id,institution,source_system,source_tender_id,tender_number,tender_year,modality,status,object,published_at,opening_at,currency,estimated_value_scaled,value_scale,source_updated_at,fetched_at,source_record_id)
     VALUES ($1,NULL,'CAMARA','camara_arquivos',$2,$3,$4,$5,$6,$7,$8,$9,'BRL',$10,2,NULL,$11,$12)
     ON CONFLICT(source_system,source_tender_id) DO UPDATE SET tender_number=excluded.tender_number,tender_year=excluded.tender_year,modality=excluded.modality,status=excluded.status,object=excluded.object,published_at=excluded.published_at,opening_at=excluded.opening_at,estimated_value_scaled=excluded.estimated_value_scaled,fetched_at=excluded.fetched_at,source_record_id=excluded.source_record_id`,
    [id, sourceTenderId, string(row, 'numLicitacao', 'numero'), number(row, 'ano', 'anoLicitacao'), string(row, 'modalidade', 'nomeModalidade'), string(row, 'situacao', 'status'), string(row, 'objeto'),
      isoDate(row.dataPublicacao), isoDate(row.dataAbertura), scaledDecimal((row.vlrEstimado ?? row.valorEstimado) as unknown), fetchedAt, sourceRecordId],
  );
  prior ? metrics.recordsUpdated++ : metrics.recordsInserted++;
}

async function normalizeRequest(client: PoolClient, row: Record<string, unknown>, sourceRecordId: string, metrics: InstitutionalMetrics) {
  const tender = string(row, 'idLicitacao');
  const request = string(row, 'numPedido');
  if (!request) return;
  const sourceRequestId = `${string(row, 'anoPedido') ?? ''}:${request}`;
  const id = stableInstitutionalId('request', 'camara_arquivos', sourceRequestId);
  const prior = (await client.query('SELECT 1 FROM civica_finance_poc.procurement_requests WHERE source_system=$1 AND source_request_id=$2', ['camara_arquivos', sourceRequestId])).rows[0];
  await client.query(
    `INSERT INTO civica_finance_poc.procurement_requests(id,process_id,source_system,source_request_id,requesting_unit,object,requested_at,source_record_id) VALUES ($1,NULL,'camara_arquivos',$2,$3,$4,$5,$6)
     ON CONFLICT(source_system,source_request_id) DO UPDATE SET requesting_unit=excluded.requesting_unit,object=excluded.object,requested_at=excluded.requested_at,source_record_id=excluded.source_record_id`,
    [id, sourceRequestId, string(row, 'orgao'), string(row, 'objeto'), isoDate(row.dataHoraCadastro), sourceRecordId],
  );
  if (!tender) metrics.orphanItems++;
  prior ? metrics.recordsUpdated++ : metrics.recordsInserted++;
}

async function normalizeItem(client: PoolClient, row: Record<string, unknown>, sourceRecordId: string, metrics: InstitutionalMetrics) {
  const tenderSource = string(row, 'idLicitacao');
  const itemNumber = string(row, 'numItem');
  if (!tenderSource || !itemNumber) { metrics.orphanItems++; return; }
  const tenderId = (await client.query('SELECT id FROM civica_finance_poc.tenders WHERE source_system=$1 AND source_tender_id=$2', ['camara_arquivos', tenderSource])).rows[0]?.id;
  if (!tenderId) { metrics.orphanItems++; return; }
  const sourceItemId = `${tenderSource}:${itemNumber}`;
  const id = stableInstitutionalId('titem', 'camara_arquivos', sourceItemId);
  const prior = (await client.query('SELECT 1 FROM civica_finance_poc.tender_items WHERE source_system=$1 AND source_item_id=$2', ['camara_arquivos', sourceItemId])).rows[0];
  await client.query(
    `INSERT INTO civica_finance_poc.tender_items(id,tender_id,source_system,source_item_id,item_number,description,quantity_scaled,quantity_scale,unit,estimated_unit_value_scaled,estimated_total_value_scaled,value_scale,status,source_record_id)
     VALUES ($1,$2,'camara_arquivos',$3,$4,$5,$6,0,$7,$8,$9,2,$10,$11)
     ON CONFLICT(source_system,source_item_id) DO UPDATE SET description=excluded.description,quantity_scaled=excluded.quantity_scaled,unit=excluded.unit,estimated_unit_value_scaled=excluded.estimated_unit_value_scaled,estimated_total_value_scaled=excluded.estimated_total_value_scaled,status=excluded.status,source_record_id=excluded.source_record_id`,
    [id, tenderId, sourceItemId, itemNumber, string(row, 'descricao', 'especificacao'), scaledDecimal(row.qtdLicitada, 0), string(row, 'unidade'), scaledDecimal(row.vlrUnitarioEstimado),
      scaledDecimal(Number(row.qtdLicitada ?? 0) * Number(row.vlrUnitarioEstimado ?? 0)), string(row, 'situacaoItem'), sourceRecordId],
  );
  const supplier = await resolveStrongSupplierPg(client, { document: string(row, 'fornecedorCpfCnpj'), name: string(row, 'fornecedorNome'), source: 'camara_arquivos', sourceRecordId, institution: 'CAMARA', role: 'INSTITUTIONAL_TENDER', observedAt: new Date().toISOString() });
  if (supplier && row.vlrTotalContratado !== null && row.vlrTotalContratado !== undefined) {
    const awardSourceId = `${sourceItemId}:${string(row, 'fornecedorCpfCnpj') ?? ''}:${string(row, 'anoContrato') ?? ''}:${string(row, 'numContrato') ?? ''}`;
    const awardId = stableInstitutionalId('award', 'camara_arquivos', awardSourceId);
    await client.query(
      `INSERT INTO civica_finance_poc.item_awards(id,tender_item_id,supplier_id,source_system,source_award_id,awarded_value_scaled,value_scale,awarded_at,status,source_record_id) VALUES ($1,$2,$3,'camara_arquivos',$4,$5,2,NULL,$6,$7)
       ON CONFLICT(source_system,source_award_id) DO UPDATE SET supplier_id=excluded.supplier_id,awarded_value_scaled=excluded.awarded_value_scaled,status=excluded.status,source_record_id=excluded.source_record_id`,
      [awardId, id, supplier.supplierId, awardSourceId, scaledDecimal(row.vlrTotalContratado), string(row, 'situacaoItem'), sourceRecordId],
    );
  }
  prior ? metrics.recordsUpdated++ : metrics.recordsInserted++;
}

async function normalizeProposal(client: PoolClient, row: Record<string, unknown>, sourceRecordId: string, fetchedAt: string, metrics: InstitutionalMetrics) {
  const tenderSource = string(row, 'idLicitacao');
  const proposal = string(row, 'numProposta');
  if (!tenderSource || !proposal) { metrics.orphanItems++; return; }
  const item = string(row, 'numItem');
  const sourceProposalId = `${tenderSource}:${proposal}:${item ?? ''}`;
  const id = stableInstitutionalId('proposal', 'camara_arquivos', sourceProposalId);
  const tenderId = (await client.query('SELECT id FROM civica_finance_poc.tenders WHERE source_system=$1 AND source_tender_id=$2', ['camara_arquivos', tenderSource])).rows[0]?.id;
  if (!tenderId) { metrics.orphanItems++; return; }
  const itemId = item ? stableInstitutionalId('titem', 'camara_arquivos', `${tenderSource}:${item}`) : null;
  const supplier = await resolveStrongSupplierPg(client, { document: string(row, 'fornecedorCpfCnpj'), name: null, source: 'camara_arquivos', sourceRecordId, institution: 'CAMARA', role: 'INSTITUTIONAL_TENDER', observedAt: fetchedAt });
  const prior = (await client.query('SELECT 1 FROM civica_finance_poc.supplier_proposals WHERE source_system=$1 AND source_proposal_id=$2', ['camara_arquivos', sourceProposalId])).rows[0];
  if (supplier) { metrics.suppliersMatched++; if (supplier.created) metrics.suppliersCreated++; }
  await client.query(
    `INSERT INTO civica_finance_poc.supplier_proposals(id,tender_id,tender_item_id,supplier_id,source_system,source_proposal_id,proposed_unit_value_scaled,proposed_total_value_scaled,value_scale,status,submitted_at,source_record_id)
     VALUES ($1,$2,$3,$4,'camara_arquivos',$5,$6,$7,2,$8,$9,$10)
     ON CONFLICT(source_system,source_proposal_id) DO UPDATE SET supplier_id=excluded.supplier_id,proposed_unit_value_scaled=excluded.proposed_unit_value_scaled,proposed_total_value_scaled=excluded.proposed_total_value_scaled,status=excluded.status,submitted_at=excluded.submitted_at,source_record_id=excluded.source_record_id`,
    [id, tenderId, itemId, supplier?.supplierId ?? null, sourceProposalId, scaledDecimal(row.vlrProposta), scaledDecimal(Number(row.unidadesProposta ?? 1) * Number(row.vlrProposta ?? 0)), string(row, 'fornecedorSituacao'), isoDate(row.dataProposta), sourceRecordId],
  );
  prior ? metrics.recordsUpdated++ : metrics.recordsInserted++;
}

async function collectDataset(store: PostgresCollectorStore, dataset: Dataset, options: ChamberProcurementOptions) {
  const scope = `${dataset}:${options.year}${options.limit ? `:limit${options.limit}` : ''}`;
  const rawDirectory = options.rawDirectory ?? resolveDataDir();
  const precheck = await store.transaction(async client => getCheckpointPg(client, 'chamber-procurement', scope));
  if (options.resume && !options.force && !options.limit && precheck?.status === 'complete') return { dataset, skipped: true };

  const runId = `pg:camara:${randomUUID()}`;
  await store.query(`INSERT INTO civica.ingestion_runs(id,source,started_at,status,parser_version,roster_complete) VALUES($1,'camara',$2,'running','collector-pg-chamber-procurement-v1',0)`, [runId, new Date().toISOString()]);
  let metrics = emptyInstitutionalMetrics();
  await store.transaction(async client => { await startInstitutionalMetricsPg(client, runId, 'chamber-procurement', scope); await checkpointPg(client, 'chamber-procurement', scope, { status: 'running' }); });
  try {
    let retries = 0, requests = 0;
    const http = options.http ?? new InstitutionalHttp({ onRequest: retry => { requests++; if (retry) retries++; } });
    const response = await http.bytes(datasetUrl(dataset, options.year));
    metrics.requests = requests || 1; metrics.retries = retries; metrics.bytes = response.bytes.length;
    const document = requireRecord(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(response.bytes)), 'arquivo Câmara');
    const all = requireArray(document.dados, `${dataset}.dados`);
    const rows = (options.limit ? all.slice(0, options.limit) : all).map((value, index) => ({ row: requireRecord(value, `${dataset}[${index}]`), index }));
    if (!rows.length) throw new Error(`${dataset} retornou conjunto vazio`);
    metrics.recordsFetched = rows.length;

    await store.transaction(async client => {
      const raw = await persistInstitutionalRawPg(client, runId, rawDirectory, response);
      const publishedAt = new Date().toISOString();
      await client.query(
        `INSERT INTO civica_finance_poc.institutional_collection_batches(id,institution,source_system,dataset,period_from,period_to,published_at,availability,record_count,reconciliation) VALUES ($1,'CAMARA','camara_arquivos',$2,$3,$4,$5,'available',$6,$7)`,
        [runId, dataset, `${options.year}-01-01`, `${options.year}-12-31`, publishedAt, rows.length, { sourceFileYear: options.year, url: response.url, sha256: raw.sha256 }],
      );
      for (const { row, index } of rows) {
        const key = externalKey(dataset, row, index);
        const source = await stageInstitutionalSourceRecordPg(client, { batchId: runId, sourceSystem: 'camara_arquivos', entityType: dataset, externalKey: key, payload: { ...row, _sourceFileYear: options.year, _url: response.url, _etag: response.etag, _lastModified: response.lastModified }, fetchedAt: response.fetchedAt, rawId: raw.rawId });
        if (dataset === 'licitacoes') await normalizeTender(client, row, source.id, response.fetchedAt, metrics);
        else if (dataset === 'licitacoesPedidos') await normalizeRequest(client, row, source.id, metrics);
        else if (dataset === 'licitacoesItens') await normalizeItem(client, row, source.id, metrics);
        else if (dataset === 'licitacoesPropostas') await normalizeProposal(client, row, source.id, response.fetchedAt, metrics);
        else await normalizeContract(client, row, source.id, response.fetchedAt, metrics);
      }
      await client.query(`INSERT INTO civica_finance_poc.active_institutional_publications VALUES ('CAMARA','camara_arquivos',$1,$2) ON CONFLICT(institution,source_system,dataset) DO UPDATE SET batch_id=excluded.batch_id`, [dataset, runId]);
      await client.query(`UPDATE civica.ingestion_runs SET status='published',finished_at=$1,expected_count=$2,roster_complete=1,reconciliation_json=$3 WHERE id=$4`, [publishedAt, rows.length, metrics, runId]);
      await finishInstitutionalMetricsPg(client, runId, 'chamber-procurement', scope, metrics, 'complete');
      await checkpointPg(client, 'chamber-procurement', scope, { status: 'complete', metadata: { runId, records: rows.length } });
    });
    options.progress?.(`${dataset}: ${rows.length} registros`);
    return { dataset, runId, records: rows.length, metrics };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await store.transaction(async client => { try { await finishInstitutionalMetricsPg(client, runId, 'chamber-procurement', scope, metrics, 'failed', message); } catch {} await checkpointPg(client, 'chamber-procurement', scope, { status: 'failed', error: message }); }).catch(() => {});
    await store.query(`UPDATE civica.ingestion_runs SET status='failed',finished_at=$1,error=$2 WHERE id=$3`, [new Date().toISOString(), message, runId]).catch(() => {});
    throw error;
  }
}

function resolveDataDir() { return process.env.SENADOTRACKER_DATA_DIR ?? 'data'; }

export async function collectChamberProcurementPostgres(options: ChamberProcurementOptions) {
  const store = new PostgresCollectorStore(); await store.assertTarget();
  const results = [];
  for (const dataset of chamberProcurementDatasets) results.push(await collectDataset(store, dataset, options));
  await store.pool.end();
  return { institution: 'CAMARA', year: options.year, results };
}
