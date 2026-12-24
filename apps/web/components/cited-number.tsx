'use client';
import { useId, useState, type ReactNode } from 'react';
import Link from 'next/link';

// Nota de rodapé ao passar o mouse (estilo Wikipedia) pra números soltos no corpo do texto — hoje a
// fonte/ressalva de um número normalmente só aparece num CoverageBadge de gráfico ou num rodapé de
// seção, longe do número em si. `source` é a ressalva/fonte; `href` (opcional) aponta pra página de
// metodologia com o detalhe completo.
export function CitedNumber({ children, source, href }: { children: ReactNode; source: string; href?: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return <span className="relative inline-block" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
    <button type="button" aria-describedby={id} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} onClick={() => setOpen(v => !v)}
      className="focus-ring cursor-help appearance-none bg-transparent p-0 text-inherit underline decoration-dotted decoration-1 underline-offset-4">
      {children}
    </button>
    {open && <span role="tooltip" id={id} className="prop-fade-in absolute bottom-full left-1/2 z-20 mb-2 w-60 -translate-x-1/2 rounded-xl border bg-card p-3 text-left text-xs font-normal normal-case leading-5 text-muted-foreground shadow-xl">
      {source}
      {href && <Link href={href} className="mt-1.5 block font-semibold text-primary hover:underline">Ver metodologia →</Link>}
    </span>}
  </span>;
}
