'use client';
import { useState } from 'react';
import type { DataCoverage } from '@senadotracker/domain';
import type { MetricDirection } from '@senadotracker/domain';
import { Frame, formatted, short, type ChartDatum, type MultiLineDatum } from '@/components/chart-primitives';
import { CoverageBadge } from '@/components/metrics';
import { ChartDownloadMenu } from '@/components/chart-download-menu';
import { DeltaBadge } from '@/components/delta-badge';

/** Gráficos de linha/área com hover/toque interativo (crosshair + tooltip) — precisam de estado de
 * cliente, por isso ficam separados de charts.tsx (que o resto do site importa como Server Component;
 * alguns chamadores passam funções como prop — ex. `formatValue` de RankedBars — e isso quebra se o
 * módulo inteiro virar Client Component). `charts.tsx` reexporta os 4 componentes daqui, então nenhum
 * import existente precisa mudar de caminho. */

/** Tooltip flutuante de hover/toque pros gráficos de linha/área — acompanha a posição horizontal do
 * ponto (em % do viewBox, por isso funciona com o SVG responsivo); fixo no topo do canvas em vez de
 * seguir o eixo Y, pra nunca cobrir a própria linha. `nearestIndexInViewBox` traduz uma coordenada de
 * mouse/toque em índice de dado, reaproveitado por todo gráfico de linha/área abaixo. */
const nearestIndexInViewBox=(clientX:number,rect:DOMRect,viewBoxW:number,x0:number,xw:number,n:number)=>{
  const relX=(clientX-rect.left)/rect.width*viewBoxW;
  return Math.max(0,Math.min(n-1,Math.round((relX-x0)/xw*(n-1||1))));
};
function HoverTooltip({leftPct,title,rows}:{leftPct:number;title:string;rows:{label:string;value:string;color?:string|undefined}[]}){
  const clamped=Math.min(94,Math.max(6,leftPct));
  return <div className="prop-fade-in pointer-events-none absolute top-0 z-10 w-max max-w-[14rem] -translate-x-1/2 rounded-xl border bg-card px-3 py-2 text-xs shadow-xl" style={{left:`${clamped}%`}}>
    <p className="font-bold">{title}</p>
    {rows.map(r=><p key={r.label} className="mt-0.5 flex items-center gap-1.5 whitespace-nowrap tabular-nums text-muted-foreground">{r.color&&<i className="size-2 shrink-0 rounded-full" style={{background:r.color}}/>}{r.label}: <strong className="text-foreground">{r.value}</strong></p>)}
  </div>;
}

