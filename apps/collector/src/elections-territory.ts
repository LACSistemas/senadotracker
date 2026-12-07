import { createReadStream } from 'node:fs';
import type { Candidacy, Profile } from '@senadotracker/domain';
import { searchText } from '@senadotracker/domain';
import { linkCandidacies } from './elections.ts';

/**
 * Município↔zona do TSE para o histórico eleitoral territorial ("Votações"). O TSE usa um código de
 * município próprio (`CD_MUNICIPIO`), diferente do IBGE usado em `civica_exec.exec_entity` — o crosswalk
 * é construído por nome normalizado + UF, não por código.
 */

export interface TseMunicipalityRow { uf: string; tseCode: string; name: string }

/** Parser tolerante (não exige header fixo): localiza colunas pelo nome, ignora as que não existem.
 * Usado só pra extrair poucas colunas estáveis (SG_UF/CD_MUNICIPIO/NM_MUNICIPIO) de arquivos cujo
 * esquema completo pode variar entre anos — ao contrário de `streamTseCsv` (elections.ts), que valida
 * o cabeçalho inteiro e é usado onde o esquema precisa ser exato. */
export async function* streamTseCsvLenient(file: string): AsyncGenerator<Record<string, string>> {
  const decoder = new TextDecoder('windows-1252');
  let field = '', record: string[] = [], quoted = false, headers: string[] | null = null;
  const emit = () => { record.push(field); field = ''; const out = record; record = []; return out; };
  const consume = function* (text: string): Generator<string[]> {
    for (let i = 0; i < text.length; i++) {
      const c = text[i]!;
      if (quoted) { if (c === '"' && text[i + 1] === '"') { field += '"'; i++; } else if (c === '"') quoted = false; else field += c; }
      else if (c === '"' && !field) quoted = true;
      else if (c === ';') { record.push(field); field = ''; }
      else if (c === '\n') { if (field.endsWith('\r')) field = field.slice(0, -1); yield emit(); }
      else field += c;
    }
  };
  const handle = function* (rows: Iterable<string[]>): Generator<Record<string, string>> {
    for (const values of rows) {
      if (!headers) { headers = values; if (headers[0]?.charCodeAt(0) === 0xfeff) headers[0] = headers[0].slice(1); continue; }
      if (values.length === 1 && values[0] === '') continue;
      const row: Record<string, string> = {};
      for (let i = 0; i < headers.length; i++) row[headers[i]!] = values[i] ?? '';
      yield row;
    }
  };
  for await (const chunk of createReadStream(file)) yield* handle(consume(decoder.decode(chunk as Buffer, { stream: true })));
  yield* handle(consume(decoder.decode()));
  if (field || record.length) yield* handle([emit()]);
}

/** Extrai o universo distinto (UF, código TSE, nome) de um arquivo `detalhe_votacao_munzona_{ano}_BRASIL.csv`. */
export async function extractTseMunicipalities(file: string): Promise<TseMunicipalityRow[]> {
  const seen = new Map<string, TseMunicipalityRow>();
  for await (const row of streamTseCsvLenient(file)) {
    const uf = row.SG_UF?.trim(), code = row.CD_MUNICIPIO?.trim(), name = row.NM_MUNICIPIO?.trim();
    if (!uf || !code || !name) continue;
    const key = `${uf}:${code}`;
    if (!seen.has(key)) seen.set(key, { uf, tseCode: code, name });
  }
  return [...seen.values()];
}

export interface TseMunicipalityVariants { uf: string; tseCode: string; names: string[] }

/** O TSE às vezes grafa o nome de um município de um jeito num ano e de outro jeito em anos seguintes
 * (ex.: renomeação oficial que o TSE só reflete tempo depois, ou correção ortográfica) — o código
 * (`CD_MUNICIPIO`) é o identificador estável, não o nome. Junta todas as grafias vistas por código ao
 * longo dos anos para dar múltiplas chances de casar contra o IBGE. */
export function mergeTseMunicipalityYears(perYear: TseMunicipalityRow[][]): TseMunicipalityVariants[] {
  const byKey = new Map<string, TseMunicipalityVariants>();
  for (const rows of perYear) for (const row of rows) {
    const key = `${row.uf}:${row.tseCode}`;
    const existing = byKey.get(key);
    if (existing) { if (!existing.names.includes(row.name)) existing.names.push(row.name); }
    else byKey.set(key, { uf: row.uf, tseCode: row.tseCode, names: [row.name] });
  }
  return [...byKey.values()];
}

/** Resolvidos manualmente (confirmados um a um — não é palpite): renomeações oficiais que o TSE não
 * reflete nos nomes do seu CSV (ex.: Boa Saúde/RN -> Januário Cicco em 2009) ou grafias cuja distância
 * de edição ficou alta demais pra aceitar automaticamente apesar de ser claramente o mesmo município. */
