import { randomUUID, createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { PostgresCollectorStore } from './postgres-collector.ts';
import { parsePriceIndex, series, sourceUrl, type PriceIndexCode } from './price-index.ts';

/** Onda 0 do porte de procurement/financeiro pra Postgres: o IPCA do IBGE nunca teve coletor
 * vivo depois do corte pro Postgres (o schema `civica_elections_poc.price_index_*` ficou com os
 * dados de uma carga única feita na migração, parado em 2026-08). `source='ibge'` é novo em
 * `civica.ingestion_runs` — precisa existir primeiro em `civica.sources` por causa da FK. */
export async function collectPriceIndexPostgres(options: { code?: PriceIndexCode; smoke?: boolean } = {}) {
  const code = options.code ?? 'ipca';
  const store = new PostgresCollectorStore(); await store.assertTarget();
  const url = sourceUrl(code);
  const response = await fetch(url, { headers: { accept: 'application/json' } });
  if (!response.ok) throw new Error(`IBGE respondeu ${response.status} para ${code}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const points = parsePriceIndex(bytes);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const rawPath = resolve(process.env.SENADOTRACKER_DATA_DIR ?? 'data', 'raw-postgres', `${sha256}.bin`);
  await mkdir(dirname(rawPath), { recursive: true });
  await writeFile(rawPath, bytes);

  const result = await store.transaction(async client => {
    await client.query(`INSERT INTO civica.sources(id,base_url) VALUES('ibge','https://servicodados.ibge.gov.br/api/v3/') ON CONFLICT(id) DO NOTHING`);
    const runId = `pg:ibge:${randomUUID()}`;
    const now = new Date().toISOString();
    await client.query(`INSERT INTO civica.ingestion_runs(id,source,started_at,status,parser_version,roster_complete) VALUES($1,'ibge',$2,'running','collector-pg-price-index-v1',0)`, [runId, now]);
    const rawId = `pgraw:${sha256}`;
    await client.query(`INSERT INTO civica.raw_objects(id,run_id,url,fetched_at,status,content_type,sha256,path,bytes) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(id) DO NOTHING`,
      [rawId, runId, url, now, response.status, response.headers.get('content-type') ?? 'application/json', sha256, rawPath, bytes.byteLength]);

    if (!points.length) throw new Error('Lote de índice vazio');
    const months = points.map(p => p.referenceMonth).sort();
    const note = `${series[code].label}. Série mensal publicada pelo IBGE de ${months[0]} a ${months.at(-1)}.`;
    // price_index_batches precisa existir antes dos values que o referenciam como batch_id (mesma
    // ordem batch-antes-do-filho de toda publicação neste coletor).
    await client.query(`INSERT INTO civica_elections_poc.price_index_batches(id,index_code,published_at,availability,first_month,last_month,record_count,official_url,note) VALUES($1,$2,$3,'available',$4,$5,$6,$7,$8)`,
      [runId, code, now, months[0], months.at(-1), points.length, url, note]);
    for (const point of points) await client.query(`INSERT INTO civica_elections_poc.price_index_values(batch_id,index_code,reference_month,index_scaled,raw_id) VALUES($1,$2,$3,$4,$5)`,
      [runId, code, point.referenceMonth, point.indexScaled, rawId]);
    if (!options.smoke) await client.query(`INSERT INTO civica_elections_poc.active_price_index_publications(index_code,batch_id) VALUES($1,$2) ON CONFLICT(index_code) DO UPDATE SET batch_id=excluded.batch_id`, [code, runId]);
    await client.query(`UPDATE civica.ingestion_runs SET status='published',finished_at=$1,expected_count=$2 WHERE id=$3`, [now, points.length, runId]);
    return { code, runId, url, months: points.length, first: months[0], last: months.at(-1), publication: options.smoke ? 'isolated' : 'active' };
  });
  await store.pool.end();
  return result;
}