export function LineChart({title,data,coverage,min:fixedMin,max:fixedMax,suffix='',color}:{title:string;data:ChartDatum[];coverage:DataCoverage;min?:number;max?:number;suffix?:string;color?:string}){
  const stroke=color??'var(--chart-1, #115b45)';
  const [hover,setHover]=useState<number|null>(null);
  const valid=data.map((item,index)=>({...item,index})).filter(item=>item.value!==null),rawMax=Math.max(...valid.map(item=>item.value!),0),rawMin=Math.min(...valid.map(item=>item.value!),0),padding=(rawMax-rawMin)*.12||Math.max(Math.abs(rawMax)*.12,1),max=fixedMax??rawMax+padding,min=fixedMin??Math.min(0,rawMin-padding),x=(index:number)=>data.length===1?360:70+580*index/(data.length-1),y=(value:number)=>215-165*(Math.max(min,Math.min(max,value))-min)/(max-min||1),segments:typeof valid[]=[];let segment:typeof valid=[];
  data.forEach((item,index)=>{if(item.value===null){if(segment.length)segments.push(segment);segment=[]}else segment.push({...item,index})});if(segment.length)segments.push(segment);
  const ticks=[max,(max+min)/2,min];
  const active=hover!==null&&data[hover]?.value!==null?hover:null;
  const track=(clientX:number,rect:DOMRect)=>setHover(nearestIndexInViewBox(clientX,rect,720,70,580,data.length));
  return <Frame title={title} data={data} coverage={coverage}><div tabIndex={0} role="region" aria-label={`${title}, com rolagem horizontal`} className="relative overflow-x-auto focus-ring"><svg role="img" aria-label={`Gráfico de linha: ${title}`} viewBox="0 0 720 275" className="h-auto min-w-[620px] w-full" onMouseMove={e=>track(e.clientX,e.currentTarget.getBoundingClientRect())} onMouseLeave={()=>setHover(null)} onTouchMove={e=>{const t=e.touches[0];if(t)track(t.clientX,e.currentTarget.getBoundingClientRect())}} onTouchEnd={()=>setHover(null)}><g stroke="var(--border)" strokeWidth="1">{ticks.map((tick,index)=><line key={index} x1="68" x2="660" y1={y(tick)} y2={y(tick)}/>)}</g><g fill="var(--muted-foreground)" fontSize="11">{ticks.map((tick,index)=><text key={index} x="60" y={y(tick)+4} textAnchor="end">{short(tick)}{suffix}</text>)}</g>{active!==null&&<line x1={x(active)} x2={x(active)} y1="8" y2="228" stroke="var(--foreground)" strokeOpacity=".22" strokeDasharray="3 3"/>}{segments.map((items,index)=><polyline key={index} fill="none" stroke={stroke} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" points={items.map(item=>`${x(item.index)},${y(item.value!)}`).join(' ')}/>)}{valid.map(item=><g key={`${item.label}:${item.index}`} className="group"><circle cx={x(item.index)} cy={y(item.value!)} r={active===item.index?9:7} fill="var(--card)" stroke={stroke} strokeWidth={active===item.index?5:4}><title>{`${item.label}: ${formatted(item.value)}${suffix}`}</title></circle><text x={x(item.index)} y={Math.max(14,y(item.value!)-13)} textAnchor="middle" fill="var(--foreground)" fontSize="11" fontWeight="700">{short(item.value!)}{suffix}</text></g>)}<g fill="var(--muted-foreground)" fontSize="11">{data.map((item,index)=><text key={`${item.label}:${index}`} x={x(index)} y="250" textAnchor="middle">{item.label}{item.value===null?' · sem dado':''}<title>{`${item.label}: ${formatted(item.value)}${suffix}`}</title></text>)}</g></svg>{active!==null&&data[active]&&<HoverTooltip leftPct={x(active)/720*100} title={data[active].label} rows={[{label:'Valor',value:`${formatted(data[active].value)}${suffix}`}]}/>}</div><p className="mt-2 text-xs text-muted-foreground">Passe o mouse sobre um ponto para ver o valor exato. Os valores também aparecem acima de cada ponto e na tabela abaixo.</p></Frame>;
}

export function MultiLineChart({title,data,coverage}:{title:string;data:MultiLineDatum[];coverage:DataCoverage}){
  const [hover,setHover]=useState<number|null>(null);
  const series=[...new Set(data.flatMap(item=>item.values.map(value=>value.label)))],flat=data.map(item=>({label:item.label,value:item.values.find(value=>value.label===series[0])?.value??null})),values=data.flatMap(item=>item.values.flatMap(value=>value.value===null?[]:[value.value])),max=Math.max(...values,1),x=(index:number)=>data.length===1?360:70+580*index/(data.length-1),y=(value:number)=>215-170*value/max;
  const track=(clientX:number,rect:DOMRect)=>setHover(nearestIndexInViewBox(clientX,rect,720,70,580,data.length));
  return <Frame title={title} data={flat} coverage={coverage}><div className="mb-4 flex flex-wrap gap-4 text-xs">{series.map(label=>{const color=data.flatMap(item=>item.values).find(value=>value.label===label)?.color??'#64748b';return <span className="flex items-center gap-2" key={label}><i className="size-3 rounded-full" style={{background:color}}/>{label}</span>})}</div><div tabIndex={0} role="region" aria-label={`${title}, com rolagem horizontal`} className="relative overflow-x-auto focus-ring"><svg role="img" aria-label={`Gráfico comparativo de linhas: ${title}`} viewBox="0 0 720 270" className="h-auto min-w-[620px] w-full" onMouseMove={e=>track(e.clientX,e.currentTarget.getBoundingClientRect())} onMouseLeave={()=>setHover(null)} onTouchMove={e=>{const t=e.touches[0];if(t)track(t.clientX,e.currentTarget.getBoundingClientRect())}} onTouchEnd={()=>setHover(null)}><g stroke="var(--border)">{[0,.5,1].map(point=><line key={point} x1="68" x2="660" y1={215-170*point} y2={215-170*point}/>)}</g><g fill="var(--muted-foreground)" fontSize="11">{[max,max/2,0].map((tick,index)=><text key={tick} x="60" y={[49,134,219][index]} textAnchor="end">{short(tick)}</text>)}</g>{hover!==null&&<line x1={x(hover)} x2={x(hover)} y1="8" y2="222" stroke="var(--foreground)" strokeOpacity=".22" strokeDasharray="3 3"/>}{series.map(label=>{const points=data.map((item,index)=>({index,value:item.values.find(value=>value.label===label)?.value??null,color:item.values.find(value=>value.label===label)?.color})),segments:typeof points[]=[];let segment:typeof points=[];for(const point of points){if(point.value===null){if(segment.length)segments.push(segment);segment=[]}else segment.push(point)}if(segment.length)segments.push(segment);return <g key={label}>{segments.map((part,index)=><polyline key={index} fill="none" stroke={part[0]?.color??'#64748b'} strokeWidth="3" points={part.map(point=>`${x(point.index)},${y(point.value!)}`).join(' ')}/>)}{points.filter(point=>point.value!==null).map(point=><circle key={point.index} cx={x(point.index)} cy={y(point.value!)} r={hover===point.index?7:5} fill="var(--card)" stroke={point.color} strokeWidth={hover===point.index?4:3}><title>{`${data[point.index]!.label} · ${label}: ${formatted(point.value)}`}</title></circle>)}</g>})}<g fill="var(--muted-foreground)" fontSize="11">{data.map((item,index)=><text key={item.label} x={x(index)} y="245" textAnchor="middle">{item.label}</text>)}</g></svg>{hover!==null&&data[hover]&&<HoverTooltip leftPct={x(hover)/720*100} title={data[hover].label} rows={series.map(label=>({label,value:formatted(data[hover]!.values.find(value=>value.label===label)?.value??null),color:data[hover]!.values.find(value=>value.label===label)?.color}))}/>}</div><details className="mt-4 text-sm"><summary className="focus-ring w-fit cursor-pointer font-bold text-primary">Ver comparação mensal</summary><div className="mt-3 overflow-x-auto"><table className="w-full text-left"><thead><tr><th className="p-2">Mês</th>{series.map(label=><th className="p-2 text-right" key={label}>{label}</th>)}</tr></thead><tbody>{data.map(item=><tr className="border-t" key={item.label}><th className="p-2">{item.label}</th>{series.map(label=><td className="p-2 text-right" key={label}>{formatted(item.values.find(value=>value.label===label)?.value??null)}</td>)}</tr>)}</tbody></table></div></details></Frame>
}

export function AreaTrend({title,data,coverage,badge,color}:{title:string;data:ChartDatum[];coverage:DataCoverage;badge?:string|undefined;color?:string}){
  const stroke=color??'var(--chart-1)',gradId=`area-trend-fill-${stroke.replace(/[^a-zA-Z0-9]/g,'')}`;
  const [hover,setHover]=useState<number|null>(null);
  const valid=data.map((item,index)=>({...item,index})).filter(item=>item.value!==null),rawMax=Math.max(...valid.map(item=>item.value!),0),max=rawMax*1.12||1,x=(index:number)=>data.length===1?360:70+580*index/(data.length-1),y=(value:number)=>215-165*value/max,segments:typeof valid[]=[];let segment:typeof valid=[];
  data.forEach((item,index)=>{if(item.value===null){if(segment.length)segments.push(segment);segment=[]}else segment.push({...item,index})});if(segment.length)segments.push(segment);
  const ticks=[max,max/2,0],labelStep=Math.max(1,Math.ceil(data.length/10)),showLabel=(index:number)=>index%labelStep===0||index===data.length-1;
  const active=hover!==null&&data[hover]?.value!==null?hover:null;
  const track=(clientX:number,rect:DOMRect)=>setHover(nearestIndexInViewBox(clientX,rect,720,70,580,data.length));
  return <Frame title={title} data={data} coverage={coverage}>
    {badge&&<span className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-secondary px-3 py-1 text-xs font-bold text-secondary-foreground">{badge}</span>}
    <div tabIndex={0} role="region" aria-label={`${title}, com rolagem horizontal`} className="relative overflow-x-auto focus-ring"><svg role="img" aria-label={`Gráfico de área: ${title}`} viewBox="0 0 720 275" className="h-auto min-w-[620px] w-full" onMouseMove={e=>track(e.clientX,e.currentTarget.getBoundingClientRect())} onMouseLeave={()=>setHover(null)} onTouchMove={e=>{const t=e.touches[0];if(t)track(t.clientX,e.currentTarget.getBoundingClientRect())}} onTouchEnd={()=>setHover(null)}>
      <defs><linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={stroke} stopOpacity=".32"/><stop offset="100%" stopColor={stroke} stopOpacity="0"/></linearGradient></defs>
      <g stroke="var(--border)" strokeWidth="1">{ticks.map((tick,index)=><line key={index} x1="68" x2="660" y1={y(tick)} y2={y(tick)}/>)}</g>
      <g fill="var(--muted-foreground)" fontSize="11">{ticks.map((tick,index)=><text key={index} x="60" y={y(tick)+4} textAnchor="end">{short(tick)}</text>)}</g>
      {active!==null&&<line x1={x(active)} x2={x(active)} y1="8" y2="228" stroke="var(--foreground)" strokeOpacity=".22" strokeDasharray="3 3"/>}
      {segments.map((items,index)=>{const line=items.map(item=>`${x(item.index)},${y(item.value!)}`).join(' L '),areaPath=`M ${x(items[0]!.index)},${y(0)} L ${line} L ${x(items[items.length-1]!.index)},${y(0)} Z`;return <g key={index}><path d={areaPath} fill={`url(#${gradId})`}/><polyline fill="none" stroke={stroke} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" points={items.map(item=>`${x(item.index)},${y(item.value!)}`).join(' ')}/></g>})}
      {valid.map(item=><circle key={`${item.label}:${item.index}`} cx={x(item.index)} cy={y(item.value!)} r={active===item.index?7:5} fill="var(--card)" stroke={stroke} strokeWidth={active===item.index?4:3}><title>{`${item.label}: ${formatted(item.value)}`}</title></circle>)}
      <g fill="var(--muted-foreground)" fontSize="11">{data.map((item,index)=>showLabel(index)&&<text key={`${item.label}:${index}`} x={x(index)} y="250" textAnchor="middle">{item.label}{item.value===null?' · sem dado':''}<title>{`${item.label}: ${formatted(item.value)}`}</title></text>)}</g>
    </svg>{active!==null&&data[active]&&<HoverTooltip leftPct={x(active)/720*100} title={data[active].label} rows={[{label:'Valor',value:formatted(data[active].value)}]}/>}</div>
    <p className="mt-2 text-xs text-muted-foreground">Passe o mouse sobre um ponto para ver o valor exato. Meses sem observação aparecem como lacuna, nunca como zero.</p>
  </Frame>;
}

/** Variante compacta de LineChart/AreaTrend (P14.43) — mesmo contrato visual (Frame, tooltip por
 * ponto, tabela "Ver dados"), canvas menor (340×150, min-w-220px em vez de 620px) para caber 3 por
 * linha em vez de 2. Sem rótulo flutuante acima de cada ponto (fica só no tooltip/tabela) e rótulos
 * do eixo x reduzidos a ~5 — é isso que dá espaço pro canvas menor sem texto ilegível. Usada só na
 * seção "As cinco áreas" de /executivo; LineChart/AreaTrend (tamanho cheio) continuam intocados
 * para não afetar nenhuma outra página que os usa. */
export function CompactTrend({title,data,coverage,color,suffix='',area=false,min:fixedMin,max:fixedMax,badge,trendDirection}:{title:string;data:ChartDatum[];coverage:DataCoverage;color?:string;suffix?:string;area?:boolean;min?:number;max?:number;badge?:string;trendDirection?:MetricDirection}){
  const stroke=color??'var(--chart-1)',gradId=`compact-fill-${stroke.replace(/[^a-zA-Z0-9]/g,'')}`;
  const [hover,setHover]=useState<number|null>(null);
  const valid=data.map((item,index)=>({...item,index})).filter(item=>item.value!==null);
  const rawMax=Math.max(...valid.map(item=>item.value!),0),rawMin=area?0:Math.min(...valid.map(item=>item.value!),0);
  const padding=(rawMax-rawMin)*.12||Math.max(Math.abs(rawMax)*.12,1);
  const max=fixedMax??rawMax+padding,min=fixedMin??(area?0:Math.min(0,rawMin-padding));
  const x=(index:number)=>data.length===1?170:34+272*index/(data.length-1),y=(value:number)=>118-100*(Math.max(min,Math.min(max,value))-min)/(max-min||1);
  const segments:typeof valid[]=[];let segment:typeof valid=[];
  data.forEach((item,index)=>{if(item.value===null){if(segment.length)segments.push(segment);segment=[]}else segment.push({...item,index})});if(segment.length)segments.push(segment);
  const ticks=[max,min],maxLabels=5,n=data.length;
  const shownIndices=new Set(n<=maxLabels?data.map((_,i)=>i):Array.from({length:maxLabels},(_,i)=>Math.round(i*(n-1)/(maxLabels-1))));
  const showLabel=(index:number)=>shownIndices.has(index);
  const active=hover!==null&&data[hover]?.value!==null?hover:null;
  const track=(clientX:number,rect:DOMRect)=>setHover(nearestIndexInViewBox(clientX,rect,340,34,272,data.length));
  return <Frame title={title} data={data} coverage={coverage}>
    {badge&&<span className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-secondary px-3 py-1 text-xs font-bold text-secondary-foreground">{badge}</span>}
    {valid.length>=2&&<div className="mb-3"><DeltaBadge current={valid.at(-1)!.value!} previous={valid.at(-2)!.value!} direction={trendDirection}/></div>}
    <div tabIndex={0} role="region" aria-label={`${title}, com rolagem horizontal`} className="relative overflow-x-auto focus-ring"><svg role="img" aria-label={`Gráfico de ${area?'área':'linha'}: ${title}`} viewBox="0 0 340 150" className="h-auto min-w-[220px] w-full" onMouseMove={e=>track(e.clientX,e.currentTarget.getBoundingClientRect())} onMouseLeave={()=>setHover(null)} onTouchMove={e=>{const t=e.touches[0];if(t)track(t.clientX,e.currentTarget.getBoundingClientRect())}} onTouchEnd={()=>setHover(null)}>
      {area&&<defs><linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={stroke} stopOpacity=".32"/><stop offset="100%" stopColor={stroke} stopOpacity="0"/></linearGradient></defs>}
      <g stroke="var(--border)" strokeWidth="1">{ticks.map((tick,index)=><line key={index} x1="34" x2="306" y1={y(tick)} y2={y(tick)}/>)}</g>
      <g fill="var(--muted-foreground)" fontSize="9">{ticks.map((tick,index)=><text key={index} x="30" y={y(tick)+3} textAnchor="end">{short(tick)}{suffix}</text>)}</g>
      {active!==null&&<line x1={x(active)} x2={x(active)} y1="4" y2="122" stroke="var(--foreground)" strokeOpacity=".22" strokeDasharray="2 2"/>}
      {segments.map((items,index)=>{
        if(!area)return <polyline key={index} fill="none" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" points={items.map(item=>`${x(item.index)},${y(item.value!)}`).join(' ')}/>;
        const line=items.map(item=>`${x(item.index)},${y(item.value!)}`).join(' L '),areaPath=`M ${x(items[0]!.index)},${y(min)} L ${line} L ${x(items[items.length-1]!.index)},${y(min)} Z`;
        return <g key={index}><path d={areaPath} fill={`url(#${gradId})`}/><polyline fill="none" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" points={items.map(item=>`${x(item.index)},${y(item.value!)}`).join(' ')}/></g>;
      })}
      {valid.map(item=><circle key={`${item.label}:${item.index}`} cx={x(item.index)} cy={y(item.value!)} r={active===item.index?5:3.2} fill="var(--card)" stroke={stroke} strokeWidth={active===item.index?3:2.2}><title>{`${item.label}: ${formatted(item.value)}${suffix}`}</title></circle>)}
      <g fill="var(--muted-foreground)" fontSize="9">{data.map((item,index)=>showLabel(index)&&<text key={`${item.label}:${index}`} x={x(index)} y="136" textAnchor="middle">{item.label}<title>{`${item.label}: ${formatted(item.value)}${suffix}`}</title></text>)}</g>
    </svg>{active!==null&&data[active]&&<HoverTooltip leftPct={x(active)/340*100} title={data[active].label} rows={[{label:'Valor',value:`${formatted(data[active].value)}${suffix}`}]}/>}</div>
    <p className="mt-2 text-xs text-muted-foreground">Toque ou passe o mouse sobre um ponto para ver o valor exato.</p>
  </Frame>;
}

export interface ScatterDatum { label: string; x: number | null; y: number | null; href?: string }

/** Posicionamento 2D "em relação aos pares" (estilo GovTrack) — mas só com métricas neutras já
 * computadas pela própria página (ex. presença × produção legislativa), nunca um índice de
 * ideologia ou prognóstico inventado. `highlight` acentua um único ponto (ex. o parlamentar da
 * página atual) sem precisar de legenda — é uma série só, cor não codifica categoria nenhuma. */
export function ScatterChart({ title, coverage, data, xLabel, yLabel, highlight, xDomain, yDomain }: { title: string; coverage: DataCoverage; data: ScatterDatum[]; xLabel: string; yLabel: string; highlight?: string; xDomain?: [number, number]; yDomain?: [number, number] }) {
  const [hover, setHover] = useState<string | null>(null);
  const valid = data.filter((d): d is { label: string; x: number; y: number; href?: string } => d.x !== null && d.y !== null);
  if (!valid.length) return <div className="grid min-h-64 min-w-0 place-items-center rounded-2xl border bg-card p-6 text-center"><div><p className="font-bold">{title}</p><p className="mt-2 text-sm text-muted-foreground">{coverage.note}</p><div className="mt-3"><CoverageBadge coverage={coverage} /></div></div></div>;
  // Nunca acolchoa abaixo de 0 quando o próprio dado já é só >=0 (contagens, percentuais) — um eixo
  // batendo negativo numa métrica que nunca é negativa parece erro de leitura, não acolchoamento.
  const pad = (min: number, max: number): [number, number] => {
    if (min === max) return [min - 1, max + 1];
    const p = (max - min) * .08;
    return [min >= 0 ? Math.max(0, min - p) : min - p, max + p];
  };
  const [xMin, xMax] = xDomain ?? pad(Math.min(...valid.map(d => d.x)), Math.max(...valid.map(d => d.x)));
  const [yMin, yMax] = yDomain ?? pad(Math.min(...valid.map(d => d.y)), Math.max(...valid.map(d => d.y)));
  const px = (v: number) => 60 + 630 * (v - xMin) / (xMax - xMin);
  const py = (v: number) => 246 - 204 * (v - yMin) / (yMax - yMin);
  const activePoint = valid.find(d => d.label === hover);
  const highlighted = highlight ? valid.find(d => d.label === highlight) : undefined;
  return <figure className="min-w-0 rounded-2xl border bg-card p-5">
    <figcaption className="flex flex-wrap items-center justify-between gap-2 font-bold">{title}<span className="flex items-center gap-1"><CoverageBadge coverage={coverage} /><ChartDownloadMenu title={title} coverage={coverage} rows={[['Nome', xLabel, yLabel], ...data.map(d => [d.label, d.x, d.y])]} /></span></figcaption>
    <div className="relative mt-5 overflow-x-auto">
      <svg role="img" aria-label={`Gráfico de dispersão: ${title}. Eixo horizontal: ${xLabel}. Eixo vertical: ${yLabel}.`} viewBox="0 0 720 310" className="h-auto min-w-[520px] w-full">
        <g stroke="var(--border)">{[0, .5, 1].map(p => <line key={p} x1="60" x2="690" y1={246 - 204 * p} y2={246 - 204 * p} />)}</g>
        <g fill="var(--muted-foreground)" fontSize="11">
          {/* Legenda do eixo Y como texto horizontal acima do gráfico (estilo Our World in Data), não
              girado — um rótulo girado na mesma margem dos números do eixo colide com eles quando o
              maior tick é largo (ex. "2.198,88"). */}
          <text x="4" y="14" fontWeight="bold">{yLabel}</text>
          {[yMax, (yMin + yMax) / 2, yMin].map((tick, i) => <text key={`y${i}`} x="52" y={py(tick) + 4} textAnchor="end">{short(tick)}</text>)}
          {[xMin, (xMin + xMax) / 2, xMax].map((tick, i) => <text key={`x${i}`} x={px(tick)} y="266" textAnchor="middle">{short(tick)}</text>)}
          <text x="360" y="300" textAnchor="middle">{xLabel}</text>
        </g>
        {valid.map(point => {
          const isHighlight = point.label === highlight, isHover = point.label === hover;
          const circle = <circle cx={px(point.x)} cy={py(point.y)} r={isHighlight ? 8 : isHover ? 6 : 4.5} fill={isHighlight ? 'var(--primary)' : 'var(--muted-foreground)'} fillOpacity={isHighlight ? 1 : .55} stroke="var(--card)" strokeWidth={isHighlight ? 2 : 1.5}><title>{`${point.label} — ${xLabel}: ${formatted(point.x)}, ${yLabel}: ${formatted(point.y)}`}</title></circle>;
          const label = `${point.label}: ${xLabel} ${formatted(point.x)}, ${yLabel} ${formatted(point.y)}`;
          return point.href
            ? <a key={point.label} href={point.href} aria-label={label} className="focus-ring" onMouseEnter={() => setHover(point.label)} onMouseLeave={() => setHover(null)}>{circle}</a>
            : <g key={point.label} aria-label={label} onMouseEnter={() => setHover(point.label)} onMouseLeave={() => setHover(null)}>{circle}</g>;
        })}
        {highlighted && <text x={px(highlighted.x)} y={py(highlighted.y) - 13} textAnchor="middle" fontSize="11" fontWeight="bold" fill="var(--primary)">{highlight}</text>}
      </svg>
      {activePoint && <HoverTooltip leftPct={px(activePoint.x) / 720 * 100} title={activePoint.label} rows={[{ label: xLabel, value: formatted(activePoint.x) }, { label: yLabel, value: formatted(activePoint.y) }]} />}
    </div>
    <details className="mt-4 text-sm"><summary className="focus-ring w-fit cursor-pointer font-bold text-primary">Ver dados do gráfico</summary><div className="mt-3 overflow-x-auto"><table className="w-full text-left"><caption className="sr-only">Dados de {title}</caption><thead><tr className="border-b"><th className="p-2">Nome</th><th className="p-2 text-right">{xLabel}</th><th className="p-2 text-right">{yLabel}</th></tr></thead><tbody>{data.map(item => <tr className="border-b" key={item.label}><th className="p-2 font-normal">{item.href ? <a className="hover:underline" href={item.href}>{item.label}</a> : item.label}</th><td className="p-2 text-right tabular-nums">{formatted(item.x)}</td><td className="p-2 text-right tabular-nums">{formatted(item.y)}</td></tr>)}</tbody></table></div></details>
  </figure>;
}
