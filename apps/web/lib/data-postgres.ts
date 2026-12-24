import pg from 'pg';
import { annualFinancialSummary, searchText, classifyAuthorship, actorKindFromCamaraTipoAutor, actorKindFromSenadoSiglaTipo, rapporteurDateBasis, type FinancialComponentObservation, type Source } from '@senadotracker/domain';
import { directionalVote } from '@senadotracker/db';
import { CURATED_VOTES } from './vote-match/curated-votes.ts';
import { postgresFinanceRepository } from '../../../packages/db/src/postgres-finance.ts';
import { postgresPropositionRepository } from '../../../packages/db/src/postgres-propositions.ts';
import { withRelationGraph } from '../../../packages/db/src/postgres-proposition-graph.ts';
import { postgresPeopleRepository } from '../../../packages/db/src/postgres-people.ts';
import { postgresElectionsRepository } from '../../../packages/db/src/postgres-elections.ts';
import { loadPublishedHouseOperations, operationCosts, participation as publishedParticipation, personParticipation } from './data-postgres-wave4.ts';
import { buildPublicPerson, flattenComplement } from './public-person';
type Available<T>={status:'available';data:T};
const pool=new pg.Pool({host:process.env.DB_HOST,port:Number(process.env.DB_PORT??5432),database:process.env.DB_NAME,user:process.env.DB_USER,password:process.env.DB_PASSWORD,max:10});
const finance=postgresFinanceRepository(pool); const propositions=postgresPropositionRepository(pool); const people=postgresPeopleRepository(pool); const electionsRepo=postgresElectionsRepository(pool);
// Metadata and the full profile page both need the same published person row.
// Keep this tiny cache at the repository boundary so generateMetadata() and the
// page body share the in-flight read instead of each paying for the three-query
// people.detail() lookup.
const PROFILE_DETAIL_TTL_MS=Number(process.env.DATA_CACHE_TTL_MS??120_000);
const profileDetailCache=new Map<string,{expires:number;value:Promise<any>}>();
function cachedProfileDetail(source:'camara'|'senado',id:string){
  const key=`${source}:${id}`,now=Date.now(),hit=profileDetailCache.get(key);
  if(hit&&hit.expires>now)return hit.value;
  const value=Promise.resolve().then(()=>people.detail(source,id)).catch(error=>{profileDetailCache.delete(key);throw error;});
  if(profileDetailCache.size>=500)profileDetailCache.delete(profileDetailCache.keys().next().value!);
  profileDetailCache.set(key,{expires:now+PROFILE_DETAIL_TTL_MS,value});
  return value;
}
const repairMojibake=(value:any):any=>{const decode=(input:string)=>{const cp1252:any={'20ac':0x80,'201a':0x82,'192':0x83,'201e':0x84,'2026':0x85,'2020':0x86,'2021':0x87,'2c6':0x88,'2030':0x89,'160':0x8a,'2039':0x8b,'152':0x8c,'17d':0x8e,'2018':0x91,'2019':0x92,'201c':0x93,'201d':0x94,'2022':0x95,'2013':0x96,'2014':0x97,'2dc':0x98,'2122':0x99,'161':0x9a,'203a':0x9b,'153':0x9c,'17e':0x9e,'178':0x9f};const bytes=Uint8Array.from([...input].map(ch=>{const n=ch.charCodeAt(0);return n<=255?n:(cp1252[n.toString(16)]??63)}));return new TextDecoder('utf-8').decode(bytes)};if(typeof value==='string'&&!/https?:\/\//.test(value)&&/(?:\u00c3[\u0080-\u00bf]|\u00c2[\u0080-\u00bf]|\u00c3\u0192|\u00c3\u201a)/.test(value)){let out=value;for(let i=0;i<3&&/(?:\u00c3[\u0080-\u00bf]|\u00c2[\u0080-\u00bf]|\u00c3\u0192|\u00c3\u201a)/.test(out);i++){const next=decode(out);if(next===out)break;out=next}return out}if(Array.isArray(value))return value.map(repairMojibake);if(value&&typeof value==='object'){const out:any={};for(const [k,v] of Object.entries(value))out[k]=repairMojibake(v);return out}return value};
const ok=<T>(data:T):Available<T>=>({status:'available',data:repairMojibake(data)});
export async function parties(house:any, requestedYear:number|null, search?:string, voteKey?:string){
  const source=house==='senado'||house==='camara'?house:null, sources=source?[source]:['senado','camara'];
  const year=requestedYear??2026;
  const marks=sources.map((_,i)=>`$${i+1}`).join(',');
  const profileRows=(await pool.query(`SELECT source,external_id::text id,party,uf,payload FROM civica_people_poc.profiles WHERE source IN (${marks})`,sources)).rows;
  const profiles=new Map(profileRows.map(r=>[`${r.source}:${r.id}`,r]));
  const rows=new Map<string,any>();
  const get=(party:string)=>{let row=rows.get(party);if(!row){row={party,senators:0,deputies:0,expenseMedianCents:null,expenseSample:0,presenceMedian:null,presenceSample:0,participationMedian:null,participationSample:0,proposals:0,approved:0,rapporteurships:0,laws:0};rows.set(party,row)}return row};
  for(const p of profileRows){const row=get(String(p.party??'S/Partido')||'S/Partido');if(p.source==='senado')row.senators++;else row.deputies++;}
  const median=(values:number[])=>{if(!values.length)return null;const xs=[...values].sort((a,b)=>a-b),m=Math.floor(xs.length/2);return xs.length%2?xs[m]:((xs[m-1]??0)+(xs[m]??0))/2};
  const partyAtDate=(profile:any,at:any)=>{const date=String(at??'').slice(0,10);const history=Array.isArray(profile?.payload?.parties)?profile.payload.parties:[];return (history.find((x:any)=>String(x.start??'').slice(0,10)<=date&&(!x.end||String(x.end).slice(0,10)>=date))?.party??String(profile?.party??''))||'S/Partido';};
  const expense=(await pool.query(`SELECT e.source,e.external_id::text id,e.month::int AS expense_month,sum(e.net_cents-e.refund_cents)::bigint value FROM civica.expenses e JOIN civica.active_expense_publications a ON a.source=e.source AND a.year=e.year AND a.batch_id=e.batch_id WHERE e.source IN (${marks}) AND e.year=$${sources.length+1} GROUP BY e.source,e.external_id,e.month`,[...sources,year])).rows;
  const expBy=new Map<string,number[]>();for(const e of expense){const p=profiles.get(`${e.source}:${e.id}`);const k=partyAtDate(p,`${year}-${String(e.expense_month).padStart(2,'0')}-15`),v=expBy.get(`${k}:${e.source}:${e.id}`)??[];v.push(Number(e.value));expBy.set(`${k}:${e.source}:${e.id}`,v)}
  const partyExpenses=new Map<string,number[]>();for(const [k,v] of expBy){const party=k.split(':')[0]!,xs=partyExpenses.get(party)??[];xs.push(v.reduce((a,b)=>a+b,0));partyExpenses.set(party,xs)}for(const [party,v] of partyExpenses){const row=get(party);row.expenseMedianCents=median(v);row.expenseSample=v.length;}
  const presence=(await Promise.all(sources.map(async s=>(await pool.query(`SELECT $1::text source,p.external_id::text id,op.days_present::double precision numerator,op.days_total::double precision denominator FROM civica_votes_presence_poc.official_presence op JOIN civica_people_poc.profiles p ON p.source=$1 AND p.external_id=op.external_id WHERE op.year=$2`,[s,year])).rows))).flat();
  const presenceBy=new Map<string,number[]>();for(const x of presence){const p=profiles.get(`${x.source}:${x.id}`);if(!p||!Number(x.denominator))continue;const party=partyAtDate(p,`${year}-10-01`);const v=presenceBy.get(party)??[];v.push(Number(x.numerator)/Number(x.denominator));presenceBy.set(party,v)}for(const [party,v] of presenceBy){const row=get(party);row.presenceMedian=median(v);row.presenceSample=v.length;}
  // Participation is a publication-level metric.  Reuse the same exercise-aware
  // universe as the public person/profile contracts instead of dividing a vote
  // count by every deliberation in the batch (which produced ~0.08 ratios).
  for (const sourceName of sources) {
    const ids = profileRows.filter(p => p.source === sourceName).map(p => String(p.id));
    const metrics = await publishedParticipation(sourceName, year, ids);
    for (const p of profileRows.filter(p => p.source === sourceName)) {
      const metric = metrics.participation.get(String(p.id));
      if (!metric?.denominator) continue;
      const v = rows.get(String(p.party))?.participationValues ?? [];
      v.push(Number(metric.numerator) / Number(metric.denominator));
      const row = get(String(p.party));
      row.participationValues = v;
      row.participationSample = v.length;
      row.participationMedian = median(v);
    }
  }
  const auth=(await pool.query(`SELECT a.source,NULLIF(a.party,'') party,a.person_external_id::text person_id,a.proposal_id::text proposal_id,p.year,p.presented_at,p.status FROM civica_poc.proposal_authors a JOIN civica_poc.proposals p ON p.source=a.source AND p.batch_id=a.batch_id AND p.external_id=a.proposal_id JOIN civica_poc.active_publications ap ON ap.source=a.source AND ap.batch_id=a.batch_id WHERE a.source IN (${marks}) AND COALESCE(p.functional_group,'') <> 'pareceres_relatorios' AND (p.presented_year=$${sources.length+1} OR (p.presented_year IS NULL AND extract(year from p.presented_at)::int=$${sources.length+1}))`,[...sources,year])).rows;
  // The published panorama counts author observations (the SQLite contract
  // intentionally does not collapse multiple authors on one matter).
  for(const a of auth){const party=String(a.party??'')||partyAtDate(profiles.get(`${a.source}:${a.person_id}`),a.presented_at);if(!party)continue;const row=get(party);row.proposals++;if(searchText(String(a.status??'')).includes('aprova'))row.approved++;}
  const rapporteurs=(await pool.query(`SELECT x.source,x.payload,p.presented_at FROM civica.legislative_appointments x JOIN civica.active_activity_publications aa ON aa.source=x.source AND aa.batch_id=x.batch_id JOIN civica_poc.proposals p ON p.source=x.source AND p.external_id=x.payload->>'proposalId' JOIN civica_poc.active_publications pp ON pp.source=p.source AND pp.batch_id=p.batch_id WHERE x.source IN (${marks}) AND x.kind='rapporteurship' AND ((x.source='camara' AND (p.presented_year=$${sources.length+1} OR (p.presented_year IS NULL AND extract(year from p.presented_at)::int=$${sources.length+1}))) OR (x.source='senado' AND (x.payload->>'start')::date >= make_date($${sources.length+1},1,1) AND (x.payload->>'start')::date < make_date($${sources.length+1}+1,1,1)))`,[...sources,year])).rows;for(const a of rapporteurs){const profile=profiles.get(`${a.source}:${a.payload?.personExternalId}`);const party=partyAtDate(profile,a.source==='camara'?(a.presented_at??`${year}-12-31`):(a.payload?.start??`${year}-12-31`));if(party)get(party).rapporteurships++;}
  for(const r of rows.values())delete r.participationValues;
  const filtered=[...rows.values()].filter(r=>!search||searchText(r.party).includes(searchText(search))).sort((a,b)=>b.senators+b.deputies-a.senators-a.deputies||a.party.localeCompare(b.party));
  const availableYears=(await pool.query(`SELECT DISTINCT year::int AS yr FROM civica.active_expense_publications WHERE source IN (${marks}) ORDER BY yr DESC`,sources)).rows.map(r=>Number(r.yr));
  const to=new Date().toISOString().slice(0,10), panorama={year,house,rows:filtered,coverage:{availability:filtered.length?'available':'unavailable',source:source??'multiple',period:{from:`${year}-01-01`,to,grain:'year'},batchId:null,note:'RepresentaÃ§Ã£o usa o cadastro ativo; despesas e participaÃ§Ã£o usam filiaÃ§Ã£o vÃ¡lida no perÃ­odo.',sampleSize:filtered.length}};
  // The public party contract must select the first *usable* option.  The
  // newest deliberation is not necessarily a nominal vote (and therefore
  // may have no recorded party rows).  SQLite orders options by date but the
  // selected default is the first option with recorded votes; preserve that
  // rule while keeping the complete option list public.
  const voteOptions=(await pool.query(`
    WITH recent AS (
      SELECT d.source,d.external_id,d.batch_id,d.date,d.payload,
             row_number() OVER (PARTITION BY d.source ORDER BY d.date DESC) AS rn
        FROM civica_votes_presence_poc.deliberations d
        JOIN civica_votes_presence_poc.active_legislative a ON a.source=d.source AND a.batch_id=d.batch_id
       WHERE d.source IN (${marks})
    )
    SELECT r.source,r.external_id::text id,r.date,r.payload,count(v.external_id)::int recorded
      FROM recent r
      LEFT JOIN civica_votes_presence_poc.votes v ON v.source=r.source AND v.batch_id=r.batch_id AND v.deliberation_id=r.external_id
     WHERE r.rn<=30
     GROUP BY r.source,r.external_id,r.date,r.payload
      ORDER BY r.date DESC,CASE WHEN r.source='senado' THEN 0 ELSE 1 END,COALESCE(r.payload->>'proposalLabel',r.payload->>'description',''),r.external_id`,sources)).rows.map(r=>({key:`${r.source}:${r.id}`,source:r.source,label:r.payload?.proposalLabel??String(r.payload?.description??'').slice(0,90),date:String(r.date),recorded:Number(r.recorded??0)}));
  const topics=(await pool.query(`WITH latest_theme_batch AS (
      SELECT source,batch_id FROM (
        SELECT source,batch_id,row_number() OVER (PARTITION BY source ORDER BY count(*) DESC,batch_id DESC) rn
          FROM civica_poc.proposal_detail_atoms WHERE kind='theme' GROUP BY source,batch_id
      ) ranked WHERE rn=1
    ), themed AS (
      SELECT c.source,c.proposal_id,c.deliberation_id,c.payload->>'label' label
        FROM civica.legislative_complements c
       WHERE c.source=ANY($1::text[]) AND c.kind='theme' AND NULLIF(c.payload->>'label','') IS NOT NULL
      UNION ALL
      SELECT t.source,t.proposal_id,t.deliberation_id,t.payload->>'label' label
        FROM civica_poc.proposal_detail_atoms t JOIN latest_theme_batch lb ON lb.source=t.source AND lb.batch_id=t.batch_id
       WHERE t.source=ANY($1::text[]) AND t.kind='theme' AND NULLIF(t.payload->>'label','') IS NOT NULL
    ) SELECT label,count(DISTINCT source||':'||proposal_id)::int proposals,count(DISTINCT source||':'||deliberation_id)::int votes
      FROM themed GROUP BY label ORDER BY count(DISTINCT source||':'||proposal_id)+count(DISTINCT source||':'||deliberation_id) DESC,label`,[sources])).rows.map(r=>({label:String(r.label),proposals:Number(r.proposals),votes:Number(r.votes)}));
  let vote=null;const selected=voteKey??voteOptions.find((option:any)=>option.recorded>0)?.key??voteOptions[0]?.key;if(selected){const [vs,vid]=selected.split(':');const d=(await pool.query(`SELECT d.payload,d.date,d.batch_id FROM civica_votes_presence_poc.deliberations d JOIN civica_votes_presence_poc.active_legislative a ON a.source=d.source AND a.batch_id=d.batch_id WHERE d.source=$1 AND d.external_id=$2 ORDER BY d.date DESC LIMIT 1`,[vs,vid])).rows[0];if(d){const vr=(await pool.query(`SELECT payload FROM civica_votes_presence_poc.votes WHERE source=$1 AND batch_id=$2 AND deliberation_id=$3 ORDER BY external_id`,[vs,d.batch_id,vid])).rows.map(r=>r.payload);const groups=new Map<string,Map<string,number>>();for(const x of vr){if(!x?.party)continue;const m=groups.get(x.party)??new Map<string,number>();m.set(String(x.vote??''),(m.get(String(x.vote??''))??0)+1);groups.set(x.party,m)}vote={key:selected,source:vs,deliberation:{...(d.payload??{}),date:String(d.date)},parties:[...groups].map(([party,m])=>({party,total:[...m.values()].reduce((a,b)=>a+b,0),votes:[...m].map(([label,value])=>({label,value}))})).sort((a,b)=>b.total-a.total||a.party.localeCompare(b.party)),votes:vr,orientations:[],note:'Somente votos individuais registrados; ausÃªncia de registro nÃ£o Ã© classificada.'};}}
  return ok({availableYears,panorama,topics,vote,voteOptions:voteOptions.slice(0,50).map(({recorded:_,recordedAt:__,confidence:___,...option}:any)=>option)});
}
export async function roster(query:any={}){const result=await people.list(query);const values:any[]=[];const where=['TRUE'];const add=(sql:string,value:any)=>{values.push(value);where.push(sql.replace('$N',`$${values.length}`));};if(query.source)add('p.source=$N',query.source);if(query.uf)add('p.uf=$N',query.uf);if(query.party)add('p.party=$N',query.party);if(query.search)add('p.search_name LIKE $N',`%${searchText(query.search)}%`);const [totalRows,partyRows,ufRows,publishedRows]=await Promise.all([pool.query(`SELECT count(*)::int AS total FROM civica_people_poc.profiles p WHERE ${where.join(' AND ')}`,values),pool.query(`SELECT p.party AS value,count(*)::int AS count FROM civica_people_poc.profiles p WHERE p.party IS NOT NULL AND ($1::text IS NULL OR p.source=$1) GROUP BY p.party ORDER BY p.party`,[query.source??null]),pool.query(`SELECT p.uf AS value,count(*)::int AS count FROM civica_people_poc.profiles p WHERE p.uf IS NOT NULL AND ($1::text IS NULL OR p.source=$1) GROUP BY p.uf ORDER BY p.uf`,[query.source??null]),pool.query('SELECT count(*)::int AS total FROM civica_people_poc.profiles')]);return ok({result:{...result,total:Number(totalRows.rows[0]?.total??0)},facets:{parties:partyRows.rows.map(row=>({value:String(row.value),count:Number(row.count)})),ufs:ufRows.rows.map(row=>({value:String(row.value),count:Number(row.count)}))},publishedTotal:Number(publishedRows.rows[0]?.total??0)});}
export async function profile(source:'camara'|'senado',id:string){return ok(await cachedProfileDetail(source,id));}

/** Full public profile assembled from the PostgreSQL publications.  This deliberately
 * keeps missing sources as null/unavailable instead of turning them into empty metrics. */
export async function profileFull(source:'camara'|'senado',id:string,section:'overview'|'costs'|'activity'|'career'|'all'='overview',votePage=1,voteTheme:string|null=null){
  const base=await cachedProfileDetail(source,id); if(!base) return ok(null);
  // `all` = perfil unificado (abas client-side): carrega de uma vez o que cada rota carregava sozinha.
  const all=section==='all',isActivity=section==='activity'||all;
  const needsCosts=section==='overview'||section==='costs'||all, needsActivity=section==='overview'||section==='activity'||all, needsVotes=isActivity;
  const [activityBatchResult,expenseResult,activityYearHeadResult,activityYearFallbackResult]=await Promise.all([
    pool.query(`SELECT a.batch_id,a.scope,b.published_at FROM civica_poc.active_publications a LEFT JOIN civica_poc.proposition_batches b ON b.id=a.batch_id WHERE a.source=$1 ORDER BY b.published_at DESC`,[source]),
    needsCosts?pool.query(`SELECT e.batch_id,e.source,e.external_id,e.year,e.month,e.record_key,e.category_code,e.category,e.supplier,e.supplier_document,e.document_number,e.document_id,e.document_url,e.issued_at,e.gross_cents,e.deduction_cents,e.net_cents,e.refund_cents,e.installment,e.detail,e.raw_id FROM civica.expenses e JOIN civica.active_expense_publications a ON a.source=e.source AND a.batch_id=e.batch_id WHERE e.source=$1 AND e.external_id=$2 ORDER BY e.year DESC,e.month DESC,e.issued_at DESC NULLS LAST,e.record_key`,[source,id]):Promise.resolve({rows:[] as any[]}),
    needsActivity?pool.query(`SELECT p.presented_year::int AS activity_year FROM civica_poc.proposals p JOIN civica_poc.active_publications ap ON ap.source=p.source AND ap.batch_id=p.batch_id WHERE p.source=$1 AND p.presented_year IS NOT NULL ORDER BY p.presented_year DESC LIMIT 1`,[source]):Promise.resolve({rows:[] as any[]}),
    needsActivity?pool.query(`SELECT extract(year from p.presented_at)::int AS activity_year FROM civica_poc.proposals p JOIN civica_poc.active_publications ap ON ap.source=p.source AND ap.batch_id=p.batch_id WHERE p.source=$1 AND p.presented_year IS NULL AND p.presented_at IS NOT NULL ORDER BY p.presented_at DESC LIMIT 1`,[source]):Promise.resolve({rows:[] as any[]}),
  ]);
  const activityBatches=activityBatchResult.rows.map(r=>({batchId:String(r.batch_id).split(':').at(-1),scope:String(r.scope??''),publishedAt:r.published_at?(r.published_at instanceof Date?r.published_at.toISOString():String(r.published_at)):''}));
  // SQLite's expense contract uses record_key as the deterministic tie-break
  // for documents sharing the same competence and issue date. PostgreSQL's
  // otherwise equivalent ORDER BY left that tie to heap order, which changed
  // the public array (and therefore selected a different item at index 1).
  const expenseRows=expenseResult.rows;
  const expenses=expenseRows.map(r=>({source:String(r.source),externalId:String(r.external_id),batchId:String(r.batch_id),year:Number(r.year),month:Number(r.month),recordKey:String(r.record_key),categoryCode:String(r.category_code??''),category:String(r.category??''),supplier:r.supplier==null?null:String(r.supplier),supplierDocument:r.supplier_document==null?null:String(r.supplier_document),documentNumber:r.document_number==null?null:String(r.document_number),documentId:r.document_id==null?null:String(r.document_id),documentUrl:r.document_url==null?null:String(r.document_url),issuedAt:r.issued_at==null?null:String(r.issued_at),grossCents:r.gross_cents==null?null:Number(r.gross_cents),deductionCents:Number(r.deduction_cents??0),netCents:Number(r.net_cents??0),refundCents:Number(r.refund_cents??0),installment:r.installment==null?null:Number(r.installment),detail:r.detail==null?null:String(r.detail),rawId:String(r.raw_id??'')}));
  const expenseYears=[...new Set(expenses.map(x=>x.year))].sort((a,b)=>b-a); const expenseCoverage=expenseYears.map(year=>{const rows=expenses.filter(x=>x.year===year),months=[...new Set(rows.map(x=>x.month))].sort((a,b)=>a-b);return {year,months:months.length,recordCount:rows.length,complete:months.length===12,availability:rows.length?'available':'unavailable',source,period:{from:`${year}-01-01`,to:`${year}-12-31`,grain:'year'},batchId:rows[0]?.batchId??null,publishedAt:null,note:rows.length?'Despesas publicadas no PostgreSQL.':'Nenhuma despesa publicada neste ano.',sampleSize:rows.length};});
  const activityYearCandidates=[activityYearHeadResult.rows[0]?.activity_year,activityYearFallbackResult.rows[0]?.activity_year].map(Number).filter(Number.isFinite);
  const activityYear=needsActivity?(activityYearCandidates.length?Math.max(...activityYearCandidates):new Date().getFullYear()):new Date().getFullYear();
  const activityReadResults=needsActivity?await Promise.all([
    pool.query(`SELECT a.proposal_id,a.person_external_id,p.type,p.number,p.year,p.presented_year,p.label,p.summary,p.status,p.functional_group,p.presented_at,p.raw_id FROM civica_poc.proposal_authors a JOIN civica_poc.active_publications ap ON ap.source=a.source AND ap.batch_id=a.batch_id LEFT JOIN civica_poc.proposals p ON p.source=a.source AND p.external_id=a.proposal_id JOIN civica_poc.active_publications pp ON pp.source=p.source AND pp.batch_id=p.batch_id WHERE a.source=$1 AND a.person_external_id=$2 AND COALESCE(p.functional_group,'') <> 'pareceres_relatorios' ORDER BY p.presented_at DESC NULLS LAST LIMIT 100`,[source,id]),
    pool.query(`SELECT count(DISTINCT a.proposal_id)::int total FROM civica_poc.proposal_authors a JOIN civica_poc.active_publications ap ON ap.source=a.source AND ap.batch_id=a.batch_id JOIN civica_poc.proposals p ON p.source=a.source AND p.batch_id=a.batch_id AND p.external_id=a.proposal_id WHERE a.source=$1 AND a.person_external_id=$2 AND COALESCE(p.functional_group,'') <> 'pareceres_relatorios'`,[source,id]),
    pool.query(`SELECT count(DISTINCT a.proposal_id)::int total FROM civica_poc.proposal_authors a JOIN civica_poc.active_publications ap ON ap.source=a.source AND ap.batch_id=a.batch_id JOIN civica_poc.proposals p ON p.source=a.source AND p.batch_id=a.batch_id AND p.external_id=a.proposal_id WHERE a.source=$1 AND a.person_external_id=$2 AND COALESCE(p.functional_group,'') <> 'pareceres_relatorios' AND (p.presented_year=$3 OR (p.presented_year IS NULL AND extract(year from p.presented_at)::int=$3))`,[source,id,activityYear]),
    pool.query(`SELECT x.kind,x.external_id,x.raw_id,x.payload FROM civica.legislative_appointments x JOIN civica.active_activity_publications ap ON ap.source=x.source AND ap.batch_id=x.batch_id WHERE x.source=$1 AND x.person_external_id=$2 ORDER BY COALESCE(x.payload->>'statusDate',x.payload->>'start','') DESC,NULLIF(split_part(x.external_id,':',6),'')::int NULLS LAST,x.external_id ASC LIMIT 100`,[source,id]),
    isActivity?pool.query(`
    SELECT c.kind,c.external_key,c.proposal_id,c.deliberation_id,c.body_id,c.occurred_at,c.payload
      FROM civica.legislative_complements c
      JOIN civica.active_complement_publications ap ON ap.source=c.source AND ap.batch_id=c.batch_id
     WHERE c.source=$1 AND c.person_external_id=$2
    UNION ALL
    SELECT a.kind,a.external_key,a.proposal_id,a.deliberation_id,a.body_id,a.occurred_at,a.payload
      FROM civica_poc.proposal_detail_atoms a
      JOIN civica_poc.proposals p ON p.source=a.source AND p.external_id=a.proposal_id
      JOIN civica_poc.active_publications pp ON pp.source=p.source AND pp.batch_id=p.batch_id
     WHERE a.source=$1 AND a.payload->>'personExternalId'=$2
    ORDER BY occurred_at DESC NULLS LAST, external_key
    LIMIT 100`,[source,id]):Promise.resolve({rows:[] as any[]}),
    isActivity?pool.query(`SELECT c.kind,c.external_key,c.proposal_id,c.deliberation_id,c.body_id,c.occurred_at,c.raw_id,c.payload,b.reconciliation_json FROM civica.legislative_complements c JOIN civica.active_complement_publications ap ON ap.source=c.source AND ap.batch_id=c.batch_id JOIN civica.complement_batches b ON b.id=c.batch_id WHERE c.source=$1 AND c.kind='reconciliation' ORDER BY c.external_key`,[source]):Promise.resolve({rows:[] as any[]}),
  ]):null;
  const activityRows=activityReadResults?.[0].rows??[];
  const proposalTotalRow=activityReadResults?.[1].rows[0]??null;
  const proposalAnnualRow=activityReadResults?.[2].rows[0]??null;
  const legacyInstant=(value:any)=>{if(value==null)return null;const raw=String(value);if(source==='senado'){if(value instanceof Date)return value.toISOString().slice(0,10);if(/^\d{4}-\d{2}-\d{2}(?:T00:00:00(?:\.000)?(?:Z)?|$)/.test(raw))return raw.slice(0,10);}if(value instanceof Date){return new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(value).replace(' ','T');}const d=new Date(raw);if(!Number.isFinite(d.getTime()))return raw;return new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(d).replace(' ','T');};
  const proposals=activityRows.map(r=>({source,externalId:String(r.proposal_id),type:r.type?String(r.type):null,number:r.number==null?null:String(r.number),year:r.year==null?null:Number(r.year),label:r.label?String(r.label):null,summary:r.summary?String(r.summary):null,status:r.status?String(r.status):null,functionalGroup:r.functional_group?String(r.functional_group):null,presentedAt:legacyInstant(r.presented_at),officialUrl:source==='camara'?`https://www.camara.leg.br/proposicoesWeb/fichadetramitacao?idProposicao=${r.proposal_id}`:`https://www25.senado.leg.br/web/atividade/materias/-/materia/${r.proposal_id}`,rawId:r.raw_id==null?null:String(r.raw_id),...(source==='camara'?{catalogRole:'catalog',discoveredByProposalId:null,nextProposalId:null,previousProposalId:null,principalProposalId:null,relationshipEvidence:null}:{})}));
  // SQLite's publishedActivity keeps the official source order: newest start
  // first, then the stable natural appointment key ascending.  Ordering the
  // external id descending changed the first rapporteurs without changing the
  // underlying data.
  const appointmentRows=activityReadResults?.[3].rows??[];
  // Atoms are already the normalized PostgreSQL source for person-linked
  // complements. Union them with published legacy complements at the read
  // boundary to preserve the existing public profile contract.
  const complementRows=activityReadResults?.[4].rows??[];
  const summaryQuery=activityReadResults?.[5]??null;
  const summaryRows=(summaryQuery?.rows??[]).map((row:any)=>{
    const payload=row.payload&&typeof row.payload==='object'?row.payload:{};
    const value=row.reconciliation_json&&typeof row.reconciliation_json==='object'?row.reconciliation_json:null;
    const s=value?.summary??value??{};
    const compact={source,year:Number(s.year??2026),observedAt:s.observedAt??s.observed_at??null,backlog:s.backlog??null,backlogUniverse:s.backlogUniverse??s.backlog_universe??null,processing:s.processing??null};
    const isHouse=String(row.external_key??'').startsWith('house-operations:');
    return {...row,payload:isHouse?{...payload,value:JSON.stringify(compact)}:payload};
  });
  // The PostgreSQL publication stores the appointment DTO in jsonb.  The
  // legacy public wrapper exposes that payload flattened, so keep the
  // compatibility boundary here instead of leaking an internal `payload`
  // object to profile pages.
  const appointments=appointmentRows.map(r=>{
    const p:any=r.payload??{};
    return {
      source:String(p.source??source),
      externalId:String(p.externalId??r.external_id??''),
      personExternalId:String(p.personExternalId??id),
      kind:String(p.kind??r.kind??''),
      proposalId:p.proposalId==null?null:String(p.proposalId),
      bodyId:p.bodyId==null?null:String(p.bodyId),
      bodyLabel:p.bodyLabel==null?null:String(p.bodyLabel),
      role:p.role==null?null:String(p.role),
      start:p.start==null?null:String(p.start),
      dateBasis:rapporteurDateBasis(source,String(p.kind??r.kind),p.dateBasis,p.start),
      statusDate:p.statusDate==null?(source==='camara'&&String(p.kind??r.kind)==='rapporteurship'?(p.start==null?null:String(p.start)):null):String(p.statusDate),
      end:p.end==null?null:String(p.end),
      status:p.status==null?null:String(p.status),
      officialUrl:p.officialUrl==null?null:String(p.officialUrl),
      rawId:p.rawId==null?(r.raw_id==null?null:String(r.raw_id)):String(p.rawId),
    };
  });
  const events=complementRows.map(r=>flattenComplement(r,source,id));
  // The legacy contract builds its history from every published presence and
  // legislative year, then evaluates the same exercise-aware metric for each
  // year.  Keeping that resolver here avoids the previous shortcut that used
  // only years with a vote row and made the current profile denominator span
  // the whole catalogue.
  const years=[...new Set((await pool.query(`
    SELECT year::int FROM civica_votes_presence_poc.active_legislative WHERE source=$1
    UNION
    SELECT year::int FROM civica_votes_presence_poc.official_presence WHERE external_id=$2
    ORDER BY 1`,[source,id])).rows.map(r=>Number(r.year)))];
  const presenceRows=(await pool.query(`SELECT year,days_present,days_total,days_justified,days_unjustified,days_json FROM civica_votes_presence_poc.official_presence WHERE external_id=$1 ORDER BY year DESC`,[id])).rows;
  const currentYear=years.at(-1)??new Date().getFullYear();
  const inExercise=(date:any)=>{const day=String(date??'').slice(0,10);const exercises=Array.isArray((base as any).exercises)?(base as any).exercises:[];return exercises.some((x:any)=>day>=String(x?.start??'').slice(0,10)&&(!x?.end||day<=String(x.end).slice(0,10)));};
  // The overview only renders the current-year KPI. Historical participation
  // is exposed by the activity route, so do not fan out one full participation
  // resolver per historical year while building the overview envelope.
  const metricYears=isActivity?years:(needsActivity?[currentYear]:[]);
  const yearMetrics=needsActivity
    ? await Promise.all(metricYears.map(async year=>{
        const found=await (source==='camara'?personParticipation(source,year,id,(base as any).payload??base):publishedParticipation(source,year,[id]));
        // O Senado devolve um mapa por parlamentar; a Câmara, a métrica da própria pessoa.
        const metric:any=found.participation instanceof Map?found.participation.get(id):found.participation;
        return {year,metric};
      }))
    : [];
  const currentMetric=yearMetrics.find(x=>x.year===currentYear)?.metric;
  const currentPresence=presenceRows.find(r=>Number(r.year)===currentYear)??presenceRows[0];
  const participation=currentMetric?{year:currentYear,presence:currentPresence?{availability:'available',numerator:Number(currentPresence.days_present),denominator:Number(currentPresence.days_total),note:source==='camara'?'Dias de PlenÃ¡rio conforme o relatÃ³rio individual oficial da CÃ¢mara.':'PresenÃ§a oficial publicada.'}:{availability:'unavailable',numerator:null,denominator:null,note:'PresenÃ§a estruturada nÃ£o publicada para este parlamentar.'},participation:currentMetric}:{year:currentYear,presence:{availability:'unavailable',numerator:null,denominator:null,note:'PresenÃ§a estruturada nÃ£o publicada para este parlamentar.'},participation:{availability:'unavailable',numerator:null,denominator:null,note:'VotaÃ§Ãµes nominais nÃ£o publicadas para este parlamentar.'}};
  const voteRows=needsVotes?(await pool.query(`SELECT v.batch_id,v.external_id,v.deliberation_id,v.payload,d.year,d.date,d.payload AS deliberation_payload FROM civica_votes_presence_poc.votes v JOIN civica_votes_presence_poc.deliberations d ON d.external_id=v.deliberation_id AND d.source=v.source AND d.batch_id=v.batch_id JOIN civica_votes_presence_poc.active_legislative al ON al.source=v.source AND al.batch_id=v.batch_id WHERE v.source=$1 AND v.external_id=$2 AND d.date::date <= make_date($3,12,31) AND ($5::text IS NULL OR EXISTS (SELECT 1 FROM civica_poc.proposal_themes t JOIN civica_poc.active_publications tp ON tp.source=t.source AND tp.batch_id=t.batch_id WHERE t.source=v.source AND t.label=$5 AND t.proposal_id=COALESCE(v.payload->>'proposalId',d.payload->>'proposalId',d.payload->>'actualVotedProposalId',d.payload->>'anchorProposalId'))) ORDER BY d.date DESC NULLS LAST,v.deliberation_id LIMIT 10 OFFSET $4`,[source,id,currentYear,Math.max(0,(votePage-1)*10),voteTheme])).rows:[];
  const voteTargets=voteRows.map(r=>({id:r.payload?.proposalId??r.deliberation_payload?.proposalId??r.deliberation_payload?.actualVotedProposalId??r.deliberation_payload?.anchorProposalId??null,label:r.payload?.proposalLabel??r.deliberation_payload?.proposalLabel??r.deliberation_payload?.anchorProposalLabel??null}));
  const targetIds=[...new Set(voteTargets.map(x=>x.id).filter(Boolean).map(String))];
  const targetLabels=[...new Set(voteTargets.map(x=>x.label).filter(Boolean).map(x=>String(x).trim().toUpperCase()))];
  const proposalLinks=(targetIds.length||targetLabels.length)?(await pool.query(`
    SELECT DISTINCT p.external_id::text AS id,p.label
      FROM civica_poc.proposals p
      JOIN civica_poc.active_publications ap ON ap.source=p.source AND ap.batch_id=p.batch_id
     WHERE p.source=$1
       AND (p.external_id::text=ANY($2::text[]) OR upper(trim(coalesce(p.label,'')))=ANY($3::text[]))`,[source,targetIds,targetLabels])).rows:[];
  const proposalById=new Map(proposalLinks.map(r=>[String(r.id),{source,id:String(r.id)}]));
  const proposalByLabel=new Map<string,any[]>();
  for(const row of proposalLinks){const key=String(row.label??'').trim().toUpperCase();const list=proposalByLabel.get(key)??[];list.push({source,id:String(row.id)});proposalByLabel.set(key,list);}
  const votes=voteRows.map(r=>{const targetId=r.payload?.proposalId??r.deliberation_payload?.proposalId??r.deliberation_payload?.actualVotedProposalId??r.deliberation_payload?.anchorProposalId??null;const targetLabel=r.payload?.proposalLabel??r.deliberation_payload?.proposalLabel??r.deliberation_payload?.anchorProposalLabel??null;const direct=targetId?proposalById.get(String(targetId)):null;const candidates=targetLabel?proposalByLabel.get(String(targetLabel).trim().toUpperCase())??[]:[];const internalProposal=direct??(candidates.length===1?candidates[0]:null);return {vote:{...(r.payload??{}),externalId:String(r.payload?.externalId??r.external_id),vote:r.payload?.vote??null},deliberation:{...(r.deliberation_payload??{}),source,externalId:String(r.deliberation_id),year:Number(r.year),date:r.date?String(r.date):null,proposalId:targetId,proposalLabel:targetLabel,description:r.payload?.description??r.deliberation_payload?.description??null,result:r.deliberation_payload?.result??null,officialUrl:r.deliberation_payload?.officialUrl??''},origin:{url:r.payload?.officialUrl??'',fetchedAt:'',sha256:'',publishedAt:'',batchId:String(r.batch_id??'')},internalProposal};});
  const voteTotal=needsVotes?Number((await pool.query(`SELECT count(*)::int n FROM civica_votes_presence_poc.votes v JOIN civica_votes_presence_poc.deliberations d ON d.source=v.source AND d.batch_id=v.batch_id AND d.external_id=v.deliberation_id JOIN civica_votes_presence_poc.active_legislative al ON al.source=v.source AND al.batch_id=v.batch_id WHERE v.source=$1 AND v.external_id=$2 AND d.date::date <= make_date($3,12,31) AND ($4::text IS NULL OR EXISTS (SELECT 1 FROM civica_poc.proposal_themes t JOIN civica_poc.active_publications tp ON tp.source=t.source AND tp.batch_id=t.batch_id WHERE t.source=v.source AND t.label=$4 AND t.proposal_id=COALESCE(v.payload->>'proposalId',d.payload->>'proposalId',d.payload->>'actualVotedProposalId',d.payload->>'anchorProposalId')))`,[source,id,currentYear,voteTheme])).rows[0]?.n??0):0;
  const expandedCosts=needsCosts?(await pool.query(`SELECT e.external_id,e.raw_id,e.source,e.competence,e.rubric,e.nature,e.value_cents,e.overlap_group,e.payload,r.url,r.fetched_at,r.sha256,b.published_at FROM civica.expanded_costs e JOIN civica.active_expanded_cost_publications a ON a.source=e.source AND a.batch_id=e.batch_id JOIN civica.expanded_cost_batches b ON b.id=e.batch_id LEFT JOIN civica.raw_objects r ON r.id=e.raw_id WHERE e.source=$1 AND e.external_id=$2 ORDER BY e.competence DESC,e.rubric`,[source,id])).rows.map(r=>{const p:any=r.payload??{};return {competence:String(r.competence),rubric:String(r.rubric),nature:r.nature?String(r.nature):null,valueCents:r.value_cents==null?null:Number(r.value_cents),overlapGroup:r.overlap_group?String(r.overlap_group):null,source:String(r.source),externalId:String(r.external_id),rawId:String(r.raw_id??p.rawId??''),availability:p.availability??'partial',label:p.label??r.rubric,count:Number(p.count??0),origin:{url:String(r.url??''),fetchedAt:r.fetched_at?String(r.fetched_at):'',publishedAt:r.published_at?String(r.published_at):'',sha256:String(r.sha256??'')},payload:p};}):[];
  const cabinetRows=needsCosts?(await pool.query(`SELECT f.batch_id,f.staff_key,f.unit_id AS office_id,f.role,f.started_at,f.ended_at,f.observed_at,f.raw_id,f.payload,ro.url,ro.fetched_at,ro.sha256 FROM civica.functional_staff_assignments f JOIN civica.active_staff_snapshot_publications ap ON ap.source=f.source AND ap.batch_id=f.batch_id LEFT JOIN civica.raw_objects ro ON ro.id=f.raw_id WHERE f.source=$1 AND f.external_id=$2 AND f.match_status='confirmed' ORDER BY convert_to(f.payload->>'name','UTF8'),f.staff_key`,[source,id])).rows:[];
  const budgetRows=needsCosts&&source==='camara'?(await pool.query(`SELECT b.batch_id,b.year,b.month,b.available_cents,b.spent_cents,b.raw_id FROM civica.cabinet_monthly_budgets b JOIN civica.active_cabinet_budget_publications ap ON ap.source=b.source AND ap.year=b.year AND ap.batch_id=b.batch_id WHERE b.source='camara' AND b.external_id=$1 ORDER BY b.year,b.month`,[id])).rows:[];
  const appointmentTotalRow=needsActivity?(await pool.query(`SELECT count(DISTINCT x.payload->>'proposalId')::int total FROM civica.legislative_appointments x JOIN civica.active_activity_publications ap ON ap.source=x.source AND ap.batch_id=x.batch_id WHERE x.source=$1 AND x.person_external_id=$2 AND x.kind='rapporteurship' AND x.payload->>'proposalId' IS NOT NULL`,[source,id])).rows[0]:null;
  const appointmentAnnualRow=needsActivity?(await pool.query(`SELECT count(DISTINCT x.payload->>'proposalId')::int total FROM civica.legislative_appointments x JOIN civica.active_activity_publications ap ON ap.source=x.source AND ap.batch_id=x.batch_id JOIN civica_poc.proposals p ON p.source=x.source AND p.external_id=x.payload->>'proposalId' JOIN civica_poc.active_publications pp ON pp.source=p.source AND pp.batch_id=p.batch_id WHERE x.source=$1 AND x.person_external_id=$2 AND x.kind='rapporteurship' AND x.payload->>'proposalId' IS NOT NULL AND ((x.source='camara' AND (p.presented_year=$3 OR (p.presented_year IS NULL AND extract(year from p.presented_at)::int=$3))) OR (x.source='senado' AND (x.payload->>'start')::date >= make_date($3,1,1) AND (x.payload->>'start')::date < make_date($3+1,1,1)))`,[source,id,activityYear])).rows[0]:null;
  const lawTotalRow=needsActivity?(await pool.query(`SELECT count(DISTINCT l.proposal_id)::int total FROM civica.law_links l JOIN civica_poc.proposal_authors a ON a.batch_id=l.batch_id AND a.proposal_id=l.proposal_id JOIN civica.active_activity_publications ap ON ap.source='${source}' AND ap.batch_id=l.batch_id WHERE a.person_external_id=$1`,[id])).rows[0]:null;
  const laws=events.filter(x=>/law|norm/i.test(x.kind));
  const activity={proposals,appointments,laws,year:activityYear,proposalTotal:Number(proposalAnnualRow?.total??proposalTotalRow?.total??proposals.length),proposalStockTotal:Number(proposalTotalRow?.total??proposals.length),appointmentTotal:Number(appointmentAnnualRow?.total??appointmentTotalRow?.total??appointments.filter((x:any)=>x.kind==='rapporteurship').length),appointmentStockTotal:Number(appointmentTotalRow?.total??appointments.filter((x:any)=>x.kind==='rapporteurship').length),lawTotal:Number(lawTotalRow?.total??laws.length)};
  const subsidyRow=(await pool.query(`SELECT value_cents,valid_from,valid_to,legal_basis,official_url,published_at,unit,note FROM civica.normative_values WHERE kind='parliamentary_subsidy' AND applies_to='congress' ORDER BY valid_from DESC LIMIT 1`)).rows[0];
  const subsidy=subsidyRow?{valueCents:Number(subsidyRow.value_cents),validFrom:String(subsidyRow.valid_from),validTo:subsidyRow.valid_to?String(subsidyRow.valid_to):null,legalBasis:String(subsidyRow.legal_basis??'Valor normativo publicado'),officialUrl:String(subsidyRow.official_url??''),publishedAt:String(subsidyRow.published_at??''),unit:String(subsidyRow.unit??'month'),note:String(subsidyRow.note??'')}:null;
  const financialYears=[...new Set([
    ...expenses.map((row:any)=>Number(row.year)),
    ...expandedCosts.map((row:any)=>Number(String(row.competence).slice(0,4))).filter((year:number)=>Number.isFinite(year)),
    ...budgetRows.map((row:any)=>Number(row.year)),
  ].filter((year:number)=>year>0))].sort((a,b)=>a-b);
  const financialYear=financialYears.at(-1)??new Date().getUTCFullYear();
  const expectedFinancialMonths=Array.from({length:financialYear===new Date().getUTCFullYear()?new Date().getUTCMonth()+1:12},(_,index)=>`${financialYear}-${String(index+1).padStart(2,'0')}`);
  const sumByCompetence=(rows:readonly any[],valueKey:string,competenceKey:(row:any)=>string|null)=>{
    const values=new Map<string,number>();
    for(const row of rows){const competence=competenceKey(row);const value=row[valueKey];if(!competence||value==null||row.nature==='headcount')continue;values.set(competence,(values.get(competence)??0)+Number(value));}
    return values;
  };
  const quotaByCompetence=new Map<string,number>();
  for(const row of expenses)if(Number(row.year)===financialYear){const competence=`${financialYear}-${String(row.month).padStart(2,'0')}`;quotaByCompetence.set(competence,(quotaByCompetence.get(competence)??0)+Number(row.netCents??0)-Number(row.refundCents??0));}
  const payrollByCompetence=sumByCompetence(expandedCosts.filter((row:any)=>row.rubric==='cabinet_payroll_gross'&&Number(String(row.competence).slice(0,4))===financialYear),'valueCents',row=>String(row.competence).slice(0,7));
  const allowanceByCompetence=sumByCompetence(expandedCosts.filter((row:any)=>['cabinet_allowances','cabinet_daily_allowances','cabinet_indemnities'].includes(String(row.rubric))&&Number(String(row.competence).slice(0,4))===financialYear),'valueCents',row=>String(row.competence).slice(0,7));
  const cabinetBudgetByCompetence=new Map<string,number>();
  for(const row of budgetRows)if(Number(row.year)===financialYear&&row.spent_cents!=null){const competence=`${financialYear}-${String(row.month).padStart(2,'0')}`;cabinetBudgetByCompetence.set(competence,(cabinetBudgetByCompetence.get(competence)??0)+Number(row.spent_cents));}
  const observedFinancialCompetencies=[...new Set([...quotaByCompetence.keys(),...payrollByCompetence.keys(),...allowanceByCompetence.keys(),...cabinetBudgetByCompetence.keys()])].sort();
  const subsidyValue=subsidy;
  const subsidyCents=subsidyValue?Number(subsidyValue.valueCents)*observedFinancialCompetencies.length:null;
  const component=(id:any,values:Map<string,number>,nature:'observed'|'normative',note:string,includedInIdentified=true):FinancialComponentObservation=>({id,valueCents:values.size?[...values.values()].reduce((sum,value)=>sum+value,0):null,competencies:[...values.keys()].sort(),expectedCompetencies:expectedFinancialMonths,nature,includedInIdentified,note});
  const subsidyComponent:FinancialComponentObservation={id:'normative_subsidy',valueCents:subsidyCents,competencies:subsidyValue?observedFinancialCompetencies:[],expectedCompetencies:expectedFinancialMonths,nature:'normative',includedInIdentified:true,note:'Subsidio normativo aplicado somente as competencias com parcela financeira observada; nao e folha liquida.'};
  const annualFinancial=annualFinancialSummary(financialYear,[
    component('parliamentary_quota',quotaByCompetence,'observed','Cota parlamentar liquida observada por competencia.'),
    component(source==='camara'?'identified_cabinet_payroll':'cabinet_payroll_gross',source==='camara'?cabinetBudgetByCompetence:payrollByCompetence,'observed',source==='camara'?'Verba de gabinete gasta observada por competencia.':'Proventos brutos do gabinete observados por competencia.'),
    component('cabinet_allowances',allowanceByCompetence,'observed','Auxilios e indenizacoes observados separadamente da folha bruta.',source==='senado'),
    subsidyComponent,
  ]);
  const payrollRows=expandedCosts.filter((r:any)=>r.rubric==='cabinet_payroll_gross'),payroll=payrollRows[0],publicFinancial=source==='senado'?(expandedCosts.find((r:any)=>r.rubric==='cabinet_allowances')??payroll):payroll,staffItems=cabinetRows.map((r:any)=>({key:String(r.staff_key),name:String(r.payload?.name??r.payload?.nome??r.staff_key),relationship:String(r.payload?.relationship??r.payload?.vinculo??r.payload?.tipoVinculo??'Não informado'),position:r.payload?.position??r.payload?.cargo??null,role:r.role?String(r.role):null,appointedAt:r.payload?.appointedAt??r.payload?.appointed_at??r.payload?.startedAt??r.payload?.started_at??r.started_at??null,startedAt:r.payload?.startedAt??r.payload?.started_at??r.started_at??null,endedAt:r.payload?.endedAt??r.payload?.ended_at??r.ended_at??null,observedAt:r.observed_at?String(r.observed_at):null,origin:{url:String(r.url??''),fetchedAt:r.fetched_at?String(r.fetched_at):'',sha256:String(r.sha256??'')}}));
  const staffCategories=Object.entries(staffItems.reduce((acc:any,item:any)=>{const label=String(item.relationship??'Não informado');acc[label]=(acc[label]??0)+1;return acc},{})).map(([label,count])=>({label,count:Number(count)})).sort((a:any,b:any)=>b.count-a.count||a.label.localeCompare(b.label,'pt-BR'));
  const cabinet=source==='senado'?(()=>{const competence=publicFinancial?.competence??null,items=expandedCosts.filter((r:any)=>r.competence===competence),expenseItems=items.filter((r:any)=>r.nature==='expense'),totalCents=expenseItems.reduce((n:number,r:any)=>n+(r.valueCents??0),0),coverageAvailability=items.length?(items.some((r:any)=>r.availability!=='available')?'partial':'available'):'unavailable';return {source,staff:{items:staffItems,categories:staffCategories,coverage:{availability:staffItems.length?'available':'unavailable',source,period:{from:publicFinancial?.competence??null,to:publicFinancial?.competence??null,grain:'month'},batchId:cabinetRows[0]?.batch_id??null,note:staffItems.length?'Vínculos do snapshot de gabinete.':'Nenhum vínculo de gabinete publicado neste lote.',sampleSize:staffItems.length}},financial:{kind:'payroll',competence,totalCents,items:items.map((r:any)=>({availability:r.availability,competence:r.competence,externalId:r.externalId,origin:r.origin,overlapGroup:r.overlapGroup,rawId:r.rawId,source:r.source,rubric:r.rubric,nature:r.nature??'expense',label:r.label??r.rubric,valueCents:r.valueCents,count:Number(r.count??0)})),coverage:{availability:coverageAvailability,source,period:{from:competence,to:competence,grain:'month'},batchId:null,note:items.length?'Parcela identificada da folha por lotação; não inclui encargos patronais nem custos externos.':'Nenhuma folha de gabinete publicada.',sampleSize:items.find((r:any)=>r.nature==='headcount')?.count??null}}};})():source==='camara'?(()=>{const items=budgetRows.map((r:any)=>({source:'camara',externalId:id,year:Number(r.year),month:Number(r.month),availableCents:r.available_cents==null?null:Number(r.available_cents),spentCents:r.spent_cents==null?null:Number(r.spent_cents),utilization:r.available_cents&&r.spent_cents!=null?Number(r.spent_cents)/Number(r.available_cents):null,rawId:String(r.raw_id??'')})),totalAvailableCents=items.reduce((n:any,r:any)=>n+(r.availableCents??0),0),totalSpentCents=items.reduce((n:any,r:any)=>n+(r.spentCents??0),0),first=items[0],last=items.at(-1),yearMonths=new Set(items.filter((r:any)=>r.year===last?.year).map((r:any)=>r.month)),batchId=budgetRows[0]?.batch_id??null,coverageAvailability=items.length?(yearMonths.size===12?'available':'partial'):'unavailable';return {source,staff:{items:staffItems,categories:staffCategories,coverage:{availability:staffItems.length?'available':'unavailable',source,period:{from:staffItems[0]?.observedAt??null,to:staffItems[0]?.observedAt??null,grain:'snapshot'},batchId:cabinetRows[0]?.batch_id??null,note:staffItems.length?'V?nculos do snapshot de gabinete.':'Nenhum v?nculo de gabinete publicado neste lote.',sampleSize:staffItems.length}},financial:{kind:'budget',totalAvailableCents,totalSpentCents,utilization:totalAvailableCents?totalSpentCents/totalAvailableCents:null,year:last?.year??null,items,coverage:{availability:coverageAvailability,source,period:{from:first?`${first.year}-${String(first.month).padStart(2,'0')}-01`:null,to:last?`${last.year}-${String(last.month).padStart(2,'0')}-${String(new Date(Date.UTC(last.year,last.month,0)).getUTCDate()).padStart(2,'0')}`:null,grain:'month'},batchId,note:items.length?`Verba mensal oficial; ${yearMonths.size} competências observadas.`:'Verba de gabinete não publicada.',sampleSize:items.length}}};})():null;
  const electoralProfileRaw=await electionsRepo.publishedPersonElectoralProfile(String(base.personId));
  // Match the legacy empty state for people without a confirmed candidacy.
  const electoralProfile=electoralProfileRaw?.elections?.length?electoralProfileRaw:null;
  const electoralCoverage=electoralProfile?await electionsRepo.publishedElectoralCoverage():[];
  const participationHistory=yearMetrics.map(({year,metric})=>{const row=presenceRows.find(r=>Number(r.year)===year);const camaraEmpty=!row&&source==='camara';return {year,presence:row?{availability:'available',numerator:Number(row.days_present),denominator:Number(row.days_total),note:'Dias de PlenÃ¡rio conforme o relatÃ³rio individual oficial da CÃ¢mara.'}:camaraEmpty?{availability:'available',numerator:0,denominator:0,note:'Dias Ãºnicos derivados do lote de eventos; justificativas podem ter cobertura parcial.'}:{availability:'unavailable',numerator:null,denominator:null,note:'Dias Ãºnicos derivados do lote de eventos; justificativas podem ter cobertura parcial.'},participation:metric??{availability:'unavailable',numerator:null,denominator:null,note:'ParticipaÃ§Ã£o nominal nÃ£o publicada neste ano.'}};});
  const participationMonthly=isActivity?((await Promise.all([currentYear].map(async year=>{
    const official=(await pool.query(`SELECT days_json FROM civica_votes_presence_poc.official_presence WHERE external_id=$1 AND year=$2`,[id,year])).rows[0]?.days_json;
    const sessions=(await pool.query(`SELECT external_id::text id,date::text date FROM civica_votes_presence_poc.sessions WHERE source=$1 AND batch_id=(SELECT batch_id FROM civica_votes_presence_poc.active_legislative WHERE source=$1 AND year=$2 LIMIT 1) AND eligible=true`,[source,year])).rows;
    const attendance=(await pool.query(`SELECT session_id::text id FROM civica_votes_presence_poc.attendance WHERE source=$1 AND batch_id=(SELECT batch_id FROM civica_votes_presence_poc.active_legislative WHERE source=$1 AND year=$2 LIMIT 1) AND external_id=$3`,[source,year,id])).rows;
    const nominal=(await pool.query(`SELECT d.external_id::text id,d.date::text date FROM civica_votes_presence_poc.deliberations d WHERE d.source=$1 AND d.batch_id=(SELECT batch_id FROM civica_votes_presence_poc.active_legislative WHERE source=$1 AND year=$2 LIMIT 1) AND coalesce(d.payload->>'chamberBody','')='PLEN' AND EXISTS (SELECT 1 FROM civica_votes_presence_poc.nominal_deliberations n WHERE n.batch_id=d.batch_id AND n.deliberation_id=d.external_id)`,[source,year])).rows;
    const voted=(await pool.query(`SELECT deliberation_id::text id FROM civica_votes_presence_poc.votes WHERE source=$1 AND batch_id=(SELECT batch_id FROM civica_votes_presence_poc.active_legislative WHERE source=$1 AND year=$2 LIMIT 1) AND external_id=$3 AND lower(translate(coalesce(payload->>'vote',''),'Ã¡Ã Ã£Ã¢Ã©ÃªÃ­Ã³Ã´ÃµÃºÃ§','aaaaeeiooouc')) IN ('sim','nao','abstencao','votou','secreto','obstrucao')`,[source,year,id])).rows;
    const attended=new Set(attendance.map(r=>String(r.id)),), votedSet=new Set(voted.map(r=>String(r.id))), officialDays=official?JSON.parse(String(official)):null;
    const eligibleNominal=nominal.filter(r=>inExercise(String(r.date)));
    return Array.from({length:year===currentYear?new Date().getMonth()+1:12},(_,i)=>{const month=i+1;const monthSessions=sessions.filter(r=>Number(String(r.date).slice(5,7))===month);const dayMap=new Map<string,boolean>();for(const s of monthSessions)dayMap.set(String(s.date).slice(0,10),(dayMap.get(String(s.date).slice(0,10))??false)||attended.has(String(s.id)));const days=officialDays?officialDays.filter((x:any)=>Number(String(x.date).slice(3,5))===month):null;const ms=eligibleNominal.filter(r=>Number(String(r.date).slice(5,7))===month);return {year,month,presence:days?{numerator:days.filter((x:any)=>String(x.status??'').normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').toLowerCase().startsWith('presenca')).length,denominator:days.length}:{numerator:dayMap.size?[...dayMap.values()].filter(Boolean).length:null,denominator:dayMap.size||null},participation:{numerator:ms.length?ms.filter(r=>votedSet.has(String(r.id))).length:null,denominator:ms.length||null}};});
  }))).flat()):[];
  const cabinetEmpty=!cabinetRows.length&&!expandedCosts.length&&!budgetRows.length;
  const summaries=summaryRows.map(row=>flattenComplement(row,source,id));
  const publicProfile=buildPublicPerson(base,{presence:participation.presence,participation:participation.participation});
  // The legacy profile envelope exposes the base identity only.  Enrichment
  // belongs in the sibling activity/cost/cabinet sections; leaking it into
  // `profile` changes the public contract and makes every consumer see
  // duplicated metrics.
  const {role:_role,situation:_situation,presence:_presence,participation:_participation,proposals:_proposals,proposalCount:_proposalCount,rapporteurships:_rapporteurships,expenseCents:_expenseCents,cabinetCents:_cabinetCents,totalCostCents:_totalCostCents,monthlyCostCents:_monthlyCostCents,costMonths:_costMonths,costPeriod:_costPeriod,staff:_staff,assetsCents:_assetsCents,assetYear:_assetYear,...profileCompat}=publicProfile as any;
  const sourceRow=(await pool.query(`SELECT r.url,r.fetched_at,r.sha256,r.content_type FROM civica.profiles p JOIN civica.active_publications ap ON ap.source=$1 AND ap.batch_id=p.batch_id JOIN civica.raw_objects r ON r.id=p.raw_id WHERE p.external_id=$2 LIMIT 1`,[source,id])).rows[0];
  if(source==='camara')profileCompat.fullName=null;
  // The overview contract intentionally exposes only the summary envelope;
  // detailed annual coverage/history belongs to the activity/cost sections.
  // Keeping those arrays empty here matches the legacy SQLite wrapper and
  // avoids leaking a richer PG publication into every profile page.
  const publicExpenseCoverage=section==='overview'?[]:expenseCoverage;
  const publicParticipationHistory=section==='overview'?[]:participationHistory;
  const publicParticipationMonthly=section==='overview'?[]:participationMonthly;
  return ok({profile:profileCompat,source:{batchId:base.batchId??null,publishedAt:base.publishedAt??null,sha256:String(sourceRow?.sha256??''),url:String(sourceRow?.url??''),fetchedAt:sourceRow?.fetched_at?String(sourceRow.fetched_at):undefined,contentType:sourceRow?.content_type?String(sourceRow.content_type):undefined},subsidy,annualFinancial,expenseCoverage:publicExpenseCoverage,expenses:{items:expenses,coverage:expenseCoverage},votes,voteTotal,activity,activityBatches,complement:{personal:isActivity?events:[],summaries:isActivity?summaries:[]},expandedCosts,elections:electoralProfile?.elections??[],electoralCoverage,electoralProfile,participation,participationHistory:publicParticipationHistory,participationMonthly:publicParticipationMonthly,cabinet:cabinetEmpty?null:cabinet,cabinetPanorama:null});
}
export async function propositionListing(query:any){
  const repositoryQuery={...query,q:query?.q??query?.search};
  const listed=await propositions.list(repositoryQuery);
  const itemRows=(listed.items??[]).map((x:any)=>({proposal:{source:String(x.source),externalId:String(x.external_id),type:String(x.type),functionalGroup:String(x.functional_group),number:String(x.number),year:x.year==null?null:Number(x.year),identifierYear:x.year==null?null:Number(x.year),presentedYear:x.presented_year==null?null:Number(x.presented_year),label:String(x.label),summary:String(x.summary),presentedAt:x.presented_at instanceof Date?x.presented_at.toISOString():String(x.presented_at),status:String(x.status),officialUrl:x.source==='camara'?`https://www.camara.leg.br/proposicoesWeb/fichadetramitacao?idProposicao=${x.external_id}`:null,rawId:x.proposal_raw_id??null,principalProposalId:x.principal_id??null,previousProposalId:null,nextProposalId:null,relationshipEvidence:null,catalogRole:'catalog',discoveredByProposalId:null},authors:(x.authors??[]).map((author:any,index:number)=>typeof author==='string'?({proposalId:String(x.external_id),externalId:'',name:String(author),party:null,uf:null,kind:'author',primary:false,order:index+1,rawId:null}):({proposalId:String(author.proposalId??x.external_id),externalId:String(author.externalId??''),name:String(author.name??''),party:author.party??null,uf:author.uf??null,kind:String(author.kind??'author'),primary:Boolean(author.primary),order:Number(author.order??index+1),rawId:author.rawId??null})),themes:(x.themes??[]).map((label:string)=>({label:String(label)})),principalProposal:x.parent_external_id?{id:String(x.parent_external_id),label:x.parent_label??null,themes:[],movements:[]}:null,scope:String(x.batch_scope??x.source),publishedAt:x.batch_published_at?new Date(x.batch_published_at).toISOString():(x.presented_at instanceof Date?x.presented_at.toISOString():String(x.presented_at)),origin:{url:String(x.origin_url??''),fetchedAt:x.origin_fetched_at?String(x.origin_fetched_at):'',sha256:String(x.origin_sha256??''),batchId:String(x.batch_id??'').split(':').at(-1)??''},search:[x.type,x.number,x.year,x.label,x.summary,x.status,...(x.authors??[]).flatMap((a:any)=>typeof a==='string'?[a]:[a?.name])].filter(Boolean).map(String).join(' ')}));
  const sourceFilter=query?.source??null; const countValues:any[]=[]; const countWhere=propositionFilter(repositoryQuery,countValues);
  const [countRows,facetTypeRows,facetYearRows,batchRows,yearRows,legislativeRows,kindRows,dashTypeRows,rangeRows]=await Promise.all([
    pool.query(`SELECT count(*)::int total FROM civica_poc.proposals p JOIN civica_poc.active_publications ap ON ap.source=p.source AND ap.batch_id=p.batch_id WHERE ${countWhere}`,countValues),
    pool.query('SELECT DISTINCT p.type value FROM civica_poc.proposals p JOIN civica_poc.active_publications ap ON ap.source=p.source AND ap.batch_id=p.batch_id WHERE ($1::text IS NULL OR p.source=$1) ORDER BY p.type',[sourceFilter]),
    pool.query('SELECT DISTINCT p.year value FROM civica_poc.proposals p JOIN civica_poc.active_publications ap ON ap.source=p.source AND ap.batch_id=p.batch_id WHERE p.year>0 AND ($1::text IS NULL OR p.source=$1) ORDER BY p.year DESC',[sourceFilter]),
    pool.query('SELECT source,id batch_id,scope,published_at,proposal_count,author_count FROM civica_poc.proposition_batches WHERE active=true AND ($1::text IS NULL OR source=$1) ORDER BY source',[sourceFilter]),
    pool.query('SELECT DISTINCT year FROM civica_poc.proposals WHERE year>0 ORDER BY year DESC LIMIT 9'),
    pool.query(`
      SELECT al.source,al.year,al.batch_id,
             COALESCE(d.deliberations,0)::int AS deliberations,
             COALESCE(v.votes,0)::int AS votes
        FROM civica_votes_presence_poc.active_legislative al
        LEFT JOIN (
          SELECT source,batch_id,count(*)::int AS deliberations
            FROM civica_votes_presence_poc.deliberations
           GROUP BY source,batch_id
        ) d ON d.source=al.source AND d.batch_id=al.batch_id
        LEFT JOIN (
          SELECT source,batch_id,count(*)::int AS votes
            FROM civica_votes_presence_poc.votes
           GROUP BY source,batch_id
        ) v ON v.source=al.source AND v.batch_id=al.batch_id
       WHERE ($1::text IS NULL OR al.source=$1)
       ORDER BY al.source,al.year DESC`,[sourceFilter]),
    pool.query(`SELECT source,kind FROM (SELECT source,kind FROM civica.legislative_complements UNION SELECT source,kind FROM civica_poc.proposal_detail_atoms) kinds WHERE ($1::text IS NULL OR source=$1) GROUP BY source,kind ORDER BY source,kind`,[sourceFilter]),
    pool.query(`SELECT upper(coalesce(p.type,'Outros')) AS type,count(DISTINCT p.external_id)::int count FROM civica_poc.proposals p JOIN civica_poc.active_publications ap ON ap.source=p.source AND ap.batch_id=p.batch_id WHERE ((p.source='camara' AND p.year=$1) OR (p.source='senado' AND p.presented_at>=make_date($1,1,1) AND p.presented_at<make_date($1+1,1,1))) GROUP BY upper(coalesce(p.type,'Outros')) ORDER BY count DESC,type`,[Number(query?.year??0)||2026]),
    pool.query(`SELECT min(y)::int from_y,max(y)::int to_y FROM (SELECT p.year::int y FROM civica_poc.proposals p JOIN civica_poc.active_publications ap ON ap.source=p.source AND ap.batch_id=p.batch_id WHERE p.year>0) years`)
  ]);
  const facets={types:facetTypeRows.rows.map(r=>String(r.value)),years:facetYearRows.rows.map(r=>Number(r.value))};
  const latestYear=Number(query?.year??yearRows.rows[0]?.year??new Date().getFullYear());
  const presented=dashTypeRows.rows.reduce((n,r)=>n+Number(r.count),0);
  const dashboardTypes=dashTypeRows.rows.map(r=>({label:String(r.type),count:Number(r.count),share:presented?Number(r.count)/presented:0}));
  const [camaraOps,senadoOps,camaraCosts,senadoCosts]=await Promise.all([loadPublishedHouseOperations('camara',latestYear),loadPublishedHouseOperations('senado',latestYear),operationCosts('camara',latestYear,'batch'),operationCosts('senado',latestYear,'batch')]);
  const opsBy:any={camara:camaraOps,senado:senadoOps}; const costsBy:any={camara:camaraCosts,senado:senadoCosts};
  const houses=['senado','camara'].map(source=>{const op=opsBy[source]??{};const rawProcessing=op.processingTime??op.processing??{};const coverageText=rawProcessing.coverage!=null?' Cobertura: '+(Number(rawProcessing.coverage)*100).toFixed(1)+'% do universo terminal identificado.':'';const processingTime={...rawProcessing,note:String(rawProcessing.note??(rawProcessing.sampleSize?'M?dia observada em n='+rawProcessing.sampleSize+'; cobertura parcial, n?o representa ainda todas as mat?rias conclu?das pela Casa. '+String(rawProcessing.terminalDefinition??'')+coverageText:'Ainda n?o h? agregado publicado de eventos de decis?o final.'))};return {source,year:latestYear,updatedAt:String(op.updatedAt??''),received:Number(op.received??0),backlog:op.backlog==null?null:Number(op.backlog),deliberated:Number(op.deliberated??0),deliberatedReceived:Number(op.deliberatedReceived??0),completionRatio:op.received?Number(op.deliberatedReceived??0)/Number(op.received):null,processingTime,stages:{presented:Number(op.presented??op.received??0),rapporteur:op.rapporteur==null?null:Number(op.rapporteur),agenda:op.agenda==null?null:Number(op.agenda),agendaCoverage:op.agendaCoverage??null,voted:Number(op.deliberated??0),voteEvents:Number(op.voteEvents??0),decision:Number(op.decision??0),norm:Number(op.norm??0)},costs:{salaryMonthly:costsBy[source]?.salaryMonthly??null,expenseMonthly:costsBy[source]?.expenseMonthly??null,cabinetMonthly:costsBy[source]?.cabinetMonthly??null,totalMonthly:costsBy[source]?.totalMonthly??null,otherMonthly:null,roster:Number(costsBy[source]?.roster??0)}}});
  const dashboard={year:latestYear,sources:['senado','camara'],presented,backlog:houses.reduce((n,h)=>n+(h.backlog??0),0),norms:houses.reduce((n,h)=>n+h.stages.norm,0),conversionRate:presented?houses.reduce((n,h)=>n+h.stages.norm,0)/presented:null,processing:{medianDays:null,sampleSize:0},types:dashboardTypes,houses,updatedAt:batchRows.rows.map(r=>r.published_at).filter(Boolean).map((v:any)=>new Date(v).toISOString()).sort().at(-1)??''};
  const publicBatchId=(id:any)=>String(id??'').split(':').at(-1)??'';
  const coverage=['senado','camara'].filter(source=>!sourceFilter||sourceFilter===source).map(source=>({source,activityBatches:batchRows.rows.filter(r=>r.source===source).map(r=>({batchId:publicBatchId(r.batch_id),scope:String(r.scope),publishedAt:String(r.published_at??''),proposals:Number(r.proposal_count??0),authors:Number(r.author_count??0)})),legislativeBatches:legislativeRows.rows.filter(r=>r.source===source).map(r=>({batchId:publicBatchId(r.batch_id),year:Number(r.year),publishedAt:'',deliberations:Number(r.deliberations??0),votes:Number(r.votes??0)})),complementKinds:kindRows.rows.filter(r=>r.source===source).map(r=>String(r.kind))}));
  const firstBatch=batchRows.rows[0]; const result={total:Number(countRows.rows[0]?.total??listed.items?.length??0),page:Number(listed.page??query?.page??1),pageSize:Number(query?.pageSize??20),items:itemRows,facets,coverage:{availability:'available',source:sourceFilter??'multiple',period:{from:String(rangeRows.rows[0]?.from_y??'1981'),to:String(rangeRows.rows[0]?.to_y??latestYear),grain:'year'},batchId:firstBatch?publicBatchId(firstBatch.batch_id):'',note:'Proposi\u00e7\u00f5es dos lotes de atividade ativos; tema, autoria e tramita\u00e7\u00e3o s\u00f3 aparecem quando publicados.',sampleSize:Number(countRows.rows[0]?.total??0)}}; return ok({result,coverage,dashboard});
}
function propositionFilter(query:any, values:any[], includeGroup=true){
  const where=['TRUE','ap.source=p.source','ap.batch_id=p.batch_id'];
  const add=(sql:string,value:any)=>{values.push(value);where.push(sql.replace('$N',`$${values.length}`));};
  if(query?.source)add('p.source=$N',query.source);
  if(query?.type)add('p.type=$N',query.type);
  if(query?.identifierYear??query?.year)add('p.year=$N',query.identifierYear??query?.year);if(query?.presentedYear)add('p.presented_year=$N',query.presentedYear);
  if(includeGroup&&query?.group)add('p.functional_group=$N',query.group);
  if(query?.author)add('EXISTS (SELECT 1 FROM civica_poc.proposal_authors a WHERE a.source=p.source AND a.proposal_id=p.external_id AND a.search_name LIKE $N)',`%${searchText(query.author)}%`);
  if(query?.theme)add('EXISTS (SELECT 1 FROM civica_poc.proposal_themes t WHERE t.source=p.source AND t.proposal_id=p.external_id AND t.label ILIKE $N)',`%${query.theme}%`);
  const term=query?.search??query?.q;
  if(term){const n=values.length+1;values.push(searchText(term));where.push(`(p.search_label LIKE '%'||$${n}||'%' OR p.search_summary LIKE '%'||$${n}||'%' OR p.search_type LIKE '%'||$${n}||'%' OR p.search_number LIKE '%'||$${n}||'%' OR EXISTS (SELECT 1 FROM civica_poc.proposal_authors a WHERE a.source=p.source AND a.proposal_id=p.external_id AND a.search_name LIKE '%'||$${n}||'%'))`);}
  return where.join(' AND ');
}
const operationalCoverage=(note:string)=>({availability:'unavailable',source:'multiple',period:{from:null,to:null,grain:'year'},batchId:null,note,sampleSize:0});
const normalizeOperationalBundle=(year:number,parts:any)=>{
  const emptyCoverage=operationalCoverage('Nenhum dado operacional publicado neste lote.');
  const house=(source:'camara'|'senado')=>({source,scope:'',batchId:'',publishedAt:'',year,total:0,partial:true,groups:[],coverage:emptyCoverage});
  const rawOverview=parts.overview&&typeof parts.overview==='object'?parts.overview:{};
  const overview={year,...rawOverview,
    houses:{camara:rawOverview.houses?.camara??house('camara'),senado:rawOverview.houses?.senado??house('senado')},
    congress:{comparable:Boolean(rawOverview.congress?.comparable),reason:String(rawOverview.congress?.reason??'Os universos publicados nÃ£o possuem dados comparÃ¡veis neste lote.'),total:rawOverview.congress?.total??null,groups:rawOverview.congress?.groups??[]},
    updatedThrough:rawOverview.updatedThrough??null};
  const stage=(key:string,label:string)=>({key,label,count:null,share:null,available:false,note:'Sem dado operacional publicado neste lote.'});
  const flow=(source:'camara'|'senado')=>parts.flow?.[source]&&parts.flow[source].stages?parts.flow[source]:{source,year,universe:0,stages:[stage('presented','ApresentaÃ§Ã£o'),stage('rite','Rito'),stage('instruction','InstruÃ§Ã£o'),stage('agenda','Pauta'),stage('deliberation','DeliberaÃ§Ã£o'),stage('post','PÃ³s-deliberaÃ§Ã£o'),stage('outcome','Desfecho')],coverage:emptyCoverage,updatedThrough:null};
  const staleness=(source:'camara'|'senado')=>parts.staleness?.[source]&&Array.isArray(parts.staleness[source].buckets)?parts.staleness[source]:{source,year,asOf:null,universe:0,withHistory:0,withoutHistory:0,closed:0,buckets:[['d0','Menos de 7 dias',0,6],['d7','7 a 29 dias',7,29],['d30','30 a 89 dias',30,89],['d90','90 a 179 dias',90,179],['d180','180 dias ou mais',180,null]].map(([key,label,min,max])=>({key,label,min,max,count:0,share:0})),points:[],recentShare:null,updatedThrough:null,coverage:emptyCoverage};
  const dna=(dimension:'party'|'member')=>parts.dna?.[dimension]&&Array.isArray(parts.dna[dimension].rows)?parts.dna[dimension]:{dimension,year,rows:[],medians:{camara:null,senado:null},primaryPublished:{camara:false,senado:false},excludedMembers:{camara:0,senado:0},minProposals:0,coverage:emptyCoverage};
  const rhythmHouse=(source:'camara'|'senado')=>({source,months:[],total:0,unmatched:0,updatedThrough:null,coverage:emptyCoverage});
  const rhythm=(mode:'presented'|'events')=>parts.rhythm?.[mode]&&parts.rhythm[mode].houses?parts.rhythm[mode]:{mode,year,houses:{camara:rhythmHouse('camara'),senado:rhythmHouse('senado')}};
  const calendar=(source:'camara'|'senado')=>parts.calendar?.[source]&&Array.isArray(parts.calendar[source].days)?parts.calendar[source]:{source,year,days:[],max:0,coverageFrom:null,coverageTo:null,coverage:emptyCoverage};
  const recent=(source:'camara'|'senado')=>parts.recent?.[source]&&Array.isArray(parts.recent[source].types)?parts.recent[source]:{source,days:7,windowFrom:null,windowTo:null,updatedThrough:null,types:['new_principal','stage_change','text_change','decision','new_norm','institutional'].map(type=>({type,total:0,items:[]})),coverage:emptyCoverage};
  return {year,years:Array.isArray(parts.years)?parts.years:[],updatedThrough:parts.updatedThrough??overview.updatedThrough??null,overview,flow:{camara:flow('camara'),senado:flow('senado')},staleness:{camara:staleness('camara'),senado:staleness('senado')},dna:{party:dna('party'),member:dna('member')},rhythm:{presented:rhythm('presented'),events:rhythm('events')},calendar:{camara:calendar('camara'),senado:calendar('senado')},recent:{camara:recent('camara'),senado:recent('senado')},facts:Array.isArray(parts.facts)?parts.facts:[],themes:parts.themes??[],relation:parts.relation&&typeof parts.relation==='object'?parts.relation:{parentLabel:null,relatedCount:0,countByGroup:[],countByType:[],events:[]}};
};
async function buildOperationalFromPublished(year:number){
  const groups=await pool.query(`SELECT p.source,COALESCE(NULLIF(p.functional_group,''),'atos_documentos_especiais') AS group_key,COALESCE(NULLIF(p.type,''),'?') AS type,count(*)::int AS n,MAX(pb.published_at) AS published_at FROM civica_poc.proposals p JOIN civica_poc.active_publications ap ON ap.source=p.source AND ap.batch_id=p.batch_id LEFT JOIN civica_poc.proposition_batches pb ON pb.id=p.batch_id WHERE p.year=$1 GROUP BY p.source,group_key,type ORDER BY p.source,n DESC`,[year]);
  const years=await pool.query(`SELECT p.year,count(*) FILTER (WHERE p.source='camara')::int camara,count(*) FILTER (WHERE p.source='senado')::int senado FROM civica_poc.proposals p JOIN civica_poc.active_publications ap ON ap.source=p.source AND ap.batch_id=p.batch_id WHERE p.year>0 GROUP BY p.year ORDER BY p.year DESC`);
  const toGroups=(source:string)=>{const rows=groups.rows.filter(r=>String(r.source)===source);const by=new Map<string,any>();for(const r of rows){const key=String(r.group_key),item=by.get(key)??{group:key,count:0,share:0,topTypes:[]};item.count+=Number(r.n);item.topTypes.push({type:String(r.type),count:Number(r.n),share:0});by.set(key,item);}const total=rows.reduce((s,r)=>s+Number(r.n),0);return [...by.values()].map(g=>({...g,share:total?g.count/total:0,topTypes:g.topTypes.sort((a:any,b:any)=>b.count-a.count||a.type.localeCompare(b.type)).slice(0,5).map((x:any)=>({...x,share:g.count?x.count/g.count:0}))}));};
  const sourceView=(source:'camara'|'senado')=>{const rows=groups.rows.filter(r=>String(r.source)===source),total=rows.reduce((s,r)=>s+Number(r.n),0),publishedAt=rows.map(r=>r.published_at).filter(Boolean).sort().at(-1)??'';return {source,scope:'published',batchId:'',publishedAt:publishedAt instanceof Date?publishedAt.toISOString():String(publishedAt),year,total,partial:false,groups:toGroups(source),coverage:{availability:total?'available':'unavailable',source,period:{from:`${year}-01-01`,to:`${year}-12-31`,grain:'year'},batchId:null,note:total?'ProposiÃ§Ãµes publicadas no PostgreSQL.':'Nenhuma proposiÃ§Ã£o publicada para este recorte.',sampleSize:total}};};
  const stageFor=(source:'camara'|'senado')=>{const universe=Number(groups.rows.filter(r=>String(r.source)===source&&String(r.group_key)==='proposicoes_legislativas_principais').reduce((s,r)=>s+Number(r.n),0));const atom=pool.query(`SELECT a.kind,count(DISTINCT a.proposal_id)::int n FROM civica_poc.proposal_detail_atoms a JOIN civica_poc.active_publications ap ON ap.source=a.source AND ap.batch_id=a.batch_id JOIN civica_poc.proposals p ON p.source=a.source AND p.external_id=a.proposal_id AND p.year=$2 WHERE a.source=$1 GROUP BY a.kind`,[source,year]);return atom.then(ar=>{const count=(patterns:RegExp)=>ar.rows.filter(r=>patterns.test(String(r.kind))).reduce((s,r)=>s+Number(r.n),0);const presented=universe, instruction=count(/rapport|relator|body|desig/i), agenda=count(/agenda|pauta/i), deliberation=count(/vote|deliber|decision/i), outcome=count(/norm|outcome|result/i);const stage=(key:string,label:string|number,n:number|string|null,note?:string)=>{if(note===undefined){note=String(n);n=typeof label==='number'?label:null;label=({agenda:'Pauta',deliberation:'DeliberaÃ§Ã£o',post:'PÃ³s-deliberaÃ§Ã£o',outcome:'Desfecho'} as Record<string,string>)[key]??key;}return {key,label:String(label),count:typeof n==='number'?n:null,share:typeof n!=='number'||!universe?null:n/universe,available:typeof n==='number',note};};return {source,year,universe,stages:[stage('presented','ApresentaÃ§Ã£o',presented,'MatÃ©rias principais publicadas.'),stage('rite','Rito',null,'Rito nÃ£o publicado como campo estruturado.'),stage('instruction','InstruÃ§Ã£o',instruction||null,'Relatoria ou Ã³rgÃ£o registrado.'),stage('agenda',agenda||null,'Item de pauta publicado.'),stage('deliberation',deliberation||null,'DeliberaÃ§Ã£o ou votaÃ§Ã£o registrada.'),stage('post',deliberation||null,'DeliberaÃ§Ã£o aprovada registrada.'),stage('outcome',outcome||null,'Norma ou resultado registrado.')],coverage:{availability:universe?'available':'unavailable',source,period:{from:`${year}-01-01`,to:`${year}-12-31`,grain:'year'},batchId:null,note:universe?'Registros estruturados publicados no PostgreSQL.':'Nenhuma matÃ©ria principal publicada.',sampleSize:universe},updatedThrough:String(groups.rows.filter(r=>String(r.source)===source).map(r=>r.published_at).filter(Boolean).sort().at(-1)??'')}});};
  const [camaraFlow,senadoFlow]=await Promise.all([stageFor('camara'),stageFor('senado')]);
  const camara=sourceView('camara'),senado=sourceView('senado');
  return {year,years:years.rows.map(r=>({year:Number(r.year),camara:Number(r.camara),senado:Number(r.senado)})),updatedThrough:[camara.publishedAt,senado.publishedAt].filter(Boolean).sort().at(-1)??null,overview:{year,houses:{camara,senado},congress:{comparable:true,reason:'Os dois universos publicados no PostgreSQL sÃ£o comparÃ¡veis.',total:camara.total+senado.total,groups:[...camara.groups,...senado.groups]},updatedThrough:null},flow:{camara:await camaraFlow,senado:await senadoFlow},staleness:{camara:{source:'camara',year,asOf:null,universe:camaraFlow.universe,withHistory:0,withoutHistory:camaraFlow.universe,closed:0,buckets:[],points:[],recentShare:null,updatedThrough:null,coverage:camara.coverage},senado:{source:'senado',year,asOf:null,universe:senadoFlow.universe,withHistory:0,withoutHistory:senadoFlow.universe,closed:0,buckets:[],points:[],recentShare:null,updatedThrough:null,coverage:senado.coverage}},dna:{party:{dimension:'party',year,rows:[],medians:{camara:null,senado:null},primaryPublished:{camara:false,senado:false},excludedMembers:{camara:0,senado:0},minProposals:0,coverage:camara.coverage},member:{dimension:'member',year,rows:[],medians:{camara:null,senado:null},primaryPublished:{camara:false,senado:false},excludedMembers:{camara:0,senado:0},minProposals:0,coverage:camara.coverage}},rhythm:{presented:{mode:'presented',year,houses:{camara:{source:'camara',months:[],total:camara.total,unmatched:0,updatedThrough:null,coverage:camara.coverage},senado:{source:'senado',months:[],total:senado.total,unmatched:0,updatedThrough:null,coverage:senado.coverage}}},events:{mode:'events',year,houses:{camara:{source:'camara',months:[],total:0,unmatched:0,updatedThrough:null,coverage:camara.coverage},senado:{source:'senado',months:[],total:0,unmatched:0,updatedThrough:null,coverage:senado.coverage}}}},calendar:{camara:{source:'camara',year,days:[],max:0,coverageFrom:null,coverageTo:null,coverage:camara.coverage},senado:{source:'senado',year,days:[],max:0,coverageFrom:null,coverageTo:null,coverage:senado.coverage}},recent:{camara:{source:'camara',days:7,windowFrom:null,windowTo:null,updatedThrough:null,types:[] ,coverage:camara.coverage},senado:{source:'senado',days:7,windowFrom:null,windowTo:null,updatedThrough:null,types:[],coverage:senado.coverage}},facts:[],themes:[],relation:{parentLabel:null,relatedCount:0,countByGroup:[],countByType:[],events:[]}};
}
/** Build every public operational chart from the active PostgreSQL relations.
 * The old implementation only proved that the overview existed and filled the
 * remaining blocks with empty placeholders.  Keep all derivations in this
 * read path so a published proposition cannot render a blank chart. */
async function buildOperationalRich(year:number){
  const groups=['proposicoes_legislativas_principais','requerimentos','emendas_substitutivos','pareceres_relatorios','instrumentos_votacao_tramitacao','indicacoes_sugestoes','oficios_documentos','mensagens_comunicacoes_institucionais','recursos_representacoes_peticoes','atos_documentos_especiais'];
  const gi=(g:any)=>{const i=groups.indexOf(String(g));return i<0?groups.length-1:i};
  const [proposalsResult,publicationRowsResult,atomsResult,authorsResult]=await Promise.all([
    pool.query(`SELECT p.source,p.external_id::text id,COALESCE(NULLIF(p.functional_group,''),'atos_documentos_especiais') group_key,COALESCE(NULLIF(p.type,''),'?') type,p.label,p.summary,p.presented_at::text presented,p.year,p.presented_year FROM civica_poc.proposals p JOIN civica_poc.active_publications ap ON ap.source=p.source AND ap.batch_id=p.batch_id WHERE (p.year=$1 OR p.presented_year=$1) ORDER BY p.source,p.external_id`,[year]),
    pool.query(`SELECT p.source,max(pb.published_at)::text published_at FROM civica_poc.proposals p JOIN civica_poc.active_publications ap ON ap.source=p.source AND ap.batch_id=p.batch_id LEFT JOIN civica_poc.proposition_batches pb ON pb.id=p.batch_id GROUP BY p.source`),
    pool.query(`SELECT a.source,a.proposal_id::text AS id,a.kind,a.occurred_at::text AS occurred_day,a.payload->>'label' AS event_label FROM civica_poc.proposal_detail_atoms a WHERE a.occurred_at IS NOT NULL AND a.occurred_at >= $1::text AND a.occurred_at < $2::text AND a.kind IN ('movement','situation','agenda_item','vote_effect','resulting_norm','body') ORDER BY a.source,a.occurred_at,a.external_key`,[`${year}-01-01`,`${year+1}-01-01`]),
    pool.query(`SELECT a.source,a.proposal_id::text id,a.person_external_id::text person,a.name,a.party,a.uf,p.functional_group group_key,p.type,p.year,p.presented_year,a.author_kind,a.proponent FROM civica_poc.proposal_authors a JOIN civica_poc.proposals p ON p.source=a.source AND p.batch_id=a.batch_id AND p.external_id=a.proposal_id JOIN civica_poc.active_publications ap ON ap.source=a.source AND ap.batch_id=a.batch_id WHERE p.presented_year=$1 ORDER BY a.source,a.proposal_id,a.author_key`,[year]),
  ]);
  const proposals=proposalsResult.rows;
  const universe=new Map<string,any>(), bySource:any={camara:[],senado:[]}, byPresented:any={camara:[],senado:[]};
  for(const p of proposals){const item={...p,year:p.year==null?null:Number(p.year),presentedYear:p.presented_year==null?null:Number(p.presented_year),presented:p.presented?String(p.presented).slice(0,10):null};if(item.year===year || item.presentedYear===year){universe.set(`${p.source}:${p.id}`,item);bySource[p.source].push(item);}if(item.presentedYear===year)byPresented[p.source].push(item);}
  const publicationRows=publicationRowsResult.rows;
  const publishedAtBySource=new Map(publicationRows.map((r:any)=>[String(r.source),String(r.published_at??'')]));
  const atoms=atomsResult.rows.map((r:any)=>({...r,day:String(r.occurred_day).slice(0,10),label:String(r.event_label??'')}));
  const authors=authorsResult.rows;
  const lastEvent=(source:string)=>atoms.filter((e:any)=>e.source===source&&e.day).map((e:any)=>e.day).sort().at(-1)??null;
  const coverage=(source:string,availability:string,sample:number,note:string,from:string|null,to:string|null)=>({availability,source,period:{from,to,grain:'year'},batchId:null,note,sampleSize:sample});
  const functional=(source:string)=>{const rows=byPresented[source],map=new Map<string,any>();for(const p of rows){const g=String(p.group_key),v=map.get(g)??{group:g,count:0,share:0,topTypes:[]};v.count++;const t=v.topTypes.find((x:any)=>x.type===String(p.type));if(t)t.count++;else v.topTypes.push({type:String(p.type),count:1,share:0});map.set(g,v);}const total=rows.length;return {source,scope:'published',batchId:'',publishedAt:publishedAtBySource.get(source)??'',year,temporalBasis:'presented_at' as const,total,partial:false,groups:[...map.values()].sort((a,b)=>b.count-a.count||gi(a.group)-gi(b.group)).map(v=>({...v,share:total?v.count/total:0,topTypes:v.topTypes.sort((a:any,b:any)=>b.count-a.count||a.type.localeCompare(b.type)).slice(0,5).map((x:any)=>({...x,share:v.count?x.count/v.count:0}))})),coverage:coverage(source,total?'available':'unavailable',total,total?'ProposiÃ§Ãµes publicadas no PostgreSQL.':'Nenhuma proposiÃ§Ã£o publicada.',`${year}-01-01`,`${year}-12-31`)};};
  const views:any={camara:functional('camara'),senado:functional('senado')};
  const eventsFor=(source:string)=>atoms.filter((e:any)=>e.source===source&&universe.has(`${source}:${e.id}`));
  const normalize=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[.]/g,'').trim();
  const isOutcome=(e:any)=>e.kind==='resulting_norm'||/transform\w* em norma|promulg|sancion|arquiv|rejeit|prejudic|retirad/.test(normalize(e.label));
  const flow=(source:string)=>{const principal=bySource[source].filter((p:any)=>(p.presentedYear===year || (p.presentedYear==null && p.year===year))&&p.group_key==='proposicoes_legislativas_principais'),es=eventsFor(source),ids=new Set(principal.map((p:any)=>p.id)),has=(kind:string)=>new Set(es.filter((e:any)=>e.kind===kind&&ids.has(e.id)).map((e:any)=>e.id)),agenda=has('agenda_item'),vote=has('vote_effect'),outcome=new Set(es.filter((e:any)=>ids.has(e.id)&&isOutcome(e)).map((e:any)=>e.id)),instruction=new Set(es.filter((e:any)=>ids.has(e.id)&&(e.kind==='body'||e.kind==='situation'||/relator|designad/i.test(e.label))).map((e:any)=>e.id)),n=principal.length,stage=(key:string,label:string,count:number|null,note:string)=>({key,label,count,share:count==null||!n?null:count/n,available:count!=null,note});return {source,year,temporalBasis:'presented_at' as const,universe:n,stages:[stage('presented','ApresentaÃ§Ã£o',n,`Materias principais apresentadas no ano ${year}; o estoque historico fica fora deste recorte.`),stage('rite','Rito',null,'O rito nÃ£o Ã© publicado como campo estruturado.'),stage('instruction','InstruÃ§Ã£o',instruction.size?instruction.size:null,'Relatoria, Ã³rgÃ£o ou corpo registrado.'),stage('agenda','Pauta',agenda.size?agenda.size:null,'MatÃ©rias com item de pauta publicado.'),stage('deliberation','DeliberaÃ§Ã£o',vote.size?vote.size:null,'MatÃ©rias com efeito de votaÃ§Ã£o publicado.'),stage('post','PÃ³s-deliberaÃ§Ã£o',vote.size?vote.size:null,'MatÃ©rias com deliberaÃ§Ã£o publicada.'),stage('outcome','Desfecho',outcome.size?outcome.size:null,'Norma resultante ou situaÃ§Ã£o oficial de encerramento.')],updatedThrough:lastEvent(source),coverage:coverage(source,n?'partial':'unavailable',n,n?'Etapas derivadas de eventos estruturados publicados no PostgreSQL.':'Nenhuma matÃ©ria principal publicada.',`${year}-01-01`,lastEvent(source))};};
  const staleness=(source:string)=>{const principal=bySource[source].filter((p:any)=>(p.presentedYear===year || (p.presentedYear==null && p.year===year))&&p.group_key==='proposicoes_legislativas_principais'),es=eventsFor(source),last=new Map<string,string>(),closed=new Set<string>();for(const e of es){if(!last.has(e.id)||last.get(e.id)!<e.day)last.set(e.id,e.day);if(isOutcome(e))closed.add(e.id);}const ref=lastEvent(source),b=[{key:'d0',label:'Menos de 7 dias',min:0,max:6,count:0},{key:'d7',label:'7 a 29 dias',min:7,max:29,count:0},{key:'d30',label:'30 a 89 dias',min:30,max:89,count:0},{key:'d90',label:'90 a 179 dias',min:90,max:179,count:0},{key:'d180',label:'180 dias ou mais',min:180,max:null,count:0}],points:any[]=[],active=ref?principal.filter((p:any)=>last.has(p.id)&&!closed.has(p.id)):[];for(const p of active){const days=Math.max(0,Math.floor((Date.parse(`${ref}T00:00:00Z`)-Date.parse(`${last.get(p.id)}T00:00:00Z`))/86400000)),bucket=b.find(x=>days>=x.min&&(x.max==null||days<=x.max));if(bucket)bucket.count++;points.push({id:p.id,label:p.label??p.id,days,stage:'presented'});}const observed=points.length,withHistory=principal.filter((p:any)=>last.has(p.id)).length;return {source,year,temporalBasis:'presented_at' as const,asOf:ref,universe:principal.length,withHistory,withoutHistory:principal.length-withHistory,closed:closed.size,buckets:b.map(x=>({...x,share:observed?x.count/observed:0})),points:points.sort((a,b)=>a.days-b.days||a.id.localeCompare(b.id)),recentShare:observed?((b[0]?.count??0)+(b[1]?.count??0))/observed:null,updatedThrough:ref,coverage:coverage(source,withHistory?'partial':'unavailable',withHistory,withHistory?`${withHistory} de ${principal.length} matÃ©rias tÃªm histÃ³rico publicado.`:'Nenhum evento publicado.',null,ref)};};
  const rhythm=(mode:'presented'|'events')=>{const houses:any={};for(const source of ['camara','senado']){const map=new Map<string,number[]>(),es=eventsFor(source);const add=(day:string,g:string)=>{if(!day.startsWith(`${year}-`))return;const c=map.get(day.slice(0,7))??Array(groups.length).fill(0);c[gi(g)]++;map.set(day.slice(0,7),c);};if(mode==='presented'){for(const p of byPresented[source])if(p.presented)add(p.presented,p.group_key);}else{for(const e of es){const p=universe.get(`${source}:${e.id}`);if(p)add(e.day,p.group_key);}}const months=[...map].sort().map(([month,counts])=>({month,counts,total:counts.reduce((a,b)=>a+b,0)}));houses[source]={source,temporalBasis:(mode==='presented'?'presented_at':'identifier_year') as 'presented_at'|'identifier_year',months,total:months.reduce((a,b)=>a+b.total,0),unmatched:0,updatedThrough:months.at(-1)?.month?`${months.at(-1)!.month}-31`:null,coverage:coverage(source,months.length?'partial':'unavailable',months.reduce((a,b)=>a+b.total,0),`SÃ©rie mensal de ${mode==='presented'?'apresentaÃ§Ã£o':'eventos'} publicada.`,months[0]?.month??null,months.at(-1)?.month??null)};}return {mode,year,temporalBasis:(mode==='presented'?'presented_at':'identifier_year') as 'presented_at'|'identifier_year',houses};};
  const calendar=(source:string)=>{const map=new Map<string,any>(),es=eventsFor(source).filter((e:any)=>e.day.startsWith(`${year}-`));for(const e of es){const d=map.get(e.day)??{date:e.day,count:0,byKind:{},examples:[]};d.count++;d.byKind[e.kind]=(d.byKind[e.kind]??0)+1;const p=universe.get(`${source}:${e.id}`);if(p&&d.examples.length<5&&!d.examples.some((x:any)=>x.proposalId===e.id))d.examples.push({proposalId:e.id,label:p.label??e.id,kind:e.kind});map.set(e.day,d);}const days=[...map.values()].sort((a,b)=>a.date.localeCompare(b.date));return {source,year,temporalBasis:'identifier_year' as const,days,max:Math.max(0,...days.map(d=>d.count)),coverageFrom:days[0]?.date??null,coverageTo:days.at(-1)?.date??null,coverage:coverage(source,days.length?'partial':'unavailable',es.length,days.length?`Eventos publicados entre ${days[0]?.date??''} e ${days.at(-1)?.date??''}.`:'Sem eventos publicados.',days[0]?.date??null,days.at(-1)?.date??null)};};
  const recent=(source:string)=>{const es=eventsFor(source),to=es.map((e:any)=>e.day).sort().at(-1)??null,from=to?new Date(Date.parse(`${to}T00:00:00Z`)-6*86400000).toISOString().slice(0,10):null,types=['new_principal','stage_change','text_change','decision','new_norm','institutional'].map(type=>({type,total:0,items:[] as any[]}));for(const p of byPresented[source]){if(p.presented&&p.presented>=String(from??'')&&p.presented<=String(to??'')){const idx=p.group_key==='proposicoes_legislativas_principais'?0:p.type?.startsWith('SBT')?2:p.group_key==='mensagens_comunicacoes_institucionais'?5:-1;types[idx]?.items.push({source,proposalId:p.id,label:p.label??p.id,summary:p.summary??null,date:p.presented,detail:null});}}for(const e of es.filter((x:any)=>!from||x.day>=from)){const p=universe.get(`${source}:${e.id}`),idx=isOutcome(e)?4:(e.kind==='vote_effect'?3:(e.kind==='situation'||e.kind==='agenda_item'?1:0));const list=types[idx]?.items??[];if(!list.some((x:any)=>x.proposalId===e.id))list.push({source,proposalId:e.id,label:p?.label??e.id,summary:p?.summary??null,date:e.day,detail:e.label||null});}for(const t of types){t.items.sort((a,b)=>b.date.localeCompare(a.date)||a.label.localeCompare(b.label)||a.proposalId.localeCompare(b.proposalId));t.total=t.items.length;t.items=t.items.slice(0,6);}return {source,temporalBasis:'presented_at' as const,days:7,windowFrom:from,windowTo:to,updatedThrough:to,types,coverage:coverage(source,types.reduce((n,t)=>n+t.total,0)?'partial':'unavailable',types.reduce((n,t)=>n+t.total,0),'Eventos recentes publicados.',from,to)};};
  const AUTHORSHIP_ROLES=new Set<string>(['legislative_authorship','request_authorship','amendment_authorship']);
  const isAuthorship=(x:any)=>{if(x.source==='senado'&&x.author_kind!=='SENADOR')return false;const actor=x.source==='camara'?actorKindFromCamaraTipoAutor(x.author_kind):actorKindFromSenadoSiglaTipo(x.author_kind);return AUTHORSHIP_ROLES.has(classifyAuthorship({house:x.source,type:x.type,actor,proponent:x.proponent}).role);};
  const dna=(dimension:'party'|'member')=>{const rows:any[]=[];for(const source of ['camara','senado']){const map=new Map<string,any>();for(const a of authors.filter((x:any)=>x.source===source&&Number(x.presented_year)===year&&x.party&&isAuthorship(x))){const key=dimension==='party'?String(a.party):String(a.person??a.name),entry=map.get(key)??{key:`${source}:${key}`,name:dimension==='party'?String(a.party):String(a.name),source,party:dimension==='party'?null:String(a.party),uf:dimension==='party'?null:a.uf,distinctProposals:0,links:0,primaryAuthored:null,coauthored:null,counts:Array(groups.length).fill(0),_ids:new Set<string>()};entry.links++;if(!entry._ids.has(a.id)){entry._ids.add(a.id);entry.counts[gi(a.group_key)]++;}map.set(key,entry);}for(const v of map.values()){v.distinctProposals=v._ids.size;delete v._ids;rows.push(v);}}rows.sort((a,b)=>a.name.localeCompare(b.name)||a.source.localeCompare(b.source)||a.key.localeCompare(b.key));return {dimension,year,temporalBasis:'presented_at' as const,rows,medians:{camara:null,senado:null},primaryPublished:{camara:false,senado:false},excludedMembers:{camara:0,senado:0},minProposals:5,coverage:coverage('multiple',rows.length?'partial':'unavailable',rows.reduce((n,r)=>n+r.distinctProposals,0),'Autoria de proposiÃ§Ãµes, requerimentos e emendas por parlamentar proponente, nas proposiÃ§Ãµes apresentadas no ano. Relatoria, pareceres, comissÃµes, apoio e atos procedimentais nÃ£o entram.',`${year}-01-01`,`${year}-12-31`)};};
  const allGroups=[...views.camara.groups,...views.senado.groups].reduce((m:any,g:any)=>{const x=m.get(g.group)??{group:g.group,count:0,share:0,topTypes:[]};x.count+=g.count;m.set(g.group,x);return m;},new Map());const congressGroups=[...allGroups.values()],congressTotal=views.camara.total+views.senado.total;for(const g of congressGroups)g.share=congressTotal?g.count/congressTotal:0;
  const [parentResult,relResult]=await Promise.all([
    pool.query(`SELECT label FROM civica_poc.proposals WHERE source='camara' AND external_id='2610975' LIMIT 1`),
    pool.query(`SELECT p.type,p.functional_group,count(*)::int n FROM civica_poc.proposals p JOIN civica_poc.active_publications ap ON ap.source=p.source AND ap.batch_id=p.batch_id WHERE p.source='camara' AND p.principal_id='2610975' GROUP BY p.type,p.functional_group ORDER BY n DESC,p.type,p.functional_group`),
  ]);
  const parent=parentResult.rows[0]?.label??'esta matÃ©ria';const rel=relResult.rows;const relation={parentLabel:String(parent),relatedCount:rel.reduce((n,r)=>n+Number(r.n),0),countByGroup:rel.reduce((m:any,r:any)=>{const x=m.get(r.functional_group)??{group:r.functional_group,count:0};x.count+=Number(r.n);m.set(r.functional_group,x);return m;},new Map()),countByType:rel.map(r=>({type:String(r.type),count:Number(r.n)})),events:[]};relation.countByGroup=[...relation.countByGroup.values()];
  const facts=[...['camara','senado'].map(source=>{const v=views[source],principal=v.groups.find((g:any)=>g.group==='proposicoes_legislativas_principais');return {id:'thesis',scope:source,before:`Em ${year}, `,emphasis:`${principal?String(Math.round(principal.share*1000)/10).replace('.',','):0}% do que foi apresentado`,after:` ${source==='camara'?'na CÃ¢mara':'no Senado'} foi de proposiÃ§Ãµes legislativas principais.`,numerator:principal?.count??0,denominator:v.total,note:'Derivado da publicaÃ§Ã£o ativa PostgreSQL.'};})];
  const latest=[lastEvent('camara'),lastEvent('senado'),...(['camara','senado'] as const).map(s=>byPresented[s].map((p:any)=>p.presented).filter(Boolean).sort().at(-1))].filter(Boolean).sort().at(-1)??null;
  return {year,temporalBasis:'presented_at' as const,years:[{year,camara:byPresented.camara.length,senado:byPresented.senado.length}],updatedThrough:latest,overview:{year,temporalBasis:'presented_at' as const,houses:views,congress:{temporalBasis:'presented_at' as const,comparable:true,reason:'Os dois universos publicados no PostgreSQL sÃ£o comparÃ¡veis.',total:congressTotal,groups:congressGroups},updatedThrough:latest},flow:{camara:flow('camara'),senado:flow('senado')},staleness:{camara:staleness('camara'),senado:staleness('senado')},dna:{party:dna('party'),member:dna('member')},rhythm:{presented:rhythm('presented'),events:rhythm('events')},calendar:{camara:calendar('camara'),senado:calendar('senado')},recent:{camara:recent('camara'),senado:recent('senado')},facts,themes:[],relation};
}
export async function propositionOperationalBundle(year?:number){const requested=year??Number((await pool.query(`SELECT MAX(year)::int selected_year FROM civica_poc.proposals p JOIN civica_poc.active_publications ap ON ap.source=p.source AND ap.batch_id=p.batch_id WHERE year>0`)).rows[0]?.selected_year??new Date().getFullYear());return ok(await buildOperationalRich(requested));}
export async function propositionResultComposition(query:any={}){
  const values:any[]=[];const where=propositionFilter(query,values,false);
  const result=await pool.query(`SELECT p.functional_group AS group_key,count(*)::int AS count FROM civica_poc.proposals p JOIN civica_poc.active_publications ap ON ap.source=p.source AND ap.batch_id=p.batch_id WHERE ${where} GROUP BY p.functional_group ORDER BY count DESC, group_key`,values);
  const total=result.rows.reduce((sum,row)=>sum+Number(row.count),0);
  return ok({total,groups:result.rows.map(row=>({group:String(row.group_key),count:Number(row.count),share:total?Number(row.count)/total:0}))});
}
export async function propositionObservedState(source:'camara'|'senado',id:string){
  const values=[source,id];
  const proposal=await pool.query('SELECT p.functional_group FROM civica_poc.proposals p JOIN civica_poc.active_publications ap ON ap.source=p.source AND ap.batch_id=p.batch_id WHERE p.source=$1 AND p.external_id=$2 LIMIT 1',values);
  const atoms=await pool.query(`SELECT a.kind,a.occurred_at,a.payload->>'label' AS label FROM civica_poc.proposal_detail_atoms a JOIN civica_poc.active_publications ap ON ap.source=a.source AND ap.batch_id=a.batch_id WHERE a.source=$1 AND a.proposal_id=$2 AND a.occurred_at IS NOT NULL AND a.kind IN ('movement','situation','agenda_item','vote_effect','resulting_norm','body') ORDER BY a.occurred_at`,values);
  const days=atoms.rows.map(row=>String(row.occurred_at).slice(0,10)).filter(Boolean),lastEventDay=days.at(-1)??null;
  const referenceRows=await pool.query("SELECT max(substr(a.occurred_at,1,10)) AS day FROM civica_poc.proposal_detail_atoms a JOIN civica_poc.active_publications ap ON ap.source=a.source AND ap.batch_id=a.batch_id WHERE a.source=$1 AND a.occurred_at IS NOT NULL",[source]);
  const asOf=String(referenceRows.rows[0]?.day??new Date().toISOString().slice(0,10));
  const daysSinceLastEvent=lastEventDay?Math.max(0,Math.floor((Date.parse(`${asOf}T00:00:00Z`)-Date.parse(`${lastEventDay}T00:00:00Z`))/86400000)):null;
  const stage=atoms.rows.some(row=>row.kind==='resulting_norm')?'outcome':atoms.rows.some(row=>row.kind==='vote_effect')?'deliberation':atoms.rows.some(row=>row.kind==='agenda_item')?'agenda':atoms.rows.some(row=>row.kind==='body')?'instruction':null;
  const closed=atoms.rows.some(row=>/arquiv|rejeit|prejudic|norma|retirad/i.test(String(row.label??'')));
  return ok({source,id,principal:String(proposal.rows[0]?.functional_group??'')==='proposicoes_legislativas_principais',stage,lastEventDay,daysSinceLastEvent,eventCount:days.length,closed,asOf});
}
export async function propositionDetail(source:'camara'|'senado',id:string,amendments?:{type?:string|null;page?:number}){const base=await propositions.detail(source,id);return ok(await withRelationGraph(pool,source,id,base,amendments));}
export async function supplierExplorerLegacy(query:any){const year=query.year??new Date().getFullYear(),size=query.pageSize??25;const rows=await finance.supplierExplorer(year,query.search,size,((query.page??1)-1)*size);return ok({items:rows,page:query.page??1,pageSize:size,total:rows.length,hasNextPage:rows.length===size,year});}
export async function supplierNetworkLegacy(id:string,query:any={}){return ok(await finance.supplierNetwork(id,query.year??new Date().getFullYear(),query.limit??25));}
export async function parliamentarianSupplierNetwork(source:string,id:string,query:any={}){const year=query.year??new Date().getFullYear(),limit=query.limit??25;const rows=await pool.query(`SELECT l.supplier_id,s.canonical_name name,count(*)::int records,sum(e.net_cents-e.refund_cents)::bigint value_cents FROM civica_finance_poc.expense_supplier_links l JOIN civica_finance_poc.suppliers s ON s.id=l.supplier_id JOIN civica_finance_poc.expenses e ON e.batch_id=l.batch_id AND e.record_key=l.record_key JOIN civica_finance_poc.active_expense_publications ep ON ep.batch_id=e.batch_id WHERE e.source=$1 AND e.external_id=$2 AND e.year=$3 AND l.match_status='confirmed' GROUP BY l.supplier_id,s.canonical_name ORDER BY value_cents DESC,l.supplier_id LIMIT $4`,[source,id,year,limit]);return ok({year,source,externalId:id,suppliers:rows.rows.map(r=>({id:String(r.supplier_id),name:String(r.name??'Fornecedor sem nome'),valueCents:Number(r.value_cents),records:Number(r.records)}))});}
export async function supplierMarketLegacy(query:any){return ok(await finance.supplierMarket(query.year??new Date().getFullYear(),query.house??'all',query.limit??2000,query.search??'',query.category??''));}
export async function supplierDetailLegacy(query:any){return ok(await finance.supplierDetail(query.id??query.supplierId,query.year));}
export async function expenseComparison(source:string,year:number,filters:any={}){return ok(await finance.expenseComparison(source,year,1000,0));}
export async function expenseYears(source:string){return ok(await finance.expenseYears(source));}
export async function expenseCategoryTotals(source:string,year:number){
  const rows=(await pool.query(`SELECT e.category_code,e.category,sum(e.net_cents-e.refund_cents)::bigint value_cents,count(*)::int n FROM civica.expenses e JOIN civica.active_expense_publications a ON a.source=e.source AND a.batch_id=e.batch_id WHERE e.source=$1 AND e.year=$2 AND e.category_code<>'' GROUP BY e.category_code,e.category ORDER BY value_cents DESC`,[source,year])).rows;
  if(!rows.length)return ok(null);
  const totalCents=rows.reduce((s:number,r:any)=>s+Number(r.value_cents),0);
  return ok({source,year,totalCents,categories:rows.map((r:any)=>({category:String(r.category),valueCents:Number(r.value_cents),records:Number(r.n),share:totalCents>0?Number(r.value_cents)/totalCents:null}))});
}
const mean=(values:number[])=>values.length?values.reduce((a,b)=>a+b,0)/values.length:null;
const distribution=(values:number[])=>{const sorted=[...values].sort((a,b)=>a-b);const q=(p:number)=>{if(!sorted.length)return null;const i=(sorted.length-1)*p,l=Math.floor(i),u=Math.ceil(i);return sorted[l]!+(sorted[u]!-sorted[l]!)*(i-l)};return{count:sorted.length,min:q(0),p10:q(.1),p25:q(.25),median:q(.5),p75:q(.75),p90:q(.9),max:q(1)};};
export async function expenseDetail(source:string,id:string,year:number){
  const rows:any[]=await finance.expenseDetail(source,id,year), profile=await people.detail(source as any,id); if(!profile)return ok(null);
  const {personId:_personId,batchId:_batchId,publishedAt:_publishedAt,partyHistory:_partyHistory,...profileData}=profile as any;
  const batch=(await pool.query('SELECT b.id,b.published_at FROM civica_finance_poc.expense_batches b JOIN civica_finance_poc.active_expense_publications a ON a.batch_id=b.id WHERE a.source=$1 AND a.year=$2 LIMIT 1',[source,year])).rows[0];
  if(!batch)return ok({source,year,profile:profileData,party:profile.party??null,totalCents:null,categories:[],months:[],suppliers:[],topSupplier:null,benchmarks:null,highlights:[],coverage:{availability:'unavailable',source,period:{from:`${year}-01-01`,to:`${year}-12-31`,grain:'year'},batchId:null,note:'NÃ£o hÃ¡ lote anual de cota publicado para esta Casa.',sampleSize:0},origin:{batchId:null,publishedAt:null}});
  const net=(r:any)=>Number(r.netCents??r.net_cents??0)-Number(r.refundCents??r.refund_cents??0);
  const mapped=rows.map(r=>({source:r.source,externalId:String(r.external_id),year:Number(r.year),month:Number(r.month),recordKey:String(r.record_key),categoryCode:String(r.category_code),category:String(r.category),supplier:r.supplier==null?null:String(r.supplier),supplierDocument:r.supplier_document==null?null:String(r.supplier_document),documentNumber:r.document_number==null?null:String(r.document_number),documentId:r.document_id==null?null:String(r.document_id),documentUrl:r.document_url==null?null:String(r.document_url),issuedAt:r.issued_at==null?null:String(r.issued_at),grossCents:r.gross_cents==null?null:Number(r.gross_cents),deductionCents:Number(r.deduction_cents??0),netCents:Number(r.net_cents??0),refundCents:Number(r.refund_cents??0),installment:r.installment==null?null:Number(r.installment),detail:r.detail==null?null:String(r.detail),rawId:String(r.raw_id)}));
  const totalCents=mapped.reduce((s,r)=>s+net(r),0), grouped=(key:(r:any)=>string,label:(r:any)=>string)=>{const m=new Map<string,{label:string;valueCents:number;records:number}>();for(const r of mapped){const k=key(r),v=m.get(k)??{label:label(r),valueCents:0,records:0};v.valueCents+=net(r);v.records++;m.set(k,v);}return [...m.values()].map(v=>({...v,share:totalCents>0?v.valueCents/totalCents:null})).sort((a,b)=>b.valueCents-a.valueCents||a.label.localeCompare(b.label,'pt-BR'));};
  const categories=grouped(r=>r.categoryCode||r.category,r=>r.category);const supplierGroups=new Map<string,{label:string;document:string|null;valueCents:number;records:number}>();for(const r of mapped){const key=`${r.supplierDocument??''}:${r.supplier??''}`,item=supplierGroups.get(key)??{label:r.supplier??'Fornecedor nÃ£o informado',document:r.supplierDocument??null,valueCents:0,records:0};item.valueCents+=net(r);item.records++;supplierGroups.set(key,item);}const supplierRows=[...supplierGroups.values()].map(item=>({...item,share:totalCents>0?item.valueCents/totalCents:null})).sort((a,b)=>b.valueCents-a.valueCents||a.label.localeCompare(b.label,'pt-BR'));
  const monthMap=new Map<number,number>();for(const r of mapped)monthMap.set(r.month,(monthMap.get(r.month)??0)+net(r));
  const allRows=(await pool.query('SELECT e.external_id,e.month,sum(e.net_cents-e.refund_cents)::bigint value FROM civica_finance_poc.expenses e JOIN civica_finance_poc.active_expense_publications a ON a.batch_id=e.batch_id AND a.source=e.source AND a.year=e.year WHERE e.batch_id=$1 GROUP BY e.external_id,e.month',[batch.id])).rows;
  const observed=new Set(allRows.map(r=>Number(r.month))), lastMonth=Math.max(...observed,0), profiles=new Map((await pool.query('SELECT p.external_id,p.payload FROM civica_people_poc.profiles p JOIN civica_finance_poc.active_profile_publications a ON a.source=p.source AND a.external_id=p.external_id AND a.batch_id=p.batch_id WHERE a.source=$1',[source])).rows.map(r=>[String(r.external_id),typeof r.payload==='string'?JSON.parse(r.payload):r.payload]));
  const cutoff=`${year}-${String(lastMonth).padStart(2,'0')}-28`, party=Array.isArray(profile.partyHistory)?(profile.partyHistory.find((item:any)=>String(item.start??'').slice(0,10)<=cutoff&&(!item.end||String(item.end).slice(0,10)>=cutoff))?.party??profile.party):profile.party;
  const monthlyGroups=new Map<number,{party:number[];state:number[]}>();for(const row of allRows){const person:any=profiles.get(String(row.external_id));if(!person)continue;const g=monthlyGroups.get(Number(row.month))??{party:[],state:[]},value=Number(row.value),atParty=Array.isArray(person.parties)?(person.parties.find((item:any)=>String(item.start??'').slice(0,10)<=cutoff&&(!item.end||String(item.end).slice(0,10)>=cutoff))?.party??person.party):person.party;if(atParty===party)g.party.push(value);if(person.uf===profile.uf)g.state.push(value);monthlyGroups.set(Number(row.month),g);}
  const months=Array.from({length:12},(_,i)=>{const month=i+1,covered=observed.has(month),g=monthlyGroups.get(month);return{month,valueCents:covered?(monthMap.get(month)??0):null,partyMeanCents:covered&&g?mean(g.party):null,stateMeanCents:covered&&g?mean(g.state):null};});
  const totals=new Map<string,number>();for(const row of allRows)totals.set(String(row.external_id),(totals.get(String(row.external_id))??0)+Number(row.value));const universe=[...totals].map(([personId,valueCents])=>({id:personId,valueCents,profile:profiles.get(personId)})).filter(item=>item.profile).sort((a,b)=>b.valueCents-a.valueCents||a.id.localeCompare(b.id));const own=universe.find(item=>item.id===id),rank=own?universe.indexOf(own)+1:null,stats=(values:number[])=>({meanCents:mean(values),distribution:distribution(values),sampleSize:values.length}),houseValues=universe.map(item=>item.valueCents),partyValues=universe.filter(item=>{const p:any=item.profile;const at=Array.isArray(p.parties)?(p.parties.find((x:any)=>String(x.start??'').slice(0,10)<=cutoff&&(!x.end||String(x.end).slice(0,10)>=cutoff))?.party??p.party):p.party;return at===party}).map(item=>item.valueCents),stateValues=universe.filter(item=>(item.profile as any)?.uf===profile.uf).map(item=>item.valueCents),house=stats(houseValues),benchmarks={party:{label:party??'',...stats(partyValues)},state:{label:profile.uf??null,...stats(stateValues)},house:{label:source==='senado'?'Senado':'CÃ¢mara',...house},rank,universe:universe.length,percentile:rank!==null&&universe.length>1?100*(universe.length-rank)/(universe.length-1):rank===1?100:null,medianDifference:house.distribution.median&&own?(own.valueCents-house.distribution.median)/house.distribution.median:null};
  const coveredValues=months.flatMap(month=>month.valueCents===null?[]:[month.valueCents]),average=mean(coveredValues),peak=months.filter(month=>month.valueCents!==null).sort((a,b)=>b.valueCents!-a.valueCents!)[0]??null,highlights:string[]=[];if(categories[0]?.share!==null&&categories[0]!.share>=.25)highlights.push(`${(categories[0]!.share!*100).toLocaleString('pt-BR',{maximumFractionDigits:1})}% dos gastos identificados estÃ£o em ${categories[0]!.label}.`);if(supplierRows[0]&&supplierRows[0].share!==null&&supplierRows[0].share>=.15)highlights.push(`${supplierRows[0].label} representa ${(supplierRows[0].share!*100).toLocaleString('pt-BR',{maximumFractionDigits:1})}% do total identificado.`);if(peak&&average&&peak.valueCents!>=average*1.5)highlights.push(`O mÃªs ${peak.month} teve gasto ${(peak.valueCents!/average).toLocaleString('pt-BR',{maximumFractionDigits:1})}Ã— acima da mÃ©dia mensal do parlamentar.`);if(rank!==null)highlights.push(`PosiÃ§Ã£o ${rank} de ${universe.length} na Casa, no mesmo perÃ­odo observado.`);
  return ok({source,year,profile:profileData,party:party??null,totalCents,categories,suppliers:supplierRows,topSupplier:supplierRows[0]??null,months,benchmarks,highlights,coverage:{availability:mapped.length?'available':'partial',source,period:{from:lastMonth?`${year}-01-01`:null,to:lastMonth?`${year}-${String(lastMonth).padStart(2,'0')}-28`:null,grain:'month'},batchId:String(batch.id),note:'Cota lÃ­quida identificada no lote ativo; estornos sÃ£o preservados e nÃ£o representa o custo total do mandato.',sampleSize:mapped.length},origin:{batchId:String(batch.id),publishedAt:String(batch.published_at)}});
}

export interface VoteMatchQuestion {
  deliberationId: string; source: 'senado' | 'camara'; proposalLabel: string; pauta: string;
  description: string; date: string; result: string | null; officialUrl: string | null; recordedVotes: number;
}
export interface VoteMatchPerson { externalId: string; name: string; party: string; uf: string; portraitUrl: string | null; votes: Array<'sim' | 'nao' | 'abstencao' | 'obstrucao' | null> }
export interface VoteMatchDataset { source: 'senado' | 'camara'; questions: VoteMatchQuestion[]; people: VoteMatchPerson[] }
/**
 * "Qual parlamentar vota como você?" (widget em /legislativo). Busca, para a curadoria editorial de
 * `CURATED_VOTES` (não o universo completo de votações), os votos individuais REAIS de cada parlamentar
 * da Casa nessas deliberações — normalizados por `directionalVote` (@senadotracker/db), a mesma regra
 * semântica usada em `/comparar`. Ausência/licença/"votou"/"secreto" não têm direção e viram `null`
 * (nunca contam a favor nem contra no motor de concordância, que roda no client).
 *
 * `deliberations`/`votes` guardam várias linhas históricas por (source, external_id) — uma por lote
 * reprocessado — então a resolução do lote certo por deliberação usa sempre o que está marcado ATIVO
 * para o ANO daquela deliberação em `active_legislative` (mesmo padrão de `parties()` acima), nunca
 * "o lote mais recente de qualquer ano": uma curadoria pode legitimamente misturar deliberações de anos
 * diferentes (aqui, 2025 e 2026 no Senado), e cada uma usa o lote ativo do seu próprio ano.
 */
export async function voteMatchDataset(source: Source): Promise<Available<VoteMatchDataset>> {
  const curated = CURATED_VOTES[source as 'senado' | 'camara'] ?? [];
  const ids = curated.map(c => c.deliberationId);
  if (!ids.length) return ok({ source: source as 'senado' | 'camara', questions: [], people: [] });

  const delibRows = (await pool.query(
    `SELECT d.external_id, d.batch_id, d.date, d.payload FROM civica_votes_presence_poc.deliberations d
       JOIN civica_votes_presence_poc.active_legislative a ON a.source=d.source AND a.batch_id=d.batch_id AND a.year=d.year
     WHERE d.source=$1 AND d.external_id=ANY($2::text[])`,
    [source, ids],
  )).rows;
  const delibByExternalId = new Map<string, any>(delibRows.map((r: any) => [String(r.external_id), r]));
  const batchIds = [...new Set(delibRows.map((r: any) => String(r.batch_id)))];

  const voteRows = batchIds.length ? (await pool.query(
    `SELECT v.batch_id, v.deliberation_id, v.external_id AS person_id, v.payload->>'vote' AS vote
       FROM civica_votes_presence_poc.votes v
      WHERE v.source=$1 AND v.batch_id=ANY($2::text[]) AND v.deliberation_id=ANY($3::text[])`,
    [source, batchIds, ids],
  )).rows : [];

  const recordedCount = new Map<string, number>();
  const votesByPerson = new Map<string, Map<string, string | null>>();
  for (const v of voteRows) {
    const delibId = String(v.deliberation_id);
    const resolved = delibByExternalId.get(delibId);
    if (!resolved || String(resolved.batch_id) !== String(v.batch_id)) continue; // só o lote ativo resolvido acima, nunca um lote histórico que calhou de casar o IN
    const dv = directionalVote(source, v.vote);
    if (dv) recordedCount.set(delibId, (recordedCount.get(delibId) ?? 0) + 1);
    const personId = String(v.person_id);
    let m = votesByPerson.get(personId); if (!m) { m = new Map(); votesByPerson.set(personId, m); }
    m.set(delibId, dv);
  }

  const profileRows = (await pool.query(
    `SELECT external_id, name, uf, party, payload->>'photoUrl' AS photo_url FROM civica_people_poc.profiles WHERE source=$1`,
    [source],
  )).rows;

  const questions: VoteMatchQuestion[] = curated.map(c => {
    const d = delibByExternalId.get(c.deliberationId); const payload = d?.payload ?? {};
    return { deliberationId: c.deliberationId, source: source as 'senado' | 'camara', proposalLabel: c.proposalLabel, pauta: c.pauta,
      description: String(payload.description ?? ''), date: d ? String(d.date) : '', result: payload.result ?? null, officialUrl: payload.officialUrl ?? null,
      recordedVotes: recordedCount.get(c.deliberationId) ?? 0 };
  });
  const people: VoteMatchPerson[] = profileRows.map((p: any) => {
    const m = votesByPerson.get(String(p.external_id));
    return { externalId: String(p.external_id), name: String(p.name), party: String(p.party ?? 'S/Partido'), uf: String(p.uf ?? ''), portraitUrl: p.photo_url ?? null,
      votes: ids.map(id => (m?.get(id) ?? null) as VoteMatchPerson['votes'][number]) };
  });
  return ok({ source: source as 'senado' | 'camara', questions, people });
}

export { parliamentarianPix } from './data-postgres-pix.ts';
export { personComparisonSetup, houseMetricSummary, voteAxis, commissionAgenda, commissionDetail, commissionDirectory, commissionOverview } from './data-postgres-wave2.ts';
export { supplierRadar, supplierExplorer, supplierExplorerFacets, supplierNetwork, supplierGlobalDetail, supplierGlobalStory, supplierMarket, congressSupplierOverview, congressSupplierCategoryMix, supplierDetail } from './data-postgres-wave3.ts';
export { legislativeOverview, houseListing, partyLanding, partyDetail, stateRepresentation, rankings, rankingsDashboard, patrimonyRanking, homeOverview, comparisonDashboard, partyComparison, statesComparison, homeHighlights, cabinetCompetenceBenchmark } from './data-postgres-wave4.ts';







