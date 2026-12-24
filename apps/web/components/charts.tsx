import type { ReactNode } from 'react';
import Link from 'next/link';
import type { DataCoverage } from '@senadotracker/domain';
import { HelpNote } from '@/components/help-note';
import { Frame, formatted, short, type ChartDatum, type MultiLineDatum } from '@/components/chart-primitives';
export { Frame, formatted, short, type ChartDatum, type MultiLineDatum };

/** Cor que codifica avaliação, não série. O objeto — e não um callback solto — obriga a legenda:
    sem ela a cor vira ruído. `of` devolve valor CSS; StackedBarChart fica fora porque lá `color` é classe. */
export interface ChartTone {of:(datum:ChartDatum)=>string;legend:{label:string;color:string}[]}
export interface GroupedDatum {label:string;values:{label:string;value:number|null;color:string}[]}
const number=new Intl.NumberFormat('pt-BR',{maximumFractionDigits:2});

const fillOf=(item:ChartDatum,tone?:ChartTone)=>tone?tone.of(item):item.color;
export function BarChart({title,data,coverage,tone}:{title:string;data:ChartDatum[];coverage:DataCoverage;tone?:ChartTone}){
  const max=Math.max(...data.map(item=>item.value??0),1);
  return <Frame title={title} data={data} coverage={coverage} {...(tone?{legend:tone.legend}:{})}><div className="space-y-4" aria-label={`Gráfico de barras: ${title}`}>{data.map(item=>{const fill=fillOf(item,tone);return <div key={item.label} title={`${item.label}: ${formatted(item.value)}`}><div className="mb-1 flex items-end justify-between gap-3 text-sm"><span className="font-medium">{item.label}</span><strong className="tabular-nums">{formatted(item.value)}</strong></div><div className="h-5 overflow-hidden rounded-full border bg-muted"><div className="h-full rounded-full bg-chart-1" style={{width:`${100*(item.value??0)/max}%`,...(fill?{backgroundColor:fill}:{})}}/></div></div>})}</div></Frame>;
}

export function HistogramChart({title,data,coverage,tone}:{title:string;data:ChartDatum[];coverage:DataCoverage;tone?:ChartTone}){
  const max=Math.max(...data.map(item=>item.value??0),1);
  return <Frame title={title} data={data} coverage={coverage} {...(tone?{legend:tone.legend}:{})}><div className="flex h-64 items-end gap-2 border-b border-l px-3 pt-8" aria-label={`Histograma: ${title}`}>{data.map(item=>{const fill=fillOf(item,tone);return <div key={item.label} title={`${item.label}: ${formatted(item.value)}`} className="flex h-full min-w-0 flex-1 flex-col justify-end text-center"><strong className="mb-2 truncate text-xs tabular-nums">{item.value===null?'—':short(item.value)}</strong><div className="min-h-px rounded-t bg-chart-1" style={{height:`${100*(item.value??0)/max}%`,...(fill?{backgroundColor:fill}:{})}}/><span className="mt-2 truncate text-xs text-muted-foreground">{item.label}</span></div>})}</div></Frame>;
}

