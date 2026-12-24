'use client';
import { useState, type ComponentProps } from 'react';
import Link from 'next/link';

/** Prefetch só sob intenção real (hover ou foco de teclado) — padrão recomendado pelo próprio Next
    (`docs/app/guides/prefetching.md#hover-triggered-prefetch`) pra listas grandes de link (ex. uma
    tabela de 100+ parlamentares), onde o prefetch automático por viewport pediria dado demais de
    uma vez. `prefetch={null}` restaura o comportamento padrão do Next assim que a intenção aparece;
    antes disso fica desligado (`false`), nunca "parcialmente" prefetchado. */
export function HoverPrefetchLink({ onMouseEnter, onFocus, ...props }: ComponentProps<typeof Link>) {
  const [active, setActive] = useState(false);
  return <Link {...props} prefetch={active ? null : false}
    onMouseEnter={event => { setActive(true); onMouseEnter?.(event); }}
    onFocus={event => { setActive(true); onFocus?.(event); }} />;
}
