'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Home, Landmark, MapPinned, Scale, Users } from 'lucide-react';
import { cn } from '@/lib/utils';

const items = [
  ['/', 'Início', Home],
  ['/legislativo', 'Legislativo', Landmark],
  ['/executivo', 'Executivo', Users],
  ['/judiciario', 'Judiciário', Scale],
  ['/estados', 'Estados', MapPinned],
] as const;

export function BottomNav() {
  const pathname = usePathname();
  const active = (href: string) => href === '/' ? pathname === href : pathname.startsWith(href);
  return <nav aria-label="Navegação principal (atalho)" className="fixed inset-x-0 bottom-0 z-40 border-t bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
    <div className="grid grid-cols-5">
      {items.map(([href, label, Icon]) => <Link key={href} href={href} aria-current={active(href) ? 'page' : undefined}
        className="focus-ring flex flex-col items-center gap-0.5 py-2 text-[11px] font-semibold text-muted-foreground aria-[current=page]:text-primary">
        <Icon size={20} aria-hidden="true" />{label}
      </Link>)}
    </div>
  </nav>;
}