export interface StackedDatum {label:string;segments:{label:string;value:number;color?:string}[]}
// Atenção: aqui `color` é CLASSE Tailwind, não valor CSS como nos demais gráficos. Por isso este
// componente não aceita `tone` — unificar o contrato seria refactor sem ganho para os importadores.
const colors=['bg-chart-1','bg-chart-2','bg-chart-3','bg-chart-4'];
export function StackedBarChart({title,data,coverage}:{title:string;data:StackedDatum[];coverage:DataCoverage}){
  const flattened=data.map(item=>({label:item.label,value:item.segments.reduce((total,segment)=>total+segment.value,0)})),legend=[...new Map(data.flatMap(item=>item.segments).map(segment=>[segment.label,segment])).values()];
  return <Frame title={title} data={flattened} coverage={coverage}><div className="mb-5 flex flex-wrap gap-4 text-xs">{legend.map((segment,index)=><span key={segment.label} className="flex items-center gap-2"><i className={`size-3 rounded-sm ${segment.color??colors[index%colors.length]}`}/>{segment.label}</span>)}</div><div className="space-y-5">{data.map(row=>{const total=row.segments.reduce((value,segment)=>value+segment.value,0);return <div key={row.label}><div className="mb-2 flex justify-between gap-3 text-sm"><strong>{row.label}</strong><span className="tabular-nums">Total: {formatted(total)}</span></div><div className="flex h-7 overflow-hidden rounded-full border bg-muted">{row.segments.map((segment,index)=><div key={segment.label} title={`${row.label} · ${segment.label}: ${formatted(segment.value)}`} className={segment.color??colors[index%colors.length]} style={{width:`${total?100*segment.value/total:0}%`}}><span className="sr-only">{segment.label}: {formatted(segment.value)}</span></div>)}</div><div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">{row.segments.map(segment=><span key={segment.label}>{segment.label}: <strong className="text-foreground">{formatted(segment.value)}</strong></span>)}</div></div>})}</div></Frame>;
}

export function GroupedBarChart({title,data,coverage}:{title:string;data:GroupedDatum[];coverage:DataCoverage}){
  const flat=data.flatMap(group=>group.values.map(value=>({label:`${group.label} · ${value.label}`,value:value.value}))),max=Math.max(...flat.map(item=>item.value??0),1);
  return <Frame title={title} data={flat} coverage={coverage}><div className="space-y-6">{data.map(group=><div key={group.label}><strong className="text-sm">{group.label}</strong><div className="mt-2 grid gap-2">{group.values.map(value=><div key={value.label} className="grid grid-cols-[8rem_1fr_auto] items-center gap-3 text-sm" title={`${group.label} · ${value.label}: ${formatted(value.value)}`}><span className="truncate text-muted-foreground">{value.label}</span><div className="h-4 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full" style={{width:`${100*(value.value??0)/max}%`,background:value.color}}/></div><strong className="min-w-12 text-right tabular-nums">{formatted(value.value)}</strong></div>)}</div></div>)}</div></Frame>;
}

export function BulletChart({title,data,benchmark,coverage}:{title:string;data:{label:string;value:number|null;color:string}[];benchmark:number|null;coverage:DataCoverage}){
  const flat=data.map(item=>({label:item.label,value:item.value===null?null:item.value*100})),reference=benchmark===null?null:benchmark*100;
  return <Frame title={title} data={flat} coverage={coverage}><div className="space-y-5">{data.map(item=><div key={item.label}><div className="mb-1 flex justify-between text-sm"><strong>{item.label}</strong><span>{item.value===null?'Indisponível':`${number.format(item.value*100)}%`}</span></div><div className="relative h-6 rounded-full bg-muted"><div className="h-full rounded-full" style={{width:`${Math.min(100,(item.value??0)*100)}%`,background:item.color}}/>{reference!==null&&<i className="absolute inset-y-[-4px] w-0.5 bg-foreground" style={{left:`${Math.min(100,reference)}%`}} title={`Mediana: ${number.format(reference)}%`}/>}</div></div>)}{reference!==null&&<p className="text-xs text-muted-foreground">A linha vertical marca a mediana do universo: {number.format(reference)}%.</p>}</div></Frame>;
}

const rampVars=['var(--map-5)','var(--map-4)','var(--map-3)','var(--map-2)','var(--map-1)'];
export interface ConcentrationBucket {label:string;value:number}
export function ConcentrationCurve({title,buckets,coverage,note,methodologyNote}:{title:string;buckets:ConcentrationBucket[];coverage:DataCoverage;note?:string;methodologyNote?:string}){
  const total=buckets.reduce((sum,b)=>sum+b.value,0),flat=buckets.map(b=>({label:b.label,value:b.value}));
  return <Frame title={title} data={flat} coverage={coverage}>
    {(note||methodologyNote)&&<div className="mb-4 flex items-start justify-between gap-3">{note&&<p className="text-sm leading-6 text-muted-foreground">{note}</p>}{methodologyNote&&<HelpNote text={methodologyNote} label="Ver metodologia e ressalvas deste total"/>}</div>}
    <div className="flex h-8 overflow-hidden rounded-full border bg-muted" role="img" aria-label={`Composição do total por faixa: ${buckets.map(b=>`${b.label} ${total?(100*b.value/total).toFixed(1):0}%`).join(', ')}`}>{buckets.map((b,i)=><div key={b.label} title={`${b.label}: ${formatted(b.value)}`} style={{width:`${total?100*b.value/total:0}%`,background:rampVars[i%rampVars.length]}}/>)}</div>
    <div className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">{buckets.map((b,i)=><div key={b.label}><span className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground"><i className="size-2.5 shrink-0 rounded-sm" style={{background:rampVars[i%rampVars.length]}}/>{b.label}</span><strong className="mt-1 block tabular-nums">{total?`${(100*b.value/total).toFixed(1)}%`:'—'}</strong><small className="text-muted-foreground">{formatted(b.value)}</small></div>)}</div>
  </Frame>;
}

export interface ReachCell {ufs:number;parties:number;suppliers:number}
export function ReachMatrix({title,data,coverage}:{title:string;data:ReachCell[];coverage:DataCoverage}){
  const flat=data.map(item=>({label:`${item.ufs} UF · ${item.parties} partido(s)`,value:item.suppliers})),ufsAxis=[...new Set(data.map(item=>item.ufs))].sort((a,b)=>a-b),partiesAxis=[...new Set(data.map(item=>item.parties))].sort((a,b)=>a-b),max=Math.max(...data.map(item=>item.suppliers),1);
  const find=(ufs:number,parties:number)=>data.find(item=>item.ufs===ufs&&item.parties===parties)?.suppliers??0;
  const cellColor=(value:number)=>value===0?'var(--map-empty)':value/max>.75?'var(--map-5)':value/max>.5?'var(--map-4)':value/max>.25?'var(--map-3)':'var(--map-2)';
  return <Frame title={title} data={flat} coverage={coverage}>
    <div tabIndex={0} role="region" aria-label={`${title}, com rolagem horizontal`} className="overflow-x-auto focus-ring"><table role="img" aria-label={`Mapa de calor de ${title}: linhas por UFs pagadoras, colunas por partidos pagadores`} className="border-separate border-spacing-1"><thead><tr><th className="p-1"/>{partiesAxis.map(parties=><th key={parties} className="p-1 text-center text-[11px] font-semibold text-muted-foreground">{parties}p</th>)}</tr></thead><tbody>{ufsAxis.map(ufs=><tr key={ufs}><th className="pr-2 text-right text-[11px] font-semibold text-muted-foreground">{ufs}UF</th>{partiesAxis.map(parties=>{const value=find(ufs,parties);return <td key={parties}><div className="grid size-9 place-items-center rounded-md text-[11px] font-bold" style={{background:cellColor(value),color:value/max>.5?'#fff':'var(--foreground)'}} title={`${ufs} UFs · ${parties} partido(s): ${value} fornecedor(es)`}>{value||''}</div></td>})}</tr>)}</tbody></table></div>
    <p className="mt-3 text-xs text-muted-foreground">Linhas: UFs pagadoras distintas. Colunas: partidos pagadores distintos. Célula: fornecedores observados nessa combinação.</p>
  </Frame>;
}

const DONUT_PALETTE=['#1d4ed8','#0ea5e9','#14b8a6','#22c55e','#eab308','#f97316','#ec4899','#8b5cf6'];
export interface DonutDatum {label:string;value:number;color?:string}
/** Rosca via `strokeDasharray`/`strokeDashoffset` (mesma técnica já usada em `EstablishmentDonut`, território de
    saúde) — generalizada aqui pra qualquer composição categórica de 1 dimensão. `centerValue`/`centerLabel`
    sobrescrevem o número central (padrão: total somado); sem eles, mostra a soma, como os demais gráficos daqui. */
export function DonutChart({title,data,coverage,centerValue,centerLabel}:{title:string;data:DonutDatum[];coverage:DataCoverage;centerValue?:string|undefined;centerLabel?:string|undefined}){
  const flat=data.map(d=>({label:d.label,value:d.value})),total=data.reduce((sum,d)=>sum+d.value,0);
  const colored=data.map((d,i)=>({...d,color:d.color??DONUT_PALETTE[i%DONUT_PALETTE.length]!}));
  const R=62,C=2*Math.PI*R;let acc=0;
  const pct=(n:number)=>total?`${number.format(100*n/total)}%`:'—';
  return <Frame title={title} data={flat} coverage={coverage}>
    {/* Sempre empilhado (nunca lado a lado por breakpoint): este gráfico entra em grades de largura
        variável (ex. 3 colunas), e `sm:` reage à viewport, não à coluna — lado a lado espremeria a lista
        numa coluna estreita mesmo em telas grandes. Mesma escolha de `EstablishmentDonut` (território de saúde). */}
    <div className="flex flex-col items-center gap-5">
      <div className="relative mx-auto h-44 w-44 shrink-0">
        <svg viewBox="0 0 160 160" className="h-full w-full -rotate-90" role="img" aria-label={`${title}: ${colored.map(d=>`${d.label} ${pct(d.value)}`).join(', ')}`}>
          {colored.map(item=>{const len=total?item.value/total*C:0,el=<circle key={item.label} cx="80" cy="80" r={R} fill="none" stroke={item.color} strokeWidth="24" strokeDasharray={`${Math.max(len-1,0)} ${C-Math.max(len-1,0)}`} strokeDashoffset={-acc}><title>{`${item.label}: ${formatted(item.value)} (${pct(item.value)})`}</title></circle>;acc+=len;return el;})}
        </svg>
        <div className="absolute inset-0 grid place-items-center text-center"><div><p className="display-title text-2xl leading-none">{centerValue??formatted(total)}</p>{centerLabel&&<p className="mt-1 text-[0.65rem] text-muted-foreground">{centerLabel}</p>}</div></div>
      </div>
      <ul className="w-full min-w-0 divide-y text-sm">{colored.map(item=><li key={item.label} className="flex items-center gap-2 py-1.5"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{background:item.color}} aria-hidden/><span className="min-w-0 flex-1 truncate" title={item.label}>{item.label}</span><span className="text-xs text-muted-foreground">{pct(item.value)}</span><strong className="w-14 shrink-0 text-right">{formatted(item.value)}</strong></li>)}</ul>
    </div>
  </Frame>;
}

