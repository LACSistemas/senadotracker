export interface SparklinePoint { label: string; value: number | null }

/** Mini-gráfico de tendência sem eixo, decorativo por natureza (Bloomberg/FT/GitHub) — sempre ao
    lado do número real, nunca substituindo-o. Lacuna sem dado nunca interpola nem vira zero, mesmo
    padrão dos gráficos grandes (`CompactTrend`/`AreaTrend`). Último ponto válido ganha um marcador
    cheio, pra ancorar "onde estamos agora" no fim da linha. */
export function Sparkline({ points, color = 'var(--chart-1)', width = 64, height = 22 }: { points: SparklinePoint[]; color?: string; width?: number; height?: number }) {
  const valid = points.map((p, index) => ({ ...p, index })).filter(p => p.value !== null);
  if (valid.length < 2) return <span className="text-xs text-muted-foreground" aria-hidden="true">—</span>;
  const values = valid.map(p => p.value!), min = Math.min(...values), max = Math.max(...values);
  const pad = 2.5;
  const x = (index: number) => points.length === 1 ? width / 2 : pad + (width - pad * 2) * index / (points.length - 1);
  const y = (value: number) => max === min ? height / 2 : height - pad - (height - pad * 2) * (value - min) / (max - min);
  const segments: typeof valid[] = []; let segment: typeof valid = [];
  points.forEach((p, index) => { if (p.value === null) { if (segment.length) segments.push(segment); segment = []; } else segment.push({ ...p, index, value: p.value }); });
  if (segment.length) segments.push(segment);
  const last = valid.at(-1)!;
  const title = points.map(p => `${p.label}: ${p.value === null ? 'sem dado' : p.value}`).join(' · ');
  return <svg role="img" aria-label={title} width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="inline-block shrink-0 align-middle overflow-visible">
    <title>{title}</title>
    {segments.map((seg, i) => <polyline key={i} fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" points={seg.map(p => `${x(p.index)},${y(p.value!)}`).join(' ')} />)}
    <circle cx={x(last.index)} cy={y(last.value!)} r="2.4" fill={color} />
  </svg>;
}
