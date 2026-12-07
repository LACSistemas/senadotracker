import type { ReactNode } from 'react';

/** Barra de progresso pra razões numerador/denominador. Nunca desenha uma barra zerada quando o
 * dado não existe — mostra só o rótulo com "—", seguindo a mesma regra de "nunca preencher com
 * zero" já praticada em year-by-year.tsx/person-themes.tsx/benchmark-ruler.tsx. */
export function ProgressBar({ label, numerator, denominator, detail }: { label: string; numerator: number | null; denominator: number | null; detail?: ReactNode }) {
  const available = numerator !== null && denominator !== null && denominator > 0;
  const ratio = available ? numerator! / denominator! : null;
  const percentText = ratio === null ? '—' : new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 1 }).format(ratio);
  return <div>
    <div className="flex flex-wrap items-baseline justify-between gap-2"><p className="text-sm font-bold text-muted-foreground">{label}</p><strong className="tabular-nums text-lg">{percentText}</strong></div>
    {ratio !== null && <span className="mt-2 block h-2 w-full overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-primary" style={{ width: `${Math.max(3, ratio * 100)}%` }} /></span>}
    {detail && <p className="mt-1 text-xs text-muted-foreground">{detail}</p>}
  </div>;
}
