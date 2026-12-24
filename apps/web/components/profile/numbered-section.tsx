import type { ReactNode } from 'react';
import { Reveal } from '@/components/proposicoes/reveal';

/** Seção numerada horizontal (coluna de número+título+descrição à esquerda, conteúdo à direita).
 * O `id` fica no `<h2>` descendente, nunca na tag raiz: o mecanismo de troca de aba em
 * `globals.css` usa seletores `:has(#id)` sobre os filhos diretos de `.profile-section-content`,
 * e `:has()` nunca casa com o próprio elemento que carrega o id — só com descendentes. Botar o id
 * na raiz quebraria a aba correspondente. `Reveal` (já usado em proposições) faz a seção entrar com
 * fade+subida ao rolar até ela — é só a raiz que vira Client Component; `children` continua
 * renderizado no servidor normalmente (passado como prop, não definido dentro de `Reveal`). */
export function NumberedSection({ number, id, title, description, actions, children }: { number: number; id: string; title: string; description?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return <Reveal as="section" className="section-hairline scroll-mt-28 pt-8">
    <div className="grid gap-6 lg:grid-cols-[280px_minmax(0,1fr)] lg:gap-10">
      <div>
        <strong className="display-title block text-5xl tabular-nums text-primary/30">{String(number).padStart(2, '0')}</strong>
        <h2 id={id} tabIndex={-1} className="mt-2 text-2xl font-bold tracking-tight">{title}</h2>
        {description && <p className="mt-2 max-w-sm leading-7 text-muted-foreground">{description}</p>}
        {actions && <div className="mt-4">{actions}</div>}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  </Reveal>;
}
