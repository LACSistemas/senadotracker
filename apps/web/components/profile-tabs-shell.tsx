'use client';
import { useCallback, useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { OfficialPortrait } from '@/components/app-image';

export type ProfileTab='overview'|'costs'|'activity'|'career';
const ITEMS:Array<[ProfileTab,string,string]>=[['overview','Visão geral',''],['costs','Gastos e equipe','/gastos-equipe'],['activity','Atuação parlamentar','/atuacao-parlamentar'],['career','Carreira política','/carreira-politica']];

const tabOfPath=(pathname:string,root:string):ProfileTab|null=>{
  if(pathname===root||pathname===`${root}/`)return 'overview';
  const hit=ITEMS.find(([,,suffix])=>suffix&&pathname===`${root}${suffix}`);
  return hit?hit[0]:null;
};

// Abas do perfil sem recarregar: o servidor renderiza as quatro seções de uma vez (dados unificados) e o CSS
// (`data-profile-section`) mostra só a ativa. Cada aba continua tendo URL própria (history.pushState), então
// o link é compartilhável, o botão Voltar funciona e, sem JavaScript, a rota correspondente abre a aba certa.
export function ProfileTabsShell({initial,root,children,identity}:{initial:ProfileTab;root:string;children:ReactNode;identity?:{name:string;photoUrl?:string|null}}){
  const [active,setActive]=useState<ProfileTab>(initial),[animate,setAnimate]=useState(false),content=useRef<HTMLDivElement>(null);
  const reduced=()=>typeof window!=='undefined'&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Identidade compacta (foto+nome) que aparece na própria barra de abas quando ela gruda no topo —
  // em vez de uma 2ª barra fixa separada, o que evitaria coordenar duas posições sticky independentes.
  const [showIdentity,setShowIdentity]=useState(false);
  const identitySentinel=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const el=identitySentinel.current;
    if(!el||!identity)return;
    const io=new IntersectionObserver(([entry])=>setShowIdentity(!(entry?.isIntersecting??true)),{rootMargin:'-73px 0px 0px 0px'});
    io.observe(el);
    return()=>io.disconnect();
  },[identity]);

  const show=useCallback((tab:ProfileTab,url:string|null,hash:string)=>{
    setActive(tab);setAnimate(true);
    if(url&&`${location.pathname}${location.search}`!==url.split('#')[0])history.pushState(null,'',url);
    requestAnimationFrame(()=>{
      const target=hash?document.getElementById(hash.slice(1)):null,el=target??content.current;
      el?.scrollIntoView({behavior:reduced()?'auto':'smooth',block:'start'});
    });
  },[]);

  useEffect(()=>{
    const onPop=()=>{const tab=tabOfPath(location.pathname,root);if(tab){setActive(tab);setAnimate(true)}};
    window.addEventListener('popstate',onPop);return()=>window.removeEventListener('popstate',onPop);
  },[root]);

  // A pílula "Faltam N dados" fica no topo (fora das abas) e aponta para a Visão geral.
  useEffect(()=>{
    const onClick=(event:globalThis.MouseEvent)=>{
      const anchor=(event.target as HTMLElement|null)?.closest?.('a[href="#faltam-dados"]');
      if(anchor){setActive('overview');requestAnimationFrame(()=>document.getElementById('faltam-dados')?.setAttribute('open',''))}
    };
    document.addEventListener('click',onClick);return()=>document.removeEventListener('click',onClick);
  },[]);

  // Qualquer link interno para outra aba (abas, tiles do crachá) troca a aba em vez de recarregar a página.
  const intercept=(event:MouseEvent<HTMLElement>)=>{
    if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    const anchor=(event.target as HTMLElement).closest('a');
    if(!anchor||anchor.target||anchor.hasAttribute('download'))return;
    const url=new URL(anchor.href,location.href);
    if(url.origin!==location.origin||url.search)return;
    const tab=tabOfPath(url.pathname,root);
    if(!tab)return;
    event.preventDefault();
    show(tab,`${url.pathname}${url.hash}`,url.hash);
  };

  return <div onClick={intercept}>
    {identity&&<div ref={identitySentinel} aria-hidden="true" className="h-px"/>}
    <nav aria-label="Seções do perfil" className="sticky top-[73px] z-20 overflow-x-auto border-b bg-background/95 backdrop-blur">
      <div className="page-shell flex min-w-max items-center gap-1">
        {identity&&showIdentity&&<span className="mini-header-in mr-1 flex shrink-0 items-center gap-2 border-r pr-3"><span className="relative size-7 shrink-0 overflow-hidden rounded-full border bg-muted"><OfficialPortrait src={identity.photoUrl} name={identity.name} sizes="28px"/></span><strong className="max-w-[9rem] truncate text-sm">{identity.name}</strong></span>}
        {ITEMS.map(([key,label,suffix])=>
        <a key={key} href={`${root}${suffix}`} aria-current={active===key?'page':undefined} className="focus-ring border-b-2 border-transparent px-4 py-3 text-sm font-semibold text-muted-foreground no-underline aria-[current=page]:border-primary aria-[current=page]:text-primary">{label}</a>)}
      </div>
    </nav>
    <div className="page-shell pb-10 pt-6">
      <div ref={content} data-profile-section={active} data-animate={animate} className="profile-section-content min-w-0 scroll-mt-24 space-y-16">{children}</div>
    </div>
  </div>;
}
