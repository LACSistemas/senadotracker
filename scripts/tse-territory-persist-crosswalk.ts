import { openPool } from './exec/db.ts';
import { bulkUpsert } from '../packages/db/src/postgres-budget.ts';
import { ensureElectionsTerritorySchema } from '../packages/db/src/postgres-elections-territory.ts';
import { extractTseMunicipalities, mergeTseMunicipalityYears, buildMunicipalityCrosswalk, type IbgeMunicipality } from '../apps/collector/src/elections-territory.ts';

/** Passo 2: persiste o crosswalk município TSE↔IBGE já validado (100% dos municípios reais, ver
 * `tse-territory-crosswalk.ts`) em `civica_elections_poc.municipality_crosswalk`. Tabela pequena
 * (~5.9k linhas) — sem impacto relevante no orçamento de armazenamento. */
const years = ['2006', '2010', '2014', '2018', '2022'];
const perYear = await Promise.all(years.map(y => extractTseMunicipalities(`.scratch_tse/detalhe_votacao_munzona_${y}_BRASIL.csv`)));
const tse = mergeTseMunicipalityYears(perYear);

const pool = openPool();
const target = (await pool.query<{ current_database: string }>('select current_database()')).rows[0]?.current_database;
if (target !== 'projetoeleitor_db') throw new Error(`Unexpected target database: ${target ?? '<empty>'}`);

const ibgeRows = await pool.query<{ ibge7: string; uf: string; name: string }>(`select ibge7, uf, name from civica_exec.exec_entity where kind = 4`);
const ibge: IbgeMunicipality[] = ibgeRows.rows.map(r => ({ ibge7: Number(r.ibge7), uf: r.uf, name: r.name }));
const result = buildMunicipalityCrosswalk(tse, ibge);

await ensureElectionsTerritorySchema(pool);
const rows = result.entries.map(e => [e.uf, e.tseCode, JSON.stringify(e.tseNames), e.ibge7, e.ibgeName, e.matchMethod]);
const n = await bulkUpsert(pool, 'civica_elections_poc.municipality_crosswalk', ['uf', 'tse_code', 'tse_names', 'ibge7', 'ibge_name', 'match_method'], ['uf', 'tse_code'], rows);
console.log(`Upserted ${n} crosswalk rows`);
const check = await pool.query(`select match_method, count(*) from civica_elections_poc.municipality_crosswalk group by match_method order by 1`);
console.log(check.rows);
await pool.end();
