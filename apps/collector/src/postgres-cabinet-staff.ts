import { readFile, mkdir, stat, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import type { PoolClient } from 'pg';
import type { CabinetMonthlyBudget, FunctionalStaffAssignment, Source } from '@senadotracker/domain';
import { PostgresCollectorStore } from './postgres-collector.ts';
import { parseCamaraStaff, parseCamaraBudgetHtml } from './camara-cabinet.ts';
import { parseSenateStaffPage } from './senate-staff.ts';

/** Postgres port of the SQLite-era camara-cabinet.ts/senate-staff.ts collectors
 * (cut over to the "SQLite runtime permanently disabled" path and never ported).
 * Reuses their pure parsers; only the DB orchestration below is new. */

type Availability = 'available' | 'partial' | 'unavailable';
const staffUrl = 'https://dadosabertos.camara.leg.br/arquivos/funcionarios/csv/funcionarios.csv';

async function fetchBytes(url: string, accept: string) {
  const response = await fetch(url, { headers: { Accept: accept, 'User-Agent': 'Cívica/0.1 (official-data-research)' } });
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (response.status !== 200) throw new Error(`HTTP ${response.status} em ${new URL(url).pathname}`);
  return { bytes, contentType: response.headers.get('content-type') ?? 'application/octet-stream', fetchedAt: new Date().toISOString() };
}

async function cachedPage(url: string, cacheFile: string) {
  try {
    const [bytes, info] = await Promise.all([readFile(cacheFile), stat(cacheFile)]);
    return { bytes: new Uint8Array(bytes), contentType: 'text/html; charset=utf-8', fetchedAt: info.mtime.toISOString(), cached: true };
  } catch {
    const response = await fetchBytes(url, 'text/html');
    await mkdir(dirname(cacheFile), { recursive: true });
    await writeFile(cacheFile, response.bytes);
    return { ...response, cached: false };
  }
}

async function activeExternalIds(store: PostgresCollectorStore, source: Source) {
  const rows = (await store.query<{ external_id: string }>(
    `SELECT p.external_id FROM civica.profiles p JOIN civica.active_publications a ON a.source=$1 AND a.batch_id=p.batch_id WHERE p.external_id IS NOT NULL ORDER BY p.external_id`,
    [source],
  )).rows;
  return rows.map(r => r.external_id);
}

/** Keeps the legacy identity bridge used by functional_staff_assignments/cabinet_monthly_budgets'
 * FKs in step with whoever is currently published, so newly seated/substitute parliamentarians
 * (missing from this table since it was last filled at the SQLite->Postgres cutover) don't abort
 * the whole publish. */
async function syncExternalIdentifiers(client: PoolClient, source: Source) {
  await client.query(
    `INSERT INTO civica.external_identifiers(source,external_id,person_id)
     SELECT $1,p.external_id,p.person_id FROM civica.profiles p JOIN civica.active_publications a ON a.source=$1 AND a.batch_id=p.batch_id
     WHERE p.external_id IS NOT NULL ON CONFLICT (source,external_id) DO NOTHING`,
    [source],
  );
}

async function markFailed(store: PostgresCollectorStore, runId: string, error: unknown) {
  await store.query(`UPDATE civica.ingestion_runs SET status='failed',finished_at=$1,error=$2 WHERE id=$3`, [new Date().toISOString(), error instanceof Error ? error.message : String(error), runId]).catch(() => {});
}

async function publishStaffSnapshotPostgres(client: PoolClient, runId: string, source: Source, observedAt: string, availability: Availability, note: string, rows: FunctionalStaffAssignment[]) {
  const keys = new Set<string>();
  for (const row of rows) {
    if (!row.staffKey || !row.name.trim() || !row.relationship.trim() || !row.unitLabel.trim() || keys.has(row.staffKey)) throw new Error('Pessoa funcional inválida ou duplicada');
    keys.add(row.staffKey);
    if (row.startedAt && row.endedAt && row.endedAt < row.startedAt) throw new Error('Intervalo funcional invertido');
  }
  const now = new Date().toISOString();
  await client.query(`INSERT INTO civica.staff_snapshot_batches(id,source,observed_at,published_at,availability,note,record_count) VALUES($1,$2,$3,$4,$5,$6,$7)`, [runId, source, observedAt, now, availability, note, rows.length]);
  for (const row of rows) {
    await client.query(
      `INSERT INTO civica.functional_staff_assignments(batch_id,source,staff_key,functional_id,name,relationship,position,role,unit_id,unit_label,appointed_at,started_at,ended_at,observed_at,external_id,match_status,raw_id,payload) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
      [runId, row.source, row.staffKey, row.functionalId, row.name, row.relationship, row.position, row.role, row.unitId, row.unitLabel, row.appointedAt, row.startedAt, row.endedAt, row.observedAt, row.externalId, row.matchStatus, row.rawId, JSON.stringify(row)],
    );
  }
  await client.query(`INSERT INTO civica.active_staff_snapshot_publications(source,batch_id) VALUES($1,$2) ON CONFLICT(source) DO UPDATE SET batch_id=excluded.batch_id`, [source, runId]);
  await client.query(`UPDATE civica.ingestion_runs SET status='published',finished_at=$1,expected_count=$2,roster_complete=1,reconciliation_json=$3 WHERE id=$4`, [now, rows.length, JSON.stringify({ observedAt, availability, records: rows.length }), runId]);
}

async function publishCabinetBudgetsPostgres(client: PoolClient, runId: string, year: number, availability: Availability, note: string, rows: CabinetMonthlyBudget[]) {
  const keys = new Set<string>();
  for (const row of rows) {
    const key = `${row.externalId}:${row.month}`;
    if (row.source !== 'camara' || row.year !== year || !Number.isInteger(row.month) || row.month < 1 || row.month > 12 || keys.has(key)) throw new Error('Verba mensal inconsistente ou duplicada');
    keys.add(key);
    if (row.availableCents !== null && (!Number.isSafeInteger(row.availableCents) || row.availableCents < 0)) throw new Error('Limite de verba inválido');
    if (row.spentCents !== null && (!Number.isSafeInteger(row.spentCents) || row.spentCents < 0)) throw new Error('Gasto de verba inválido');
  }
  const now = new Date().toISOString();
  await client.query(`INSERT INTO civica.cabinet_budget_batches(id,source,year,published_at,availability,note,record_count) VALUES($1,'camara',$2,$3,$4,$5,$6)`, [runId, year, now, availability, note, rows.length]);
  for (const row of rows) {
    await client.query(`INSERT INTO civica.cabinet_monthly_budgets(batch_id,source,external_id,year,month,available_cents,spent_cents,raw_id,payload) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [runId, row.source, row.externalId, row.year, row.month, row.availableCents, row.spentCents, row.rawId, JSON.stringify(row)]);
  }
  await client.query(`INSERT INTO civica.active_cabinet_budget_publications(source,year,batch_id) VALUES('camara',$1,$2) ON CONFLICT(source,year) DO UPDATE SET batch_id=excluded.batch_id`, [year, runId]);
  await client.query(`UPDATE civica.ingestion_runs SET status='published',finished_at=$1,expected_count=$2,roster_complete=1,reconciliation_json=$3 WHERE id=$4`, [now, rows.length, JSON.stringify({ year, availability, records: rows.length }), runId]);
}

export async function collectCamaraStaffPostgres(options: { file?: string; progress?: (message: string) => void } = {}) {
  const store = new PostgresCollectorStore(); await store.assertTarget();
  const source: Source = 'camara';
  const currentIds = await activeExternalIds(store, source);
  const fetched = options.file
    ? { bytes: new Uint8Array(await readFile(options.file)), contentType: 'text/csv; charset=utf-8', fetchedAt: new Date().toISOString() }
    : await fetchBytes(staffUrl, 'text/csv');
  const runId = await store.startRun(source);
  try {
    const rawId = await store.saveRaw(runId, { url: staffUrl, fetchedAt: fetched.fetchedAt, status: 200, contentType: fetched.contentType, bytes: fetched.bytes });
    const parsed = parseCamaraStaff(fetched.bytes, rawId, fetched.fetchedAt, new Set(currentIds));
    const availability: Availability = parsed.report.pending || parsed.report.ambiguous ? 'partial' : 'available';
    await store.transaction(async client => {
      await syncExternalIdentifiers(client, source);
      await publishStaffSnapshotPostgres(client, runId, source, fetched.fetchedAt, availability, `Snapshot oficial da Câmara coletado em ${fetched.fetchedAt}; unidades não parlamentares não são atribuídas a deputados.`, parsed.rows);
    });
    options.progress?.(`camara staff: ${parsed.rows.length} registros publicados`);
    await store.pool.end();
    return { runId, observedAt: fetched.fetchedAt, availability, records: parsed.rows.length, ...parsed.report, published: true };
  } catch (error) { await markFailed(store, runId, error); await store.pool.end(); throw error; }
}

export async function collectCamaraBudgetsPostgres(options: { year: number; ids?: string[]; cacheDirectory?: string; delayMs?: number; progress?: (message: string) => void }) {
  if (!Number.isInteger(options.year) || options.year < 2008 || options.year > 2100) throw new Error('Ano de verba inválido');
  const store = new PostgresCollectorStore(); await store.assertTarget();
  const source: Source = 'camara';
  const currentIds = await activeExternalIds(store, source);
  const allowed = new Set(currentIds);
  const ids = options.ids?.length ? options.ids : currentIds;
  if (ids.some(id => !allowed.has(id))) throw new Error('Recorte contém deputado fora do cadastro ativo');
  const runId = await store.startRun(source);
  const cacheDirectory = options.cacheDirectory ?? resolve(process.env.SENADOTRACKER_DATA_DIR ?? 'data', 'cache', 'camara-budget');
  const rows: CabinetMonthlyBudget[] = []; const failures: { externalId: string; error: string }[] = []; let cacheHits = 0;
  try {
    for (let index = 0; index < ids.length; index++) {
      const id = ids[index]!;
      const url = `https://www.camara.leg.br/deputados/${id}/verba-gabinete?ano=${options.year}`;
      const cacheFile = resolve(cacheDirectory, String(options.year), `${id}.html`);
      try {
        const response = await cachedPage(url, cacheFile);
        if (response.cached) cacheHits++; else await new Promise(r => setTimeout(r, options.delayMs ?? 180));
        const rawId = await store.saveRaw(runId, { url, fetchedAt: response.fetchedAt, status: 200, contentType: response.contentType, bytes: response.bytes });
        rows.push(...parseCamaraBudgetHtml(new TextDecoder('utf-8').decode(response.bytes), id, options.year, rawId));
      } catch (error) { failures.push({ externalId: id, error: error instanceof Error ? error.message : String(error) }); }
      options.progress?.(`${index + 1}/${ids.length} deputados`);
    }
    if (!rows.length) throw new Error('Nenhuma série mensal válida foi coletada');
    const duplicate = new Set<string>();
    for (const row of rows) { const key = `${row.externalId}:${row.month}`; if (duplicate.has(key)) throw new Error(`Mês duplicado no lote: ${key}`); duplicate.add(key); }
    const covered = new Set(rows.map(x => x.externalId)).size;
    const availability: Availability = failures.length ? 'partial' : 'available';
    const note = `Verba mensal oficial; ${covered}/${ids.length} deputados no recorte. 13º, férias e auxílio-alimentação ficam fora desta verba conforme a Câmara.`;
    await store.transaction(async client => { await syncExternalIdentifiers(client, source); await publishCabinetBudgetsPostgres(client, runId, options.year, availability, note, rows); });
    options.progress?.(`camara budget: ${rows.length} meses publicados`);
    await store.pool.end();
    return { year: options.year, runId, deputiesRequested: ids.length, deputiesCovered: covered, months: rows.length, availableCents: rows.reduce((n, x) => n + (x.availableCents ?? 0), 0), spentCents: rows.reduce((n, x) => n + (x.spentCents ?? 0), 0), cacheHits, failures, published: true };
  } catch (error) { await markFailed(store, runId, error); await store.pool.end(); throw error; }
}

export async function collectSenateStaffPostgres(options: { year: number; ids?: string[]; cacheDirectory?: string; progress?: (message: string) => void }) {
  const store = new PostgresCollectorStore(); await store.assertTarget();
  const source: Source = 'senado';
  const currentIds = await activeExternalIds(store, source);
  const allowed = new Set(currentIds);
  const ids = options.ids?.length ? options.ids : currentIds;
  if (ids.some(id => !allowed.has(id))) throw new Error('Recorte contém senador fora do cadastro ativo');
  const runId = await store.startRun(source);
  const cacheDirectory = options.cacheDirectory ?? resolve(process.env.SENADOTRACKER_DATA_DIR ?? 'data', 'cache', 'senate-staff');
  const rows: FunctionalStaffAssignment[] = []; const failures: { externalId: string; error: string }[] = []; let cacheHits = 0; let newest = '';
  try {
    for (let index = 0; index < ids.length; index++) {
      const id = ids[index]!;
      const url = `https://www6g.senado.leg.br/transparencia/sen/${id}/pessoal/?ano=${options.year}&local=gabinete&vinculo=TODOS`;
      const cacheFile = resolve(cacheDirectory, String(options.year), `${id}.html`);
      try {
        const response = await cachedPage(url, cacheFile);
        if (response.cached) cacheHits++; else await new Promise(r => setTimeout(r, 180));
        if (response.fetchedAt > newest) newest = response.fetchedAt;
        const rawId = await store.saveRaw(runId, { url, fetchedAt: response.fetchedAt, status: 200, contentType: 'text/html; charset=utf-8', bytes: response.bytes });
        rows.push(...parseSenateStaffPage(new TextDecoder('utf-8').decode(response.bytes), id, options.year, rawId, response.fetchedAt));
      } catch (error) { failures.push({ externalId: id, error: error instanceof Error ? error.message : String(error) }); }
      options.progress?.(`${index + 1}/${ids.length} senadores`);
    }
    if (!rows.length) throw new Error('Nenhuma equipe de gabinete válida foi coletada');
    const availability: Availability = failures.length ? 'partial' : 'available';
    const observedAt = newest || new Date().toISOString();
    for (const row of rows) row.observedAt = observedAt;
    const note = `Páginas individuais de pessoal de gabinete de ${options.year}; efetivos/comissionados usam fcodigo, terceirizados preservam contrato quando disponível.`;
    await store.transaction(async client => { await syncExternalIdentifiers(client, source); await publishStaffSnapshotPostgres(client, runId, source, observedAt, availability, note, rows); });
    options.progress?.(`senate staff: ${rows.length} registros publicados`);
    await store.pool.end();
    return { year: options.year, runId, senatorsRequested: ids.length, senatorsCovered: ids.length - failures.length, records: rows.length, cacheHits, failures, published: true };
  } catch (error) { await markFailed(store, runId, error); await store.pool.end(); throw error; }
}
