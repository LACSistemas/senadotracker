import { webPostgresPool } from '@/lib/postgres-pool';
import { searchText, type Source } from '@senadotracker/domain';
import { directionalVote } from '@senadotracker/db';

export interface FilteredVoteItem {
  deliberationId: string;
  date: string;
  vote: string;
  proposalLabel: string | null;
  description: string | null;
  result: string | null;
  officialUrl: string | null;
}

export interface PartyAlignment {
  partido: string;
  universoComparavel: number;
  votosAlinhados: number;
  percentualAlinhamento: number | null;
}

export interface FilteredVotes {
  year: number;
  theme: string | null;
  themeMatched: string | null;
  total: number;
  items: FilteredVoteItem[];
  alignment: PartyAlignment | null;
}

const PROPOSAL = `COALESCE(v.payload->>'proposalId',d.payload->>'proposalId',d.payload->>'actualVotedProposalId',d.payload->>'anchorProposalId')`;

/** Resolve um tema livre (ex: "saude") pro label exato de `civica_poc.proposal_themes` (ex: "Saúde"),
 * comparando por texto normalizado (sem acento/caixa) -- o catálogo de temas é fechado (~30 labels por
 * Casa), então não precisa de busca difusa, só tolerar grafia. */
async function resolveTheme(source: Source, theme: string): Promise<string | null> {
  const pool = webPostgresPool();
  const rows = (await pool.query(`SELECT DISTINCT label FROM civica_poc.proposal_themes WHERE source=$1`, [source])).rows as Array<{ label: string }>;
  const needle = searchText(theme);
  const exact = rows.find((r) => searchText(r.label) === needle);
  if (exact) return exact.label;
  const partial = rows.find((r) => searchText(r.label).includes(needle) || needle.includes(searchText(r.label)));
  return partial?.label ?? null;
}

/** Votos nominais de plenário de uma pessoa, com filtro opcional de tema (label de
 * `proposal_themes`), direção (sim/nao/abstencao) e alinhamento com a posição majoritária de um
 * partido na MESMA deliberação (usa o `party` já gravado no payload do voto, não reconstrói filiação
 * por data). Pensada pra cobrir combinações livres -- não só a pergunta que motivou ("votos de saúde
 * em que X votou sim", "votos em que X votou igual ao partido Y") -- em vez de uma função por forma. */
