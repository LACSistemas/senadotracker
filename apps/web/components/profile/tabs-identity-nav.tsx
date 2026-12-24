'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { OfficialPortrait } from '@/components/app-image';

/** Barra de abas sticky do perfil estadual, com a mesma mecânica de "identidade aparece ao
 * grudar no topo" do ProfileTabsShell federal — uma única barra sticky, não duas coordenadas. */
export function TabsIdentityNav({ tabs, active, identity }: {
  tabs: ReadonlyArray<readonly [string, string, string]>;
  active: string;
  identity: { name: string; photoUrl?: string | null };
}) {
  const [showIdentity, setShowIdentity] = useState(false);
  const sentinel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => setShowIdentity(!(entry?.isIntersecting ?? true)), { rootMargin: '-73px 0px 0px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return <>
    <div ref={sentinel} aria-hidden="true" className="h-px" />
    <nav aria-label="Seções do perfil" className="sticky top-[73px] z-20 overflow-x-auto border-b bg-background/95 backdrop-blur">
      <div className="page-shell flex min-w-max items-center gap-1">
        {showIdentity && <span className="mini-header-in mr-1 flex shrink-0 items-center gap-2 border-r pr-3">
          <span className="relative size-7 shrink-0 overflow-hidden rounded-full border bg-muted"><OfficialPortrait src={identity.photoUrl} name={identity.name} sizes="28px" /></span>
          <strong className="max-w-[9rem] truncate text-sm">{identity.name}</strong>
        </span>}
        {tabs.map(([key, label, href]) => <Link key={key} href={href} aria-current={active === key ? 'page' : undefined} className="focus-ring border-b-2 border-transparent px-4 py-3 text-sm font-semibold text-muted-foreground aria-[current=page]:border-primary aria-[current=page]:text-primary">{label}</Link>)}
      </div>
    </nav>
  </>;
}