export interface RankedBarItem {key:string;label:string;value:number;href?:string;meta?:string;chip?:ReactNode;rank?:number}
/** `limit` corta a lista visível de cara (o resto some num `<details>` nativo, sem JS) — a mesma técnica
    já usada acima por `Frame` para "Ver dados do gráfico". Sem `limit`, mostra tudo, como sempre foi. */
export function RankedBars({title,items,coverage,formatValue,limit}:{title:string;items:RankedBarItem[];coverage:DataCoverage;formatValue?:(value:number)=>string;limit?:number}){
  const max=Math.max(...items.map(item=>item.value),1),flat=items.map(item=>({label:item.label,value:item.value})),format=formatValue??formatted;
  const visible=limit!=null?items.slice(0,limit):items,rest=limit!=null?items.slice(limit):[];
  // `rank` é opcional e só sobrescreve a posição exibida quando `items` é um recorte (ex. "8 maiores" de
  // uma lista maior) — sem ele, a posição continua sendo o índice no array, como sempre foi.
  const row=(item:RankedBarItem,index:number)=><div key={item.key} className="grid grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-3"><span className="text-xs font-bold text-muted-foreground">{item.rank??index+1}</span><div className="min-w-0"><div className="flex min-w-0 items-center gap-2"><span className="min-w-0 truncate font-semibold" title={item.label}>{item.href?<Link className="text-primary underline-offset-2 hover:underline" href={item.href}>{item.label}</Link>:item.label}</span>{item.chip}</div>{item.meta&&<small className="block truncate text-muted-foreground">{item.meta}</small>}<div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-chart-1" style={{width:`${100*item.value/max}%`}}/></div></div><strong className="whitespace-nowrap text-right text-sm tabular-nums">{format(item.value)}</strong></div>;
  return <Frame title={title} data={flat} coverage={coverage}>
    <div className="space-y-3">{visible.map((item,index)=>row(item,index))}</div>
    {rest.length>0&&<details className="mt-3 text-sm"><summary className="focus-ring w-fit cursor-pointer font-bold text-primary">Ver todos ({items.length})</summary><div className="mt-3 space-y-3">{rest.map((item,index)=>row(item,index+visible.length))}</div></details>}
  </Frame>;
}

/** Gráficos de linha/área/dispersão (LineChart, AreaTrend, CompactTrend, MultiLineChart,
 * ScatterChart) precisam de estado de cliente pro hover/toque interativo — ficam em
 * charts-interactive.tsx ('use client') e são reexportados aqui pra nenhum import existente
 * (`from '@/components/charts'`) precisar mudar. */
export { LineChart, AreaTrend, CompactTrend, MultiLineChart, ScatterChart, type ScatterDatum } from '@/components/charts-interactive';
