'use client';
import Image from 'next/image';
import { useState } from 'react';
import { cn } from '@/lib/utils';

export function InstitutionalImage({src,priority=false,className}:{src:string;priority?:boolean;className?:string}){
  const [failed,setFailed]=useState(false);
  const [loaded,setLoaded]=useState(priority);
  if(failed)return <div aria-hidden="true" className={cn('absolute inset-0 bg-primary',className)}/>;
  return <Image src={src} alt="" fill sizes="(max-width: 768px) 100vw, 1200px" priority={priority} data-loaded={loaded} className={cn('img-fade-in object-cover',className)} onLoad={()=>setLoaded(true)} onError={()=>setFailed(true)}/>;
}

export function OfficialPortrait({src,name,sizes='160px',priority=false,className}:{src:string|null|undefined;name:string;sizes?:string;priority?:boolean;className?:string}){
  const [failed,setFailed]=useState(false);
  const [loaded,setLoaded]=useState(priority);
  if(!src||failed)return <span className="grid size-full place-items-center bg-muted px-2 text-center text-xs text-muted-foreground">Foto indisponível</span>;
  const portraitSrc = /^https?:\/\//i.test(src) ? `/api/portrait?url=${encodeURIComponent(src)}` : src;
  return <Image src={portraitSrc} alt={`Foto oficial de ${name}`} fill sizes={sizes} priority={priority} unoptimized data-loaded={loaded} className={cn('img-fade-in object-cover object-top',className)} onLoad={()=>setLoaded(true)} onError={()=>setFailed(true)}/>;
}
