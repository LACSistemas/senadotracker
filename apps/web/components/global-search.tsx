'use client';
import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Building2, Flag, GitCompareArrows, Scale, Search, Users, X } from 'lucide-react';
import { OfficialPortrait } from '@/components/app-image';
import { cn } from '@/lib/utils';
import type { SearchHit } from '@/lib/search';

type Status='idle'|'loading'|'done'|'error';
const RECENTS_KEY='civica:buscas-recentes';
// Mesmo critério de normalização de `lib/search.ts` (`normalizeQuery`), copiado em vez de importado:
// aquele módulo carrega o pool do Postgres e outros loaders de servidor, e um import de VALOR (não só
// de tipo) aqui empacotaria tudo isso no bundle do cliente.
const normalize=(s:string)=>s.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/\s+/g,' ').trim();
// Ações além de navegação (padrão Linear/Superhuman/Retool): hoje só "comparar" abre um fluxo, não um
// resultado de nome — mas a lista é o lugar certo pra crescer sem tocar no componente de novo.
const ACTIONS:{match:(q:string)=>boolean;hit:SearchHit}[]=[
  {match:q=>q.startsWith('compar'),hit:{kind:'acao',id:'action:comparar',title:'Comparar parlamentares',subtitle:'Ação · abrir o comparador lado a lado',href:'/comparar',photoUrl:null}},
];
// Reordenação estável: o melhor casamento (nome exato > prefixo > substring) sobe pro topo, sem
// reordenar o resto — preserva o agrupamento por categoria que `searchAll` já devolve.
function rankHits(hits:SearchHit[],term:string):SearchHit[]{
  if(hits.length<2)return hits;
  const nq=normalize(term);
  const score=(hit:SearchHit)=>{const nt=normalize(hit.title);return nt===nq?3:nt.startsWith(nq)?2:nt.includes(nq)?1:0};
  let bestIndex=0,bestScore=-1;
  hits.forEach((hit,index)=>{const s=score(hit);if(s>bestScore){bestScore=s;bestIndex=index}});
  if(bestIndex===0)return hits;
  return [hits[bestIndex]!,...hits.slice(0,bestIndex),...hits.slice(bestIndex+1)];
}