export async function personVotesFiltered(
  source: Source,
  externalId: string,
  options: { year: number; theme?: string | null; voteFilter?: 'sim' | 'nao' | 'abstencao' | null; alignedWithParty?: string | null },
): Promise<FilteredVotes | null> {
  try {
    const pool = webPostgresPool();
    const themeMatched = options.theme ? await resolveTheme(source, options.theme) : null;
    if (options.theme && !themeMatched) return { year: options.year, theme: options.theme, themeMatched: null, total: 0, items: [], alignment: null };

    const batchRow = (await pool.query(`SELECT batch_id FROM civica_votes_presence_poc.active_legislative WHERE source=$1 AND year=$2 LIMIT 1`, [source, options.year])).rows[0] as { batch_id: string } | undefined;
    if (!batchRow) return { year: options.year, theme: options.theme ?? null, themeMatched, total: 0, items: [], alignment: null };

    const rows = (
      await pool.query(
        `SELECT v.payload AS vote_payload, d.payload AS delib_payload, d.date::text AS date
           FROM civica_votes_presence_poc.votes v
           JOIN civica_votes_presence_poc.deliberations d ON d.source=v.source AND d.batch_id=v.batch_id AND d.external_id=v.deliberation_id
          WHERE v.source=$1 AND v.batch_id=$2 AND v.external_id=$3
            AND coalesce(d.payload->>'chamberBody','')='PLEN'
            AND ($4::text IS NULL OR EXISTS (
                  SELECT 1 FROM civica_poc.proposal_themes t JOIN civica_poc.active_publications tp ON tp.source=t.source AND tp.batch_id=t.batch_id
                   WHERE t.source=v.source AND t.label=$4 AND t.proposal_id=${PROPOSAL}
                ))
          ORDER BY d.date DESC
          LIMIT 300`,
        [source, batchRow.batch_id, externalId, themeMatched],
      )
    ).rows as Array<{ vote_payload: any; delib_payload: any; date: string }>;

    const withDirection = rows
      .map((r) => ({ ...r, direction: directionalVote(source, r.vote_payload?.vote) }))
      .filter((r) => r.direction !== null)
      .filter((r) => !options.voteFilter || r.direction === options.voteFilter);

    let partyMajorityByDeliberation: Map<string, string | null> | null = null;
    if (options.alignedWithParty) {
      const deliberationIds = [...new Set(withDirection.map((r) => String(r.vote_payload?.deliberationId)))];
      partyMajorityByDeliberation = new Map();
      if (deliberationIds.length) {
        const partyRows = (
          await pool.query(
            `SELECT deliberation_id::text AS deliberation_id, payload->>'vote' AS vote
               FROM civica_votes_presence_poc.votes
              WHERE source=$1 AND batch_id=$2 AND deliberation_id=ANY($3::text[]) AND payload->>'party'=$4`,
            [source, batchRow.batch_id, deliberationIds, options.alignedWithParty],
          )
        ).rows as Array<{ deliberation_id: string; vote: string }>;
        const counts = new Map<string, Map<string, number>>();
        for (const row of partyRows) {
          const direction = directionalVote(source, row.vote);
          if (!direction) continue;
          const byDirection = counts.get(row.deliberation_id) ?? new Map<string, number>();
          byDirection.set(direction, (byDirection.get(direction) ?? 0) + 1);
          counts.set(row.deliberation_id, byDirection);
        }
        for (const [deliberationId, byDirection] of counts) {
          const sorted = [...byDirection.entries()].sort((a, b) => b[1] - a[1]);
          const top = sorted[0]!;
          const isTie = sorted.length > 1 && sorted[1]![1] === top[1];
          partyMajorityByDeliberation.set(deliberationId, isTie ? null : top[0]);
        }
      }
    }

    // Universo comparável = votações desse filtro (tema/direção já aplicados) em que o partido teve
    // posição majoritária clara (sem empate) -- é o denominador certo pra comparar duas PESSOAS entre
    // si ("quem vota mais junto ao partido X, A ou B?"): contagem bruta não serve porque cada pessoa
    // pode ter um número de votos registrados diferente; só o percentual sobre o mesmo universo é
    // comparável.
    const comparable = partyMajorityByDeliberation ? withDirection.filter((r) => partyMajorityByDeliberation!.get(String(r.vote_payload?.deliberationId)) != null) : [];
    const matched = withDirection.filter((r) => {
      if (!partyMajorityByDeliberation) return true;
      const majority = partyMajorityByDeliberation.get(String(r.vote_payload?.deliberationId));
      return majority !== null && majority !== undefined && majority === r.direction;
    });

    const items: FilteredVoteItem[] = matched.map((r) => ({
      deliberationId: String(r.vote_payload?.deliberationId ?? ''),
      date: String(r.date),
      vote: String(r.vote_payload?.vote ?? ''),
      proposalLabel: r.vote_payload?.proposalLabel ?? r.delib_payload?.proposalLabel ?? null,
      description: r.delib_payload?.description ?? null,
      result: r.delib_payload?.result ?? null,
      officialUrl: r.delib_payload?.officialUrl ?? r.vote_payload?.officialUrl ?? null,
    }));

    const alignment: PartyAlignment | null = options.alignedWithParty
      ? {
          partido: options.alignedWithParty,
          universoComparavel: comparable.length,
          votosAlinhados: matched.length,
          percentualAlinhamento: comparable.length ? Math.round((matched.length / comparable.length) * 1000) / 10 : null,
        }
      : null;

    return { year: options.year, theme: options.theme ?? null, themeMatched, total: items.length, items: items.slice(0, 40), alignment };
  } catch {
    return null;
  }
}
