import type { Profile } from '@senadotracker/domain';

export function displayedParties(profile: { parties: Profile['parties'] }) {
  const rows = [...profile.parties].sort((a, b) => a.start.localeCompare(b.start));
  const result: Array<{ party: string; start: string; end: string | null; keys: string[] }> = [];
  for (const row of rows) {
    const prior = result.at(-1);
    const closeEnough = prior?.end && new Date(row.start.slice(0, 10)).getTime() - new Date(prior.end.slice(0, 10)).getTime() <= 3 * 86_400_000;
    if (prior?.party === row.party && (!prior.end || closeEnough)) {
      prior.end = row.end;
      prior.keys.push(row.key);
    } else result.push({ party: row.party, start: row.start, end: row.end, keys: [row.key] });
  }
  return result;
}
