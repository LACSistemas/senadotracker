'use client';
import { useMemo,useState } from 'react';
import { BriefcaseBusiness,Search,Users } from 'lucide-react';
import type { publishedCabinetProfile } from '@senadotracker/db';
import { BarChart,LineChart } from '@/components/charts';
import { DataTable,type DataColumn } from '@/components/data-table';
import { EmptyState } from '@/components/empty-state';
import { CoverageBadge,KpiCard,KpiGrid } from '@/components/metrics';
import { NumberedSection } from '@/components/profile/numbered-section';
import { Card,CardContent,CardHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

type Cabinet=ReturnType<typeof publishedCabinetProfile>;
type Staff=Cabinet['staff']['items'][number];
const money=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
const reais=(cents:number)=>money.format(cents/100);
const month=(value:number)=>new Intl.DateTimeFormat('pt-BR',{month:'short',timeZone:'UTC'}).format(new Date(Date.UTC(2026,value-1,1))).replace('.','');
const normalize=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR');
const rubric:Record<string,string>={cabinet_payroll_gross:'Proventos brutos',cabinet_allowances:'Auxílios',cabinet_daily_allowances:'Diárias',cabinet_indemnities:'Vantagens indenizatórias'};

export function CabinetBreakdown({data}:{data:Cabinet|null}){
  const [query,setQuery]=useState('');
  const filtered=useMemo(()=>data?.staff.items.filter(item=>normalize([item.name,item.relationship,item.position,item.role].filter(Boolean).join(' ')).includes(normalize(query)))??[],[data,query]);
  if(!data)return <NumberedSection number={7} id="gabinete" title="Equipe e recursos do gabinete" description="Composição e valores publicados por Casa."><div className="mt-6"><EmptyState title="Gabinete indisponível" description="Não foi possível consultar o lote publicado."/></div></NumberedSection>;
  const columns:DataColumn<Staff>[]=[{key:'name',header:'Nome',render:item=><strong>{item.name}</strong>},{key:'relationship',header:'Vínculo',render:item=>item.relationship},{key:'position',header:'Cargo/código',render:item=>item.position??'não informado'},{key:'role',header:'Função',render:item=>item.role??'não informada'},{key:'source',header:'Fonte',render:item=><a className="font-bold text-primary underline" href={item.origin.url} target="_blank" rel="noreferrer">Oficial ↗</a>}];
  const financial=data.financial;
  const financialCards=financial.kind==='budget'
    ?[
      {label:'Custo total do gabinete',value:financial.totalSpentCents===null?'—':reais(financial.totalSpentCents),icon:BriefcaseBusiness},
      {label:'Utilização',value:financial.utilization===null?'—':new Intl.NumberFormat('pt-BR',{style:'percent',maximumFractionDigits:1}).format(financial.utilization)},
      {label:'Limite publicado',value:financial.totalAvailableCents===null?'—':reais(financial.totalAvailableCents)},
      {label:'Ano',value:String(financial.year)},
    ]
    :[
      {label:'Competência',value:financial.competence??'—',icon:BriefcaseBusiness},
      {label:'Parcelas identificadas',value:reais(financial.totalCents)},
      {label:'Linhas de folha normal',value:financial.items.find(item=>item.nature==='headcount')?.count??'—'},
    ];
  return <NumberedSection number={7} id="gabinete" title="Equipe e recursos do gabinete" description={data.source==='camara'?'Composição atual e execução mensal da verba de gabinete.':'Composição atual e parcelas identificadas da folha por lotação.'}>
    <KpiGrid className={`mt-6 ${financial.kind==='budget'?'xl:grid-cols-4':'xl:grid-cols-3'}`}>
      {financialCards.map(item=><KpiCard key={item.label} label={item.label} value={item.value} coverage={financial.coverage} comparison={null} {...(item.icon?{icon:item.icon}:{})}/>)}
      <KpiCard label="Pessoas no snapshot" value={data.staff.items.length} coverage={data.staff.coverage} comparison={null} icon={Users}/>
      {data.staff.categories.slice(0,2).map(item=><KpiCard key={item.label} label={item.label} value={item.count} coverage={data.staff.coverage} comparison={null}/>)}
    </KpiGrid>
    <p className="mt-3 text-xs leading-5 text-muted-foreground">{financial.coverage.note}</p>
    <div className="mt-8"><Card><CardHeader><div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-bold">Composição do gabinete</h3><p className="mt-1 text-sm text-muted-foreground">{data.staff.categories.map(item=>`${item.label}: ${item.count}`).join(' · ')||'Sem categorias publicadas'}</p></div><CoverageBadge coverage={data.staff.coverage}/></div></CardHeader><CardContent>{data.staff.items.length?<><label className="relative mb-5 block"><span className="sr-only">Buscar na equipe</span><Search aria-hidden="true" className="pointer-events-none absolute left-3 top-3 text-muted-foreground" size={17}/><Input value={query} onChange={event=>setQuery(event.target.value)} className="pl-10" placeholder="Buscar por nome, vínculo, cargo ou função"/></label><p className="mb-3 text-xs text-muted-foreground" aria-live="polite">{filtered.length} {filtered.length===1?'pessoa encontrada':'pessoas encontradas'}</p><DataTable caption="Equipe atual do gabinete" columns={columns} rows={filtered} rowKey={item=>item.key} coverage={data.staff.coverage}/></>:<EmptyState title="Equipe não vinculada" description={data.staff.coverage.note}/>}</CardContent></Card></div>
    {financial.kind==='budget'?<div className="mt-8 grid gap-6 lg:grid-cols-2"><LineChart title="Limite mensal da verba (R$)" data={financial.items.map(item=>({label:month(item.month),value:item.availableCents===null?null:item.availableCents/100}))} coverage={financial.coverage}/><LineChart title="Gasto mensal da verba (R$)" data={financial.items.map(item=>({label:month(item.month),value:item.spentCents===null?null:item.spentCents/100}))} coverage={financial.coverage}/></div>:<div className="mt-8"><BarChart title={`Rubricas da folha — ${financial.competence??'competência indisponível'} (R$)`} data={financial.items.filter(item=>item.nature==='expense').map(item=>({label:rubric[item.rubric]??item.label,value:item.valueCents===null?null:item.valueCents/100}))} coverage={financial.coverage}/></div>}
  </NumberedSection>;
}
