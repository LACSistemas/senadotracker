import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { PostgresCollectorStore } from './postgres-collector.ts';
import { resolveStrongSupplierPg } from './postgres-suppliers.ts';
import { InstitutionalHttp } from './institutional-http.ts';
import { isoDate, requireArray, requireRecord, stableInstitutionalId } from './institutional-normalize.ts';
import { checkpointPg, emptyInstitutionalMetrics, finishInstitutionalMetricsPg, getCheckpointPg, persistInstitutionalRawPg, stageInstitutionalSourceRecordPg, startInstitutionalMetricsPg } from './postgres-institutional-run.ts';

type SenateDataset = 'empresas' | 'contratos' | 'licitacoes' | 'notas_empenho' | 'atas_registro_preco';
export interface SenateProcurementOptions { year: number; rawDirectory?: string; resume?: boolean; force?: boolean; limit?: number | null; http?: InstitutionalHttp; progress?: (message: string) => void }
const base = 'https://adm.senado.gov.br/adm-dadosabertos/api/v1/contratacoes';
const value = (row: Record<string, unknown>, ...keys: string[]) => { for (const key of keys) if (row[key] !== null && row[key] !== undefined && String(row[key]).trim()) return String(row[key]).trim(); return null; };
const nested = (row: Record<string, unknown>, key: string) => row[key] && typeof row[key] === 'object' && !Array.isArray(row[key]) ? row[key] as Record<string, unknown> : {};
const urls = (dataset: SenateDataset, year: number) => dataset === 'empresas' ? [`${base}/empresas/csv`] : dataset === 'contratos' ? [`${base}/contratos?anoEquals=${year}`] : dataset === 'licitacoes' ? [`${base}/licitacoes`] : dataset === 'notas_empenho' ? [`${base}/notas_empenho?anoEquals=${year}`] : [`${base}/atas_registro_preco?anoEquals=${year}`];
const datasets: SenateDataset[] = ['empresas', 'contratos', 'licitacoes', 'notas_empenho', 'atas_registro_preco'];
function csvRows(input: string) { const rows: string[][] = []; let row: string[] = [], field = '', quoted = false; for (let i = 0; i < input.length; i++) { const c = input[i]!; if (c === '"') { if (quoted && input[i + 1] === '"') { field += '"'; i++; } else quoted = !quoted; } else if (c === ';' && !quoted) { row.push(field); field = ''; } else if ((c === '\r' || c === '\n') && !quoted) { if (c === '\r' && input[i + 1] === '\n') i++; row.push(field); field = ''; if (row.some(Boolean)) rows.push(row); row = []; } else field += c; } if (field || row.length) { row.push(field); rows.push(row); } return rows; }
function companyCsv(bytes: Uint8Array) { const input = new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, ''); if (input.trimStart().startsWith('[')) return requireArray(JSON.parse(input), 'empresas'); const rows = csvRows(input); if (rows[0]?.join('|') !== 'CODIGO|CNPJ_CPF|NOME') throw new Error('Cabeçalho de empresas do Senado mudou'); return rows.slice(1).filter(row => row[0]).map(row => ({ id: row[0], cpf_cnpj: row[1], nome: row[2] })); }

