import { getStateLegislatureOverview, readStateProposalsAggregate } from '@senadotracker/db';
import type { PartyComposition } from './hemicycle';
import { webPostgresPool } from './postgres-pool';

export interface StateCongressSnapshot {
  composition: PartyComposition;
  statusBreakdown: Array<{ label: string; count: number }>;
  proposalsByMonth: Array<{ month: string; n: number }>;
  year: number | null;
}

/** Insumos de "O Congresso em ação" (toggle Assembleias Legislativas) de /legislativo: reaproveita o agregado
    já usado em `/legislativo/estaduais` (composição) e os `house_story.proposals` já publicados por Casa
    (status e série mensal) — nenhuma consulta às tabelas de origem. */
export async function getStateCongressSnapshot(): Promise<StateCongressSnapshot> {
  const pool = webPostgresPool();
  const [overview, proposals] = await Promise.all([getStateLegislatureOverview(pool), readStateProposalsAggregate(pool)]);
  // Mesma conversão já usada em `state-legislature-landing.tsx` (seção "Todas as Casas juntas").
  const aggregate = overview.parties.map(party => ({ party: party.canonicalPartyCode, seats: party.count }));
  const noParty = overview.unresolvedPartyCount > 0 ? [{ party: 'Sem partido', seats: overview.unresolvedPartyCount }] : [];
  const composition: PartyComposition = { total: aggregate.reduce((sum, item) => sum + item.seats, 0) + overview.unresolvedPartyCount, parties: [...aggregate, ...noParty] };
  return { composition, statusBreakdown: proposals.statusBreakdown, proposalsByMonth: proposals.proposalsByMonth, year: proposals.year };
}
