import type { DataCoverage } from '@senadotracker/domain';
import { CoverageBadge } from '@/components/metrics';
import { ChartDownloadMenu } from '@/components/chart-download-menu';

/** Peças compartilhadas por charts.tsx (Server Component) e charts-interactive.tsx (Client
 * Component, hover/toque) — ficam num módulo à parte pra nenhum dos dois importar do outro
 * diretamente (import circular entre um módulo 'use client' e um que não é é arriscado sob o
 * bundler de RSC do Next, mesmo quando funcionaria em ESM puro). */
export interface ChartDatum {label:string;value:number|null;color?:string}
export interface MultiLineDatum {label:string;values:{label:string;value:number|null;color:string}[]}

const number=new Intl.NumberFormat('pt-BR',{maximumFractionDigits:2});
const compact=new Intl.NumberFormat('pt-BR',{notation:'compact',maximumFractionDigits:1});
export const formatted=(value:number|null)=>value===null?'Indisponível':number.format(value);
export const short=(value:number)=>Math.abs(value)>=10_000?compact.format(value):number.format(value);

export function Frame({title,coverage,children,data,legend}:{title:string;coverage:DataCoverage;children:React.ReactNode;data:ChartDatum[];legend?:{label:string;color:string}[]}){
  const valid=data.filter(item=>item.value!==null);
  if(!valid.length)return <div className="grid min-h-64 min-w-0 place-items-center rounded-2xl border bg-card p-6 text-center"><div><p className="font-bold">{title}</p><p className="mt-2 text-sm text-muted-foreground">{coverage.note}</p><div className="mt-3"><CoverageBadge coverage={coverage}/></div></div></div>;
  return <figure className="min-w-0 rounded-2xl border bg-card p-5"><figcaption className="flex flex-wrap items-center justify-between gap-2 font-bold">{title}<span className="flex items-center gap-1"><CoverageBadge coverage={coverage}/><ChartDownloadMenu title={title} coverage={coverage} rows={[['Categoria','Valor'],...data.map(item=>[item.label,item.value])]}/></span></figcaption>{legend&&<ul className="mt-4 flex flex-wrap gap-4 text-xs text-muted-foreground">{legend.map(item=><li className="flex items-center gap-2" key={item.label}><i className="size-3 rounded-sm" style={{background:item.color}}/>{item.label}</li>)}</ul>}<div className="mt-5">{children}</div><details className="mt-4 text-sm"><summary className="focus-ring w-fit cursor-pointer font-bold text-primary">Ver dados do gráfico</summary><div className="mt-3 overflow-x-auto"><table className="w-full text-left"><caption className="sr-only">Dados de {title}</caption><thead><tr className="border-b"><th className="p-2">Categoria</th><th className="p-2 text-right">Valor</th></tr></thead><tbody>{data.map(item=><tr className="border-b" key={item.label}><th className="p-2 font-normal">{item.label}</th><td className="p-2 text-right tabular-nums">{formatted(item.value)}</td></tr>)}</tbody></table></div></details></figure>;
}
