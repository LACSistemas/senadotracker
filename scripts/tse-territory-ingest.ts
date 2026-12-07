import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { unlink } from 'node:fs/promises';
import { openPool } from './exec/db.ts';
import { bulkUpsert } from '../packages/db/src/postgres-budget.ts';
import { ensureElectionsTerritorySchema } from '../packages/db/src/postgres-elections-territory.ts';
import { processDatasetAFile, fetchActiveRoster } from '../apps/collector/src/elections-territory.ts';

/** Passo 3: ingestão real de Dataset A (votacao_candidato_munzona) — votos de senador/deputado federal
 * por município/zona, só para candidatos cuja identidade casa com o roster ATIVO (pessoa hoje rastreada).
 * `--dry-run`: conta linhas/estima bytes sem gravar nada (checagem do limite de +5GB antes de escrever).
 * Extrai um arquivo por UF por vez e apaga logo depois (disciplina de disco: zips ficam em Downloads). */
const run = promisify(execFile);
const DRY_RUN = process.argv.includes('--dry-run');
const UFS = ['AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA', 'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO'];
const YEARS = [2022, 2018, 2014, 2010, 2006];
const ZIP_DIR = 'C:/Users/lucas/Downloads';
const SCRATCH = '.scratch_tse';

const pool = openPool();
const target = (await pool.query<{ current_database: string }>('select current_database()')).rows[0]?.current_database;
if (target !== 'projetoeleitor_db') throw new Error(`Unexpected target database: ${target ?? '<empty>'}`);
if (!DRY_RUN) await ensureElectionsTerritorySchema(pool);
const roster = await fetchActiveRoster(pool);
console.log(`Roster ativo: ${roster.length} perfis (senado+câmara). dry-run=${DRY_RUN}`);

let totalRows = 0, totalMatched = 0, totalDistinct = 0;
const perYear: Record<number, { rows: number; matched: number; distinct: number }> = {};
const t0 = Date.now();
for (const year of YEARS) {
  perYear[year] = { rows: 0, matched: 0, distinct: 0 };
  for (const uf of UFS) {
    const entry = `votacao_candidato_munzona_${year}_${uf}.csv`;
    const zip = `${ZIP_DIR}/votacao_candidato_munzona_${year}.zip`;
    const extracted = `${SCRATCH}/${entry}`;
    await run('unzip', ['-o', '-j', zip, entry, '-d', SCRATCH]);
    const result = await processDatasetAFile(extracted, roster);
    await unlink(extracted);
    totalRows += result.votes.length; totalMatched += result.matchedCandidates; totalDistinct += result.distinctCandidates;
    perYear[year]!.rows += result.votes.length; perYear[year]!.matched += result.matchedCandidates; perYear[year]!.distinct += result.distinctCandidates;
    if (!DRY_RUN && result.votes.length) {
      const rows = result.votes.map(v => [v.year, v.uf, v.tseMunicipalityCode, v.zoneNumber, v.sequenceId, v.personId, v.office, null, v.votes]);
      await bulkUpsert(pool, 'civica_elections_poc.tse_territorial_votes', ['year', 'uf', 'tse_municipality_code', 'zone_number', 'sequence_id', 'person_id', 'office', 'ibge7', 'votes'], ['year', 'uf', 'tse_municipality_code', 'zone_number', 'sequence_id'], rows);
    }
    console.log(`${year} ${uf}: ${result.votes.length} linhas (${result.matchedCandidates}/${result.distinctCandidates} candidatos confirmados) — acumulado ${totalRows} linhas, ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  }
}
console.log('--- RESUMO ---');
for (const [year, s] of Object.entries(perYear)) console.log(`${year}: ${s.rows} linhas, ${s.matched} candidatos confirmados de ${s.distinct} distintos`);
console.log(`TOTAL: ${totalRows} linhas, ~${(totalRows * 300 / 1e9).toFixed(3)}GB estimado (300B/linha, conservador)`);
await pool.end();