const MANUAL_MUNICIPALITY_OVERRIDES: Record<string, number> = {
  'RN:17035': 2405306, // "Boa Saúde" -> Januário Cicco (renomeado por lei estadual em 2009)
  'RO:00256': 1100098, // "Espigão do Oeste" -> Espigão D'Oeste
  'MG:41092': 3105509, // "Barão de Monte Alto" -> Barão do Monte Alto
  'MG:53031': 3165206, // "São Thomé das Letras" -> São Tomé das Letras
  'PA:04120': 1502954, // "Eldorado dos Carajás" -> Eldorado do Carajás
  'MG:44571': 3122900, // "Dona Eusébia" -> Dona Euzébia
  'RO:00337': 1100346, // "Alvorada do Oeste" -> Alvorada D'Oeste
  'MT:91553': 5107800, // "Santo Antônio do Leverger" -> Santo Antônio de Leverger
  'SP:71013': 3550001, // "São Luís do Paraitinga" -> São Luiz do Paraitinga
};

export interface IbgeMunicipality { ibge7: number; uf: string; name: string }
export interface MunicipalityCrosswalkEntry { uf: string; tseCode: string; tseNames: string[]; ibge7: number | null; ibgeName: string | null; matchMethod: 'exact' | 'loose' | 'manual' | 'foreign' | 'transit' | 'none' }
export interface MunicipalityCrosswalkResult { entries: MunicipalityCrosswalkEntry[]; matched: number; unmatched: MunicipalityCrosswalkEntry[] }

/** Remove pontuação (apóstrofo, hífen) além de acentos — o TSE grafa "D OESTE" onde o IBGE grafa
 * "D'OESTE", e "MOJI-MIRIM" onde o IBGE grafa "MOGI MIRIM" muda só a pontuação/hífen em parte dos casos. */
const loose = (name: string) => searchText(name).replace(/[^a-z0-9]+/g, ' ').trim();

/** Casa por nome normalizado (searchText) dentro da mesma UF; município é identificável de forma
 * segura só por nome+UF (não há colisão de nome dentro do mesmo estado no universo real brasileiro).
 * UF "ZZ" (exterior) e "VT" (voto em trânsito) não são municípios IBGE — marcados à parte, não contam
 * como falha de correspondência. Tenta cada grafia vista ao longo dos anos (exata, depois frouxa —
 * ignorando pontuação) antes de desistir. */
export function buildMunicipalityCrosswalk(tse: TseMunicipalityVariants[], ibge: IbgeMunicipality[]): MunicipalityCrosswalkResult {
  const byUfName = new Map<string, IbgeMunicipality>();
  const byUfLoose = new Map<string, IbgeMunicipality>();
  const byIbge7 = new Map<number, IbgeMunicipality>();
  for (const m of ibge) { byUfName.set(`${m.uf}:${searchText(m.name)}`, m); byUfLoose.set(`${m.uf}:${loose(m.name)}`, m); byIbge7.set(m.ibge7, m); }
  const entries: MunicipalityCrosswalkEntry[] = tse.map(row => {
    for (const name of row.names) {
      const exact = byUfName.get(`${row.uf}:${searchText(name)}`);
      if (exact) return { uf: row.uf, tseCode: row.tseCode, tseNames: row.names, ibge7: exact.ibge7, ibgeName: exact.name, matchMethod: 'exact' as const };
    }
    for (const name of row.names) {
      const looseHit = byUfLoose.get(`${row.uf}:${loose(name)}`);
      if (looseHit) return { uf: row.uf, tseCode: row.tseCode, tseNames: row.names, ibge7: looseHit.ibge7, ibgeName: looseHit.name, matchMethod: 'loose' as const };
    }
    const manual = MANUAL_MUNICIPALITY_OVERRIDES[`${row.uf}:${row.tseCode}`];
    if (manual !== undefined) { const m = byIbge7.get(manual); if (m) return { uf: row.uf, tseCode: row.tseCode, tseNames: row.names, ibge7: m.ibge7, ibgeName: m.name, matchMethod: 'manual' as const }; }
    if (row.uf === 'ZZ') return { uf: row.uf, tseCode: row.tseCode, tseNames: row.names, ibge7: null, ibgeName: null, matchMethod: 'foreign' as const };
    if (row.uf === 'VT') return { uf: row.uf, tseCode: row.tseCode, tseNames: row.names, ibge7: null, ibgeName: null, matchMethod: 'transit' as const };
    return { uf: row.uf, tseCode: row.tseCode, tseNames: row.names, ibge7: null, ibgeName: null, matchMethod: 'none' as const };
  });
  const unmatched = entries.filter(e => e.matchMethod === 'none');
  return { entries, matched: entries.filter(e => e.matchMethod === 'exact' || e.matchMethod === 'loose' || e.matchMethod === 'manual').length, unmatched };
}

// ------------------------------------------------------------------------------------------- Dataset A (votos por município/zona)
const empty = (v: unknown) => { const s = String(v ?? '').trim(); return !s || s === '#NULO#' || s === '#NULO' ? '' : s; };
const relevantOffice = (office: string) => ['senador', 'deputado federal'].includes(searchText(office));
const civilDate = (v: unknown) => { const s = empty(v), m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s); return m ? `${m[3]}-${m[2]}-${m[1]}` : s || null; };

