import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { PostgresCollectorStore } from './postgres-collector.ts';
import { resolveStrongSupplierPg } from './postgres-suppliers.ts';
import { InstitutionalHttp } from './institutional-http.ts';
import { isoDate, scaledDecimal, stableInstitutionalId } from './institutional-normalize.ts';
import { checkpointPg, emptyInstitutionalMetrics, finishInstitutionalMetricsPg, getCheckpointPg, persistInstitutionalRawPg, stageInstitutionalSourceRecordPg, startInstitutionalMetricsPg } from './postgres-institutional-run.ts';

const pcaUrl = 'https://www12.senado.leg.br/transparencia/licitacoes-e-contratos/direcon/csv/pca-senado-federal-dados-abertos-1.csv';
const sanctionUrl = (year: number) => `https://www12.senado.leg.br/transparencia/licitacoes-e-contratos/direcon/asresp/cadastro-de-penalidades-para-portal-da-transparencia-${year}${year === 2026 ? '-2' : ''}.csv`;
function csvRows(input: string) { const rows: string[][] = []; let row: string[] = [], field = '', quoted = false; for (let i = 0; i < input.length; i++) { const c = input[i]!; if (c === '"') { if (quoted && input[i + 1] === '"') { field += '"'; i++; } else if (quoted) quoted = false; else if (!field) quoted = true; else field += '"'; } else if (c === ';' && !quoted) { row.push(field.trim()); field = ''; } else if ((c === '\n' || c === '\r') && !quoted) { if (c === '\r' && input[i + 1] === '\n') i++; row.push(field.trim()); field = ''; if (row.some(Boolean)) rows.push(row); row = []; } else field += c; } if (quoted) throw new Error('CSV institucional com aspas não terminadas'); if (field || row.length) { row.push(field.trim()); rows.push(row); } return rows; }
const decode = (bytes: Uint8Array) => { const utf = new TextDecoder('utf-8').decode(bytes); return (utf.includes('\uFFFD') ? new TextDecoder('windows-1252').decode(bytes) : utf).replace(/^\uFEFF/, ''); };
export interface SenatePlanRow { year: number; status: string; number: string; title: string; object: string; kind: string; plannedValueScaled: number | null; process: string; contracted: string | null }
export function parseSenatePca(bytes: Uint8Array): SenatePlanRow[] { const rows = csvRows(decode(bytes)), header = rows.findIndex(row => row.some(cell => /Ano da inclus/i.test(cell))); if (header < 0) throw new Error('Cabeçalho do PCA do Senado não encontrado'); const out: SenatePlanRow[] = []; for (const row of rows.slice(header + 1)) { const offset = row[0] ? 0 : 1, year = Number(row[offset]); if (!Number.isInteger(year) || !/^20\d{2}$/.test(String(year))) continue; out.push({ year, status: row[offset + 1] ?? '', number: row[offset + 2] ?? '', title: row[offset + 3] ?? '', object: row[offset + 4] ?? '', kind: row[offset + 6] ?? '', plannedValueScaled: scaledDecimal(row[offset + 8]), process: row[offset + 9] ?? '', contracted: row[offset + 10] || null }); } return out; }
export interface SenateSanctionRow { process: string; name: string; contract: string; document: string; ordinance: string; publication: string; publishedAt: string | null; kind: string; scope: string; startAt: string | null; endAt: string | null }
export function parseSenateSanctions(bytes: Uint8Array): SenateSanctionRow[] { const rows = csvRows(decode(bytes)), header = rows.findIndex(row => row.some(cell => /RAZÃO SOCIAL/i.test(cell))); if (header < 0) throw new Error('Cabeçalho de penalidades do Senado não encontrado'); const out: SenateSanctionRow[] = []; for (const row of rows.slice(header + 1)) { const offset = row[0] ? 0 : 1, document = row[offset + 3] ?? ''; if (!document || !/\d/.test(document)) continue; out.push({ process: row[offset] ?? '', name: row[offset + 1] ?? '', contract: row[offset + 2] ?? '', document, ordinance: row[offset + 4] ?? '', publication: row[offset + 5] ?? '', publishedAt: isoDate(row[offset + 6]), kind: row[offset + 7] ?? '', scope: row[offset + 8] ?? '', startAt: isoDate(row[offset + 11]), endAt: isoDate(row[offset + 12]) }); } return out; }

