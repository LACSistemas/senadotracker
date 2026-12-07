import { openPool } from './exec/db.ts';
import { extractTseMunicipalities, mergeTseMunicipalityYears, buildMunicipalityCrosswalk, type IbgeMunicipality } from '../apps/collector/src/elections-territory.ts';

/** Passo 1 (validação, sem escrever nada): monta o crosswalk município TSE↔IBGE a partir dos 5
 * arquivos `detalhe_votacao_munzona_{ano}_BRASIL.csv` (pequenos, só dados agregados por município/zona,
 * nunca os arquivos por candidato) e mede a taxa de correspondência contra `civica_exec.exec_entity`. */
const years = ['2006', '2010', '2014', '2018', '2022'];
const perYear = await Promise.all(years.map(y => extractTseMunicipalities(`.scratch_tse/detalhe_votacao_munzona_${y}_BRASIL.csv`)));
perYear.forEach((rows, i) => console.log(`${years[i]}: ${rows.length} municípios distintos`));
const tse = mergeTseMunicipalityYears(perYear);
console.log(`Total TSE distinto (uf,código) ao longo de 2006-2022: ${tse.length}`);

const pool = openPool();
const target = (await pool.query<{ current_database: string }>('select current_database()')).rows[0]?.current_database;
if (target !== 'projetoeleitor_db') throw new Error(`Unexpected target database: ${target ?? '<empty>'}`);
const ibgeRows = await pool.query<{ ibge7: string; uf: string; name: string }>(
  `select ibge7, uf, name from civica_exec.exec_entity where kind = 4`
);
await pool.end();
const ibge: IbgeMunicipality[] = ibgeRows.rows.map(r => ({ ibge7: Number(r.ibge7), uf: r.uf, name: r.name }));
console.log(`civica_exec.exec_entity kind=4: ${ibge.length} municípios`);

const result = buildMunicipalityCrosswalk(tse, ibge);
const counts = { exact: 0, loose: 0, manual: 0, foreign: 0, transit: 0, none: 0 };
for (const e of result.entries) counts[e.matchMethod]++;
const realMunicipalities = tse.length - counts.foreign - counts.transit;
console.log(`exact=${counts.exact} loose=${counts.loose} manual=${counts.manual} foreign(ZZ)=${counts.foreign} transit(VT)=${counts.transit} none=${counts.none}`);
console.log(`Correspondência entre municípios reais: ${counts.exact + counts.loose + counts.manual}/${realMunicipalities} (${(100 * (counts.exact + counts.loose + counts.manual) / realMunicipalities).toFixed(2)}%)`);
console.log(`Não correspondidos (excluindo exterior/trânsito): ${result.unmatched.length}`);
for (const u of result.unmatched) console.log(`  ${u.uf} ${u.tseCode} ${JSON.stringify(u.tseNames)}`);

const fs = await import('node:fs/promises');
await fs.writeFile('.scratch_tse/crosswalk-report.json', JSON.stringify({
  totalTse: tse.length, totalIbge: ibge.length, counts, realMunicipalities,
  unmatched: result.unmatched,
}, null, 2));
console.log('Relatório salvo em .scratch_tse/crosswalk-report.json');