interface DatasetACandidateBio { sequenceId: string; name: string; ballotName: string; uf: string; office: string; party: string | null; electionDate: string | null; year: number }
interface DatasetAVoteRow { tseMunicipalityCode: string; zoneNumber: number; votes: number }

/** Lê `votacao_candidato_munzona_{ano}_{UF}.csv` (NUNCA a variante `_BRASIL`, multi-GB) e emite só
 * linhas de senador/deputado federal, turno 1 — a imensa maioria do arquivo é vereador/prefeito/estadual,
 * fora do escopo de "Votações" do parlamentar. Não é o dataset "candidatos" (registro/bens, não baixado
 * para 2006/2010/2014): só os campos de identidade mínimos pra casar contra o roster atual. */
export async function* streamDatasetARows(file: string): AsyncGenerator<{ candidate: DatasetACandidateBio; vote: DatasetAVoteRow }> {
  for await (const row of streamTseCsvLenient(file)) {
    const office = row.DS_CARGO ?? '';
    if (!relevantOffice(office) || Number(row.NR_TURNO) !== 1) continue;
    const sequenceId = empty(row.SQ_CANDIDATO), name = empty(row.NM_CANDIDATO), uf = empty(row.SG_UF);
    const rawCode = empty(row.CD_MUNICIPIO), code = rawCode ? rawCode.padStart(5, '0') : ''; // este dataset não preenche zeros à esquerda (ao contrário de detalhe_votacao_munzona); precisa igualar ao crosswalk
    const votes = Number(row.QT_VOTOS_NOMINAIS), zoneNumber = Number(row.NR_ZONA), year = Number(row.ANO_ELEICAO);
    if (!sequenceId || !name || !uf || !code || !Number.isFinite(votes) || !Number.isFinite(zoneNumber) || !Number.isFinite(year)) continue;
    yield {
      candidate: { sequenceId, name, ballotName: empty(row.NM_URNA_CANDIDATO) || name, uf, office, party: empty(row.SG_PARTIDO) || null, electionDate: civilDate(row.DT_ELEICAO), year },
      vote: { tseMunicipalityCode: code, zoneNumber, votes },
    };
  }
}

export interface TerritorialVoteOutput { year: number; uf: string; tseMunicipalityCode: string; zoneNumber: number; sequenceId: string; personId: string; office: string; votes: number }
export interface DatasetAProcessResult { votes: TerritorialVoteOutput[]; matchedCandidates: number; distinctCandidates: number }

/** Casa cada candidato distinto do arquivo (por `SQ_CANDIDATO`, uma vez — mesmo candidato repete uma
 * linha por município/zona) contra o roster ATIVO atual de senado/câmara via `linkCandidacies`
 * (elections.ts). Só emite linhas de voto para candidatos com `matchStatus==='confirmed'` — ou seja,
 * pessoas hoje rastreadas pela Cívica; o universo total de candidatos não é mantido (orçamento de
 * armazenamento, e fora do propósito da seção "Votações" de um parlamentar). */
export async function processDatasetAFile(file: string, roster: (Profile & { personId: string })[]): Promise<DatasetAProcessResult> {
  const matchCache = new Map<string, string | null>();
  const votes: TerritorialVoteOutput[] = [];
  for await (const { candidate, vote } of streamDatasetARows(file)) {
    let personId = matchCache.get(candidate.sequenceId);
    if (personId === undefined) {
      const fake: Candidacy = { electionId: '', sequenceId: candidate.sequenceId, year: candidate.year, round: 1, office: candidate.office, uf: candidate.uf, name: candidate.name, ballotName: candidate.ballotName, ballotNumber: null, party: candidate.party, votes: null, result: null, elected: null, matchStatus: 'pending', personId: null, matchEvidence: [], officialUrl: '', rawId: '', electionDate: candidate.electionDate };
      const [linked] = linkCandidacies([fake], roster);
      personId = linked!.matchStatus === 'confirmed' ? linked!.personId : null;
      matchCache.set(candidate.sequenceId, personId);
    }
    if (!personId) continue;
    votes.push({ year: candidate.year, uf: candidate.uf, tseMunicipalityCode: vote.tseMunicipalityCode, zoneNumber: vote.zoneNumber, sequenceId: candidate.sequenceId, personId, office: candidate.office, votes: vote.votes });
  }
  return { votes, matchedCandidates: [...matchCache.values()].filter((v): v is string => Boolean(v)).length, distinctCandidates: matchCache.size };
}

type Queryable = { query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }> };

/** Roster ATIVO (não histórico) de senado+câmara, no formato `Profile & {personId}` que `linkCandidacies`
 * espera — mesmo padrão de leitura usado em `postgres-pix-identity.ts` (`civica.profiles` join
 * `civica.active_publications`). */
export async function fetchActiveRoster(db: Queryable): Promise<(Profile & { personId: string })[]> {
  const rows = (await db.query(
    `SELECT p.person_id, p.payload FROM civica.profiles p JOIN civica.active_publications a ON a.source = p.payload->>'source' AND a.batch_id = p.batch_id WHERE a.source IN ('senado','camara')`
  )).rows as { person_id: string; payload: Profile }[];
  return rows.map(r => ({ ...r.payload, personId: r.person_id }));
}
