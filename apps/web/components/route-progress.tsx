'use client';
import { Suspense, useEffect, useRef, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';

function isSameOriginInternalLink(anchor: HTMLAnchorElement) {
  if (anchor.target === '_blank' || anchor.hasAttribute('download')) return false;
  if (anchor.origin !== window.location.origin) return false;
  return anchor.href !== window.location.href;
}

function RouteProgressInner() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [state, setState] = useState<'idle' | 'loading' | 'done'>('idle');
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const key = `${pathname}?${searchParams.toString()}`;
  const lastKey = useRef(key);

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = (event.target as HTMLElement | null)?.closest('a');
      if (!anchor || !isSameOriginInternalLink(anchor)) return;
      setState('loading');
      if (timeout.current) clearTimeout(timeout.current);
      timeout.current = setTimeout(() => setState('idle'), 4000);
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, []);

  useEffect(() => {
    if (lastKey.current === key) return;
    lastKey.current = key;
    if (timeout.current) clearTimeout(timeout.current);
    setState('done');
    const t = setTimeout(() => setState('idle'), 220);
    return () => clearTimeout(t);
  }, [key]);

  if (state === 'idle') return null;
  return <div aria-hidden="true" className="fixed inset-x-0 top-0 z-50 h-0.5 bg-transparent">
    <div className={`h-full bg-primary transition-[width,opacity] ease-out ${state === 'loading' ? 'w-3/4 duration-[600ms]' : 'w-full opacity-0 duration-200'}`} />
  </div>;
}

export function RouteProgress() {
  return <Suspense fallback={null}><RouteProgressInner /></Suspense>;
}