async function normalizeSenate(client: PoolClient, dataset: SenateDataset, row: Record<string, unknown>, sourceRecordId: string, fetchedAt: string) {
  const sourceId = value(row, 'id');
  if (!sourceId) return;
  const company = dataset === 'empresas' ? row : nested(row, 'empresa');
  const document = value(company, 'cpf_cnpj');
  const name = value(company, 'nome') ?? value(row, 'nome');
  const supplier = await resolveStrongSupplierPg(client, { document, name, source: 'senado_adm', sourceRecordId, institution: 'SENADO', role: dataset === 'contratos' ? 'INSTITUTIONAL_CONTRACT' : 'INSTITUTIONAL_TENDER', observedAt: fetchedAt });
  if (dataset === 'empresas') return;
  if (dataset === 'licitacoes') {
    const id = stableInstitutionalId('tender', 'senado_adm', sourceId);
    await client.query(
      `INSERT INTO civica_finance_poc.tenders(id,process_id,institution,source_system,source_tender_id,tender_number,tender_year,modality,status,object,published_at,opening_at,currency,estimated_value_scaled,value_scale,source_updated_at,fetched_at,source_record_id)
       VALUES ($1,NULL,'SENADO','senado_adm',$2,$3,$4,$5,$6,$7,NULL,$8,'BRL',NULL,2,NULL,$9,$10)
       ON CONFLICT(source_system,source_tender_id) DO UPDATE SET tender_number=excluded.tender_number,modality=excluded.modality,status=excluded.status,object=excluded.object,opening_at=excluded.opening_at,fetched_at=excluded.fetched_at,source_record_id=excluded.source_record_id`,
      [id, sourceId, value(row, 'numero'), Number(value(row, 'ano') ?? String(new Date(String(row.abertura ?? '')).getUTCFullYear())) || null, value(row, 'modalidade'), value(row, 'situacao'), value(row, 'objeto'), isoDate(row.abertura), fetchedAt, sourceRecordId],
    );
    return;
  }
  const lic = nested(row, 'licitacao');
  const licNumber = value(lic, 'numero');
  const tenderId = licNumber ? ((await client.query('SELECT id FROM civica_finance_poc.tenders WHERE source_system=$1 AND tender_number=$2 LIMIT 1', ['senado_adm', licNumber])).rows[0]?.id ?? null) : null;
  if (dataset === 'atas_registro_preco') {
    const id = stableInstitutionalId('ata', 'senado_adm', sourceId);
    await client.query(
      `INSERT INTO civica_finance_poc.price_registration_atas(id,institution,source_system,source_ata_id,tender_id,supplier_id,ata_number,status,signed_at,start_at,end_at,currency,total_value_scaled,value_scale,source_record_id)
       VALUES ($1,'SENADO','senado_adm',$2,$3,$4,$5,$6,$7,$8,$9,'BRL',NULL,2,$10)
       ON CONFLICT(source_system,source_ata_id) DO UPDATE SET supplier_id=excluded.supplier_id,ata_number=excluded.ata_number,status=excluded.status,signed_at=excluded.signed_at,start_at=excluded.start_at,end_at=excluded.end_at,source_record_id=excluded.source_record_id`,
      [id, sourceId, tenderId, supplier?.supplierId ?? null, value(row, 'numero_formatado', 'numero'), value(row, 'status'), isoDate(row.data_assinatura), isoDate(row.data_inicio_vigencia), isoDate(row.data_fim_vigencia), sourceRecordId],
    );
    return;
  }
  const instrument = dataset === 'notas_empenho' ? 'nota_empenho_forca_contrato' : (value(nested(row, 'sub_especie'), 'nome') ?? 'contrato');
  const id = stableInstitutionalId('contract', 'senado_adm', dataset, sourceId);
  await client.query(
    `INSERT INTO civica_finance_poc.institutional_contracts(id,institution,source_system,source_contract_id,pncp_control_number,tender_id,supplier_id,contract_number,contract_year,instrument_type,status,object,process_number,signed_at,published_at,start_at,original_end_at,current_end_at,currency,original_value_scaled,current_published_value_scaled,value_scale,current_value_semantics,source_updated_at,fetched_at,source_record_id)
     VALUES ($1,'SENADO','senado_adm',$2,NULL,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$14,'BRL',NULL,NULL,2,$15,$16,$17,$18)
     ON CONFLICT(id) DO UPDATE SET source_system=excluded.source_system,source_contract_id=excluded.source_contract_id,supplier_id=excluded.supplier_id,status=excluded.status,object=excluded.object,process_number=excluded.process_number,signed_at=excluded.signed_at,published_at=excluded.published_at,start_at=excluded.start_at,current_end_at=excluded.current_end_at,source_updated_at=excluded.source_updated_at,fetched_at=excluded.fetched_at,source_record_id=excluded.source_record_id,
       tender_id=coalesce(excluded.tender_id,civica_finance_poc.institutional_contracts.tender_id),contract_number=coalesce(excluded.contract_number,civica_finance_poc.institutional_contracts.contract_number),contract_year=coalesce(excluded.contract_year,civica_finance_poc.institutional_contracts.contract_year),instrument_type=coalesce(excluded.instrument_type,civica_finance_poc.institutional_contracts.instrument_type)`,
    [id, `${dataset}:${sourceId}`, tenderId, supplier?.supplierId ?? null, value(row, 'numero_formatado', 'numero'), Number(String(value(row, 'numero') ?? '').slice(0, 4)) || null, instrument, value(row, 'status'), value(row, 'objeto'), value(row, 'processo_principal'), isoDate(row.data_assinatura), isoDate(row.data_publicacao), isoDate(row.data_inicio_vigencia), isoDate(row.data_fim_vigencia), 'valor não publicado no DTO base', isoDate(row.data_ultima_atualizacao), fetchedAt, sourceRecordId],
  );
}