export async function collectSenatePlanningPostgres(store: PostgresCollectorStore, options: { year: number; rawDirectory?: string; force?: boolean; http?: InstitutionalHttp; progress?: (message: string) => void }) {
  const scope = `planning:${options.year}`;
  const rawDirectory = options.rawDirectory ?? (process.env.SENADOTRACKER_DATA_DIR ?? 'data');
  const precheck = await store.transaction(async client => getCheckpointPg(client, 'senate-planning', scope));
  if (!options.force && precheck?.status === 'complete') return { skipped: true };

  const runId = `pg:senado:${randomUUID()}`;
  await store.query(`INSERT INTO civica.ingestion_runs(id,source,started_at,status,parser_version,roster_complete) VALUES($1,'senado',$2,'running','collector-pg-senate-planning-v1',0)`, [runId, new Date().toISOString()]);
  const metrics = emptyInstitutionalMetrics();
  await store.transaction(async client => { await startInstitutionalMetricsPg(client, runId, 'senate-planning', scope); await checkpointPg(client, 'senate-planning', scope, { status: 'running' }); });
  try {
    const http = options.http ?? new InstitutionalHttp({ delayMs: 180 });
    const pcaResponse = await http.bytes(pcaUrl, { Accept: 'text/csv' });
    const sanctionResponse = await http.bytes(sanctionUrl(options.year), { Accept: 'text/csv' });
    const plans = parseSenatePca(pcaResponse.bytes);
    const sanctions = parseSenateSanctions(sanctionResponse.bytes);
    metrics.requests = 2; metrics.bytes = pcaResponse.bytes.length + sanctionResponse.bytes.length; metrics.recordsFetched = plans.length + sanctions.length;

    const result = await store.transaction(async (client: PoolClient) => {
      const pcaRaw = await persistInstitutionalRawPg(client, runId, rawDirectory, pcaResponse);
      const sanctionRaw = await persistInstitutionalRawPg(client, runId, rawDirectory, sanctionResponse);
      const now = new Date().toISOString(); const batchDataset = 'pca_penalidades';
      await client.query(`INSERT INTO civica_finance_poc.institutional_collection_batches(id,institution,source_system,dataset,period_from,period_to,published_at,availability,record_count,reconciliation) VALUES ($1,'SENADO','senado_transparencia',$2,NULL,NULL,$3,'available',$4,$5)`,
        [runId, batchDataset, now, metrics.recordsFetched, metrics]);
      const planRecords = new Map<number, string>();
      for (const year of [...new Set(plans.map(row => row.year))]) {
        const record = await stageInstitutionalSourceRecordPg(client, { batchId: runId, sourceSystem: 'senado_transparencia', entityType: 'pca', externalKey: String(year), payload: { year, items: plans.filter(row => row.year === year) }, fetchedAt: pcaResponse.fetchedAt, rawId: pcaRaw.rawId });
        planRecords.set(year, record.id);
        await client.query(
          `INSERT INTO civica_finance_poc.procurement_plans(id,institution,source_system,source_plan_id,plan_year,status,published_at,source_record_id) VALUES ($1,'SENADO','senado_transparencia',$2,$3,$4,$5,$6)
           ON CONFLICT(source_system,source_plan_id) DO UPDATE SET status=excluded.status,published_at=excluded.published_at,source_record_id=excluded.source_record_id`,
          [stableInstitutionalId('plan', 'senado', year), String(year), year, 'publicado', pcaResponse.fetchedAt, record.id],
        );
      }
      for (const row of plans) {
        const recordId = planRecords.get(row.year)!;
        await client.query(
          `INSERT INTO civica_finance_poc.procurement_plan_items(id,plan_id,source_system,source_item_id,category,description,planned_at,currency,estimated_value_scaled,value_scale,source_record_id) VALUES ($1,$2,'senado_transparencia',$3,$4,$5,$6,'BRL',$7,2,$8)
           ON CONFLICT(source_system,source_item_id) DO UPDATE SET category=excluded.category,description=excluded.description,estimated_value_scaled=excluded.estimated_value_scaled,source_record_id=excluded.source_record_id`,
          [stableInstitutionalId('plan_item', 'senado', row.number), stableInstitutionalId('plan', 'senado', row.year), row.number, row.kind, [row.title, row.object].filter(Boolean).join(' — '), `${row.year}-01-01`, row.plannedValueScaled, recordId],
        );
        metrics.recordsInserted++;
      }
      for (const row of sanctions) {
        const externalKey = [row.process, row.ordinance, row.document].join(':');
        const record = await stageInstitutionalSourceRecordPg(client, { batchId: runId, sourceSystem: 'senado_transparencia', entityType: 'supplier_sanction', externalKey, payload: row, fetchedAt: sanctionResponse.fetchedAt, rawId: sanctionRaw.rawId });
        const supplier = await resolveStrongSupplierPg(client, { document: row.document, name: row.name, source: 'senado_transparencia', sourceRecordId: record.id, institution: 'SENADO', role: 'INSTITUTIONAL_TENDER', observedAt: sanctionResponse.fetchedAt });
        await client.query(
          `INSERT INTO civica_finance_poc.supplier_sanctions(id,supplier_id,institution,source_system,source_sanction_id,kind,reason,start_at,end_at,status,source_record_id) VALUES ($1,$2,'SENADO','senado_transparencia',$3,$4,$5,$6,$7,'publicada',$8)
           ON CONFLICT(source_system,source_sanction_id) DO UPDATE SET supplier_id=excluded.supplier_id,kind=excluded.kind,reason=excluded.reason,start_at=excluded.start_at,end_at=excluded.end_at,status=excluded.status,source_record_id=excluded.source_record_id`,
          [stableInstitutionalId('sanction', 'senado', externalKey), supplier?.supplierId ?? null, externalKey, row.kind, [row.scope, row.publication, row.ordinance, row.contract].filter(Boolean).join(' · '), row.startAt, row.endAt, record.id],
        );
        metrics.recordsInserted++;
      }
      await client.query(`INSERT INTO civica_finance_poc.active_institutional_publications VALUES ('SENADO','senado_transparencia',$1,$2) ON CONFLICT(institution,source_system,dataset) DO UPDATE SET batch_id=excluded.batch_id`, [batchDataset, runId]);
      await client.query(`UPDATE civica.ingestion_runs SET status='published',finished_at=$1,expected_count=$2,roster_complete=1,reconciliation_json=$3 WHERE id=$4`, [now, metrics.recordsFetched, metrics, runId]);
      await finishInstitutionalMetricsPg(client, runId, 'senate-planning', scope, metrics, 'complete');
      await checkpointPg(client, 'senate-planning', scope, { status: 'complete', metadata: { runId, plans: plans.length, sanctions: sanctions.length } });
      return { runId, plans: plans.length, sanctions: sanctions.length };
    });
    options.progress?.(`PCA: ${plans.length}; penalidades: ${sanctions.length}`);
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await store.transaction(async client => { try { await finishInstitutionalMetricsPg(client, runId, 'senate-planning', scope, metrics, 'failed', message); } catch {} await checkpointPg(client, 'senate-planning', scope, { status: 'failed', error: message }); }).catch(() => {});
    await store.query(`UPDATE civica.ingestion_runs SET status='failed',finished_at=$1,error=$2 WHERE id=$3`, [new Date().toISOString(), message, runId]).catch(() => {});
    throw error;
  }
}
