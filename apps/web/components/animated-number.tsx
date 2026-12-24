'use client';
import { useEffect, useRef, useState } from 'react';

/** `kind`, não uma função, porque este componente é renderizado por páginas Server Component — uma
 * função (ex. `moneyCompact.format`) não pode atravessar a fronteira servidor→cliente como prop. O
 * formato é resolvido aqui dentro, no bundle do cliente. */
const moneyCompact = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', notation: 'compact', maximumFractionDigits: 1 });
const FORMATTERS = {
  'currency-compact': (n: number) => moneyCompact.format(n),
  'percent-gdp': (n: number) => `${n.toFixed(1).replace('.', ',')}% do PIB`,
} as const;

/** Conta de 0 até o valor final quando o elemento entra na viewport (uma vez só). O valor final já vem
 * pronto na 1ª renderização (SSR/sem JS mostra o número certo direto); a contagem é só reforço visual. */
export function AnimatedNumber({ value, kind = 'currency-compact', duration = 900 }: { value: number; kind?: keyof typeof FORMATTERS; duration?: number }) {
  const format = FORMATTERS[kind];
  const [display, setDisplay] = useState(value);
  const spanRef = useRef<HTMLSpanElement>(null);
  const played = useRef(false);

  useEffect(() => {
    const el = spanRef.current;
    if (!el || played.current) return;
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const io = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting || played.current) return;
      played.current = true;
      io.disconnect();
      const start = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, (now - start) / duration);
        const eased = 1 - Math.pow(1 - t, 3);
        setDisplay(value * eased);
        if (t < 1) requestAnimationFrame(step);
        else setDisplay(value);
      };
      setDisplay(0);
      requestAnimationFrame(step);
    }, { threshold: 0.4 });
    io.observe(el);
    return () => io.disconnect();
  }, [value, duration]);

  return <span ref={spanRef} className="tabular-nums">{format(display)}</span>;
}