async function collectDataset(store: PostgresCollectorStore, dataset: SenateDataset, options: SenateProcurementOptions) {
  const scope = `${dataset}:${options.year}${options.limit ? `:limit${options.limit}` : ''}`;
  const rawDirectory = options.rawDirectory ?? (process.env.SENADOTRACKER_DATA_DIR ?? 'data');
  const precheck = await store.transaction(async client => getCheckpointPg(client, 'senate-procurement', scope));
  if (options.resume && !options.force && !options.limit && precheck?.status === 'complete') return { dataset, skipped: true };

  const runId = `pg:senado:${randomUUID()}`;
  await store.query(`INSERT INTO civica.ingestion_runs(id,source,started_at,status,parser_version,roster_complete) VALUES($1,'senado',$2,'running','collector-pg-senate-procurement-v1',0)`, [runId, new Date().toISOString()]);
  const metrics = emptyInstitutionalMetrics();
  await store.transaction(async client => { await startInstitutionalMetricsPg(client, runId, 'senate-procurement', scope); await checkpointPg(client, 'senate-procurement', scope, { status: 'running' }); });
  try {
    let requests = 0, retries = 0;
    const http = options.http ?? new InstitutionalHttp({ delayMs: 150, onRequest: retry => { requests++; if (retry) retries++; } });
    const raws: { rawId: string }[] = [];
    const seen = new Map<string, { row: Record<string, unknown>; rawId: string; fetchedAt: string }>();
    for (const url of urls(dataset, options.year)) {
      try {
        const response = await http.bytes(url);
        const raw = await store.transaction(client => persistInstitutionalRawPg(client, runId, rawDirectory, response));
        raws.push(raw); metrics.bytes += response.bytes.length;
        const parsed = dataset === 'empresas' ? companyCsv(response.bytes) : requireArray(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(response.bytes)), dataset);
        for (const item of parsed) { const row = requireRecord(item, dataset); const id = value(row, 'id'); if (id && !seen.has(id)) seen.set(id, { row, rawId: raw.rawId, fetchedAt: response.fetchedAt }); }
        if (dataset === 'empresas') break;
      } catch (error) { if (dataset === 'empresas' && seen.size) break; throw error; }
    }
    metrics.requests = requests || raws.length; metrics.retries = retries;
    let rows = [...seen.entries()];
    if (dataset !== 'licitacoes') rows = rows.filter(([, x]) => dataset === 'empresas' || String(x.row.numero ?? '').includes(String(options.year)) || String(x.row.data_assinatura ?? '').startsWith(String(options.year)) || dataset === 'notas_empenho' || dataset === 'atas_registro_preco');
    if (options.limit) rows = rows.slice(0, options.limit);
    if (!rows.length) throw new Error(`${dataset} do Senado retornou vazio`);
    metrics.recordsFetched = rows.length;

    await store.transaction(async client => {
      const publishedAt = new Date().toISOString();
      await client.query(
        `INSERT INTO civica_finance_poc.institutional_collection_batches(id,institution,source_system,dataset,period_from,period_to,published_at,availability,record_count,reconciliation) VALUES ($1,'SENADO','senado_adm',$2,$3,$4,$5,'available',$6,$7)`,
        [runId, dataset, `${options.year}-01-01`, `${options.year}-12-31`, publishedAt, rows.length, { requests: raws.length }],
      );
      for (const [id, item] of rows) {
        const record = await stageInstitutionalSourceRecordPg(client, { batchId: runId, sourceSystem: 'senado_adm', entityType: dataset, externalKey: id, payload: item.row, sourceUpdatedAt: isoDate(item.row.data_ultima_atualizacao), fetchedAt: item.fetchedAt, rawId: item.rawId });
        await normalizeSenate(client, dataset, item.row, record.id, item.fetchedAt);
        metrics.recordsInserted++;
      }
      await client.query(`INSERT INTO civica_finance_poc.active_institutional_publications VALUES ('SENADO','senado_adm',$1,$2) ON CONFLICT(institution,source_system,dataset) DO UPDATE SET batch_id=excluded.batch_id`, [dataset, runId]);
      await client.query(`UPDATE civica.ingestion_runs SET status='published',finished_at=$1,expected_count=$2,roster_complete=1,reconciliation_json=$3 WHERE id=$4`, [publishedAt, rows.length, metrics, runId]);
      await finishInstitutionalMetricsPg(client, runId, 'senate-procurement', scope, metrics, 'complete');
      await checkpointPg(client, 'senate-procurement', scope, { status: 'complete', metadata: { runId, records: rows.length } });
    });
    options.progress?.(`${dataset}: ${rows.length} registros`);
    return { dataset, runId, records: rows.length };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await store.transaction(async client => { try { await finishInstitutionalMetricsPg(client, runId, 'senate-procurement', scope, metrics, 'failed', message); } catch {} await checkpointPg(client, 'senate-procurement', scope, { status: 'failed', error: message }); }).catch(() => {});
    await store.query(`UPDATE civica.ingestion_runs SET status='failed',finished_at=$1,error=$2 WHERE id=$3`, [new Date().toISOString(), message, runId]).catch(() => {});
    throw error;
  }
}

export async function collectSenateProcurementPostgres(options: SenateProcurementOptions) {
  const store = new PostgresCollectorStore(); await store.assertTarget();
  const results = [];
  for (const dataset of datasets) results.push(await collectDataset(store, dataset, options));
  let planning: unknown = null;
  if (!options.http) {
    const { collectSenatePlanningPostgres } = await import('./postgres-senate-planning.ts');
    try { planning = await collectSenatePlanningPostgres(store, options); }
    catch (error) { planning = { pending: true, error: error instanceof Error ? error.message : String(error), nonBlocking: true }; }
  }
  await store.pool.end();
  return { institution: 'SENADO', year: options.year, results, planning };
}