// Paleta de busca (/ ou ⌘K): senadores, deputados e partidos enquanto digita. `<dialog>` nativo dá foco preso e Esc.
export function GlobalSearch({variant='header'}:{variant?:'header'|'hero'}){
  const router=useRouter(),dialog=useRef<HTMLDialogElement>(null),input=useRef<HTMLInputElement>(null),listId=useId();
  const [q,setQ]=useState(''),[hits,setHits]=useState<SearchHit[]>([]),[status,setStatus]=useState<Status>('idle'),[active,setActive]=useState(0);
  const [recents,setRecents]=useState<SearchHit[]>([]);
  // Foco síncrono (não requestAnimationFrame): showModal() já promove o <dialog> ao top layer na
  // mesma tarefa, então focar o input aqui acontece antes que o navegador processe qualquer tecla
  // digitada logo após o clique — sem essa sincronia, quem digita rápido tinha as primeiras teclas
  // engolidas pelo botão-gatilho (que ainda está focado) e o campo real nunca saía do placeholder.
  const open=useCallback(()=>{dialog.current?.showModal();input.current?.focus();queueMicrotask(()=>{if(document.activeElement!==input.current)input.current?.focus()})},[]);
  const close=useCallback(()=>dialog.current?.close(),[]);

  useEffect(()=>{try{const raw=localStorage.getItem(RECENTS_KEY);if(raw)setRecents(JSON.parse(raw))}catch{/* localStorage indisponível */}},[]);
  const remember=useCallback((hit:SearchHit)=>{
    try{
      const next=[hit,...recents.filter(item=>item.id!==hit.id)].slice(0,5);
      setRecents(next);localStorage.setItem(RECENTS_KEY,JSON.stringify(next));
    }catch{/* localStorage indisponível */}
  },[recents]);

  useEffect(()=>{
    const onKey=(event:KeyboardEvent)=>{
      const target=event.target as HTMLElement|null,typing=target&&(target.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
      if((event.key==='k'&&(event.metaKey||event.ctrlKey))||(event.key==='/'&&!typing&&!event.metaKey&&!event.ctrlKey)){event.preventDefault();open()}
    };
    window.addEventListener('keydown',onKey);return()=>window.removeEventListener('keydown',onKey);
  },[open]);

  useEffect(()=>{
    const term=q.trim();
    if(term.length<2){setHits([]);setStatus('idle');setActive(0);return}
    setStatus('loading');
    const controller=new AbortController(),timer=setTimeout(async()=>{
      try{
        const response=await fetch(`/api/busca?q=${encodeURIComponent(term)}`,{signal:controller.signal});
        if(!response.ok)throw new Error('http');
        const body=await response.json() as {hits:SearchHit[]};
        setHits(rankHits(body.hits,term));setActive(0);setStatus('done');
      }catch(error){if((error as Error).name!=='AbortError')setStatus('error')}
    },120);
    return()=>{clearTimeout(timer);controller.abort()};
  },[q]);

  // Ações (ex. "comparar") são instantâneas, sem round-trip à API — entram na frente de qualquer
  // resultado de busca, sempre que o texto digitado casar.
  const actionHits=useMemo(()=>{const term=normalize(q.trim());return term.length>1?ACTIONS.filter(a=>a.match(term)).map(a=>a.hit):[]},[q]);
  const results=status==='idle'?recents:[...actionHits,...hits];
  const go=(hit:SearchHit|undefined)=>{if(!hit)return;if(hit.kind!=='acao')remember(hit);close();router.push(hit.href)};
  const onKeyDown=(event:React.KeyboardEvent)=>{
    if(event.key==='ArrowDown'){event.preventDefault();setActive(index=>Math.min(index+1,results.length-1))}
    else if(event.key==='ArrowUp'){event.preventDefault();setActive(index=>Math.max(index-1,0))}
    else if(event.key==='Enter'){event.preventDefault();go(results[active])}
  };
  const optionId=(index:number)=>`${listId}-o${index}`;
  const KIND_ICON={partido:Users,estado:Flag,municipio:Building2,tribunal:Scale,acao:GitCompareArrows} as const;

  const trigger=variant==='hero'
    ?<button type="button" onClick={open} className="focus-ring card-elevated flex min-h-14 w-full max-w-2xl items-center gap-3 rounded-full border bg-card px-5 text-left text-base text-muted-foreground"><Search size={20} aria-hidden="true"/><span className="flex-1">Busque uma cidade, estado, parlamentar, partido ou tribunal</span><kbd className="hidden rounded-md border px-2 py-0.5 text-xs sm:inline">/</kbd></button>
    :<button type="button" onClick={open} aria-label="Buscar cidade, estado, parlamentar, partido ou tribunal (atalho: barra /)" className="focus-ring flex min-h-11 items-center gap-2 rounded-full border bg-background px-3 text-sm text-muted-foreground md:min-w-56"><Search size={17} aria-hidden="true"/><span className="hidden flex-1 text-left md:inline">Buscar…</span><kbd className="hidden rounded-md border px-1.5 text-xs md:inline">/</kbd></button>;

  return <>
    {trigger}
    <dialog ref={dialog} aria-label="Busca" onClose={()=>{setQ('');setHits([]);setStatus('idle')}} onClick={event=>{if(event.target===dialog.current)close()}} className="m-0 mx-auto mt-0 h-dvh max-h-none w-full max-w-none bg-transparent p-0 backdrop:bg-black/50 sm:mt-[10vh] sm:h-auto sm:max-w-xl">
      <div className="flex h-full flex-col bg-card text-foreground sm:max-h-[75vh] sm:rounded-2xl sm:border sm:shadow-2xl">
        <div className="flex items-center gap-2 border-b p-3">
          <Search size={18} aria-hidden="true" className="ml-1 text-muted-foreground"/>
          <input ref={input} value={q} onChange={event=>setQ(event.target.value)} onKeyDown={onKeyDown} role="combobox" aria-expanded={results.length>0} aria-controls={listId} aria-activedescendant={results.length?optionId(active):undefined} aria-autocomplete="list" autoComplete="off" spellCheck={false} placeholder="Busque uma cidade, estado, parlamentar, partido ou tribunal" aria-label="Buscar cidade, estado, parlamentar, partido ou tribunal" className="min-h-11 flex-1 bg-transparent text-base outline-none"/>
          <button type="button" onClick={close} className="focus-ring grid size-11 place-items-center rounded-full hover:bg-muted" aria-label="Fechar busca (Esc)"><X size={18} aria-hidden="true"/></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-2" aria-live="polite">
          {status==='idle'&&!recents.length&&<p className="p-4 text-sm text-muted-foreground">Digite uma cidade, estado, nome, partido ou tribunal. Use ↑ ↓ para escolher e Enter para abrir.</p>}
          {status==='idle'&&recents.length>0&&<p className="px-3 pt-2 text-[0.65rem] font-bold uppercase tracking-wide text-muted-foreground">Buscas recentes</p>}
          {status==='loading'&&!results.length&&<div aria-hidden="true" className="space-y-2 p-2">{[0,1,2].map(i=><div key={i} className="h-12 animate-pulse rounded-xl bg-muted"/>)}</div>}
          {status==='loading'&&<span className="sr-only">Buscando…</span>}
          {status==='error'&&<p className="p-4 text-sm text-muted-foreground">A busca está indisponível agora. Tente de novo em instantes ou use a lista de <a className="font-bold text-primary underline" href="/legislativo">Legislativo</a>.</p>}
          {status==='done'&&!results.length&&<p className="p-4 text-sm text-muted-foreground">Nada encontrado para “{q.trim()}”. Tente só o sobrenome ou a sigla do partido.</p>}
          <ul id={listId} role="listbox" aria-label="Resultados">{results.map((hit,index)=><Fragment key={hit.id}>
              {index===actionHits.length&&hits.length>1&&<li aria-hidden="true" className="px-3 pt-2 text-[0.65rem] font-bold uppercase tracking-wide text-muted-foreground">Melhor resultado</li>}
              <li id={optionId(index)} role="option" aria-selected={index===active} onMouseEnter={()=>setActive(index)} onClick={()=>go(hit)} className={cn('flex min-h-14 cursor-pointer items-center gap-3 rounded-xl px-3 py-2',index===active&&'bg-secondary')}>
                <span className="relative size-10 shrink-0 overflow-hidden rounded-full border bg-muted">{hit.kind==='pessoa'?<OfficialPortrait src={hit.photoUrl} name={hit.title} sizes="40px"/>:hit.kind in KIND_ICON?<span className="grid size-full place-items-center text-primary">{(()=>{const Icon=KIND_ICON[hit.kind as keyof typeof KIND_ICON];return <Icon size={17} aria-hidden="true"/>;})()}</span>:<span className="grid size-full place-items-center text-xs font-bold">{hit.title.slice(0,3)}</span>}</span>
                <span className="min-w-0"><strong className="block truncate">{hit.title}</strong><small className="block truncate text-muted-foreground">{hit.subtitle}</small></span>
              </li>
            </Fragment>)}</ul>
        </div>
      </div>
    </dialog>
  </>;
}
