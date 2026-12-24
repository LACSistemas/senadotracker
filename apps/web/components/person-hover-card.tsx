'use client';
import { useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { HoverPrefetchLink } from '@/components/hover-prefetch-link';
import { OfficialPortrait } from '@/components/app-image';

const CARD_WIDTH = 256;

/** Preview ao passar o mouse/focar (Wikipedia page-preview / "peek" do Linear) — mesmos dados que a
    própria linha da tabela já recebeu (foto, partido, UF, situação), nenhuma consulta nova. Portal
    pra `document.body`: dentro de `StickyTable` cada coluna fixa cria seu próprio contexto de
    empilhamento, e um popover `position:absolute` comum ficava pintado atrás da coluna seguinte. */
export function PersonHoverCard({ href, name, photoUrl, role, party, uf, situation, children, className }: { href: string; name: string; photoUrl: string | null; role: string; party: string; uf: string; situation?: string | null; children: ReactNode; className?: string }) {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const linkRef = useRef<HTMLAnchorElement>(null);

  const show = () => {
    const rect = linkRef.current?.getBoundingClientRect();
    if (!rect) return;
    const left = Math.min(Math.max(8, rect.left + window.scrollX), window.innerWidth + window.scrollX - CARD_WIDTH - 8);
    setPos({ top: rect.bottom + window.scrollY + 8, left });
  };
  const hide = () => setPos(null);

  return <>
    <HoverPrefetchLink ref={linkRef} href={href} onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide} className={className}>{children}</HoverPrefetchLink>
    {pos && createPortal(
      <span role="tooltip" style={{ position: 'absolute', top: pos.top, left: pos.left, width: CARD_WIDTH }}
        className="prop-fade-in z-50 rounded-xl border bg-card p-3 text-left text-xs font-normal normal-case leading-5 shadow-xl">
        <span className="flex items-center gap-3">
          <span className="relative size-12 shrink-0 overflow-hidden rounded-full bg-muted"><OfficialPortrait src={photoUrl} name={name} sizes="48px" /></span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-bold text-foreground">{name}</span>
            <span className="block text-muted-foreground">{role} · {party}-{uf}</span>
          </span>
        </span>
        {situation && <span className="mt-2 block text-muted-foreground">{situation}</span>}
      </span>,
      document.body,
    )}
  </>;
}
