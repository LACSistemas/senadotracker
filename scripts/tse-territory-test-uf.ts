import { openPool } from './exec/db.ts';
import { processDatasetAFile, fetchActiveRoster } from '../apps/collector/src/elections-territory.ts';

/** Teste de validação num estado pequeno (RR) antes de rodar os 27 estados x 5 anos de verdade. */
const pool = openPool();
const target = (await pool.query<{ current_database: string }>('select current_database()')).rows[0]?.current_database;
if (target !== 'projetoeleitor_db') throw new Error(`Unexpected target database: ${target ?? '<empty>'}`);
const roster = await fetchActiveRoster(pool);
console.log(`Roster ativo: ${roster.length} perfis (senado+câmara)`);
await pool.end();

for (const file of ['.scratch_tse/votacao_candidato_munzona_2022_RR.csv', '.scratch_tse/votacao_candidato_munzona_2006_RR.csv']) {
  const result = await processDatasetAFile(file, roster);
  console.log(`${file}: candidatos distintos=${result.distinctCandidates} confirmados=${result.matchedCandidates} linhas de voto=${result.votes.length}`);
  const bySeq = new Map<string, number>();
  for (const v of result.votes) bySeq.set(v.sequenceId, (bySeq.get(v.sequenceId) ?? 0) + v.votes);
  for (const [seq, total] of bySeq) console.log(`  SQ_CANDIDATO=${seq} personId=${result.votes.find(v => v.sequenceId === seq)?.personId} total votos=${total}`);
}
