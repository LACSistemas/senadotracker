import { openPool } from './exec/db.ts';
import { extractTseMunicipalities, mergeTseMunicipalityYears, buildMunicipalityCrosswalk, type IbgeMunicipality } from '../apps/collector/src/elections-territory.ts';

/** Para os códigos TSE ainda não resolvidos pelo crosswalk automático (renomeações/grafias antigas),
 * sugere o município IBGE mais próximo na mesma UF por distância de edição — só sugestão, confirmação
 * é manual. */
function levenshtein(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) dp[0]![j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    dp[i]![j] = a[i - 1] === b[j - 1] ? dp[i - 1]![j - 1]! : 1 + Math.min(dp[i - 1]![j]!, dp[i]![j - 1]!, dp[i - 1]![j - 1]!);
  return dp[a.length]![b.length]!;
}

const years = ['2006', '2010', '2014', '2018', '2022'];
const perYear = await Promise.all(years.map(y => extractTseMunicipalities(`.scratch_tse/detalhe_votacao_munzona_${y}_BRASIL.csv`)));
const tse = mergeTseMunicipalityYears(perYear);

const pool = openPool();
const target = (await pool.query<{ current_database: string }>('select current_database()')).rows[0]?.current_database;
if (target !== 'projetoeleitor_db') throw new Error(`Unexpected target database: ${target ?? '<empty>'}`);
const ibgeRows = await pool.query<{ ibge7: string; uf: string; name: string }>(`select ibge7, uf, name from civica_exec.exec_entity where kind = 4`);
await pool.end();
const ibge: IbgeMunicipality[] = ibgeRows.rows.map(r => ({ ibge7: Number(r.ibge7), uf: r.uf, name: r.name }));

const result = buildMunicipalityCrosswalk(tse, ibge);
const byUf = new Map<string, IbgeMunicipality[]>();
for (const m of ibge) (byUf.get(m.uf) ?? byUf.set(m.uf, []).get(m.uf)!).push(m);

for (const u of result.unmatched) {
  const candidates = (byUf.get(u.uf) ?? [])
    .map(m => ({ m, dist: Math.min(...u.tseNames.map(n => levenshtein(n.toUpperCase(), m.name.toUpperCase()))) }))
    .sort((a, b) => a.dist - b.dist)
    .slice(0, 3);
  console.log(`${u.uf} ${u.tseCode} ${JSON.stringify(u.tseNames)} -> ${candidates.map(c => `"${c.m.name}"(ibge7=${c.m.ibge7},dist=${c.dist})`).join(' | ')}`);
}
