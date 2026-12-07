import type { Profile, Source } from '@senadotracker/domain';
import { displayedParties } from '@/lib/party-timeline';

const year = (value: string) => value.slice(0, 4);

interface TrajectoryEvent { date: string; labels: string[] }

/** Mescla mandatos e filiações partidárias num histórico cronológico único pro resumo horizontal
 * do hero. Não fabrica nenhuma data: só reorganiza o que já está em `profile.mandates`/`parties`. */
function buildEvents(mandates: Profile['mandates'], parties: Profile['parties'], source: Source): TrajectoryEvent[] {
  const ordered = [...mandates].filter(m => m.start).sort((a, b) => a.start!.localeCompare(b.start!));
  const raw: Array<{ date: string; label: string }> = [];
  ordered.forEach((mandate, index) => {
    raw.push({ date: mandate.start!, label: index === 0 ? `Início do mandato (${source === 'camara' ? 'deputado federal' : 'senador'})` : `Início do ${index + 1}º mandato` });
    if (mandate.end) raw.push({ date: mandate.end, label: 'Fim do mandato' });
  });
  const stints = displayedParties({ parties });
  stints.slice(1).forEach(stint => raw.push({ date: stint.start, label: `Mudança de partido (${stint.party})` }));
  raw.sort((a, b) => a.date.localeCompare(b.date));
  const merged: TrajectoryEvent[] = [];
  for (const item of raw) {
    const prior = merged.at(-1);
    if (prior && prior.date === item.date) prior.labels.push(item.label);
    else merged.push({ date: item.date, labels: [item.label] });
  }
  return merged;
}

export function TrajectoryTimeline({ mandates, parties, source }: { mandates: Profile['mandates']; parties: Profile['parties']; source: Source }) {
  const events = buildEvents(mandates, parties, source);
  if (events.length < 2) return null;
  return <div className="mt-6 border-t border-white/15 pt-5">
    <p className="text-xs font-bold uppercase tracking-[.14em] text-white/60">Trajetória</p>
    <div tabIndex={0} role="region" aria-label="Trajetória do mandato, com rolagem horizontal" className="focus-ring mt-3 overflow-x-auto">
      <ol className="relative flex min-w-max gap-10 pb-1 pt-4 before:absolute before:left-4 before:right-4 before:top-[calc(1rem+7px)] before:h-px before:bg-white/25">
        {events.map((event, index) => <li key={`${event.date}:${index}`} className="relative w-40 pl-0">
          <span className="relative z-10 grid size-[15px] place-items-center rounded-full border-2 border-white/70 bg-primary" aria-hidden />
          <strong className="mt-2 block text-sm font-black text-white">{year(event.date)}</strong>
          {event.labels.map((label, labelIndex) => <span key={labelIndex} className="mt-0.5 block text-xs leading-snug text-white/70">{label}</span>)}
        </li>)}
      </ol>
    </div>
  </div>;
}
