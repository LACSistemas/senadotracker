import { ArrowDown, ArrowUp, Minus } from 'lucide-react';
import type { MetricDirection } from '@senadotracker/domain';
import { evalTextClass, type EvalTone } from '@/lib/eval-color';
import { cn } from '@/lib/utils';

/** Variação percentual simples entre 2 pontos (Stripe/Mixpanel-style). `direction` é opcional e só
    colore verde/vermelho quando o chamador souber que sentido é "melhor" — sem ele, fica neutro
    (seta + cinza), mesma régua do "unknown" de `eval-color.ts`: polaridade ambígua nunca ganha cor. */
export function DeltaBadge({ current, previous, direction, periodLabel = 'período anterior', className }: { current: number; previous: number; direction?: MetricDirection | undefined; periodLabel?: string | undefined; className?: string | undefined }) {
  if (!previous || !Number.isFinite(current) || !Number.isFinite(previous)) return null;
  const diff = current - previous, pct = (diff / Math.abs(previous)) * 100;
  if (Math.abs(pct) < 0.1) return <span className={cn('inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground', className)}><Minus size={12} aria-hidden="true" />Estável vs. {periodLabel}</span>;
  const up = diff > 0;
  const tone: EvalTone = direction ? ((direction === 'higher-is-worse' ? !up : up) ? 'good' : 'alert') : 'unknown';
  const pctLabel = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(Math.abs(pct));
  return <span className={cn('inline-flex items-center gap-1 text-xs font-semibold', evalTextClass(tone), className)}>
    {up ? <ArrowUp size={12} aria-hidden="true" /> : <ArrowDown size={12} aria-hidden="true" />}
    {pctLabel}% vs. {periodLabel}
  </span>;
}
