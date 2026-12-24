'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';

export interface ScrollyStep { id: string; title: string; text: ReactNode }

/** "Scrollytelling" com gráfico fixo (padrão The Pudding/NYT): o gráfico certo do passo ativo fica
 * grudado ao lado enquanto o texto rola — cada `charts[i]` já vem pronto do servidor (nunca uma
 * função: evita o erro de RSC de passar função para Client Component), e só a troca de qual camada
 * fica visível (crossfade por opacidade) acontece aqui. Detecção do passo ativo via
 * IntersectionObserver com uma faixa central de 10% — a mesma técnica já usada no resto do site
 * (scrollspy, Reveal), mais robusta entre navegadores que `animation-timeline` nativo. */
export function ScrollyChart({ steps, charts }: { steps: ScrollyStep[]; charts: ReactNode[] }) {
  const [active, setActive] = useState(0);
  const stepRefs = useRef<Array<HTMLDivElement | null>>([]);

  useEffect(() => {
    const observers = steps.map((_, index) => {
      const el = stepRefs.current[index];
      if (!el) return null;
      const io = new IntersectionObserver(([entry]) => { if (entry?.isIntersecting) setActive(index); }, { rootMargin: '-45% 0px -45% 0px' });
      io.observe(el);
      return io;
    });
    return () => observers.forEach(io => io?.disconnect());
  }, [steps]);

  return <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start">
    <div className="order-2 space-y-[30vh] py-[6vh] lg:order-1 lg:py-[20vh]">
      {steps.map((step, index) => <div key={step.id} ref={el => { stepRefs.current[index] = el; }} data-active={active === index} className="scrolly-step rounded-2xl border bg-card p-5">
        <h4 className="text-lg font-bold">{step.title}</h4>
        <div className="mt-2 text-sm leading-6 text-muted-foreground">{step.text}</div>
      </div>)}
    </div>
    <div className="order-1 lg:sticky lg:top-[88px] lg:order-2">
      <div className="scrolly-layers">
        {charts.map((chart, index) => <div key={index} data-active={active === index}>{chart}</div>)}
      </div>
    </div>
  </div>;
}
