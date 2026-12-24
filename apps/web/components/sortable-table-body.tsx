'use client';
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface SortableColumn { key: string; header: ReactNode; align?: 'left' | 'right' | undefined; sortable?: boolean }
export interface SortableRow { key: string; cells: ReactNode[]; sortValues: Array<number | string | null> }

function compare(a: number | string | null, b: number | string | null) {
  if (a === null && b === null) return 0;
  if (a === null) return -1;
  if (b === null) return 1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), 'pt-BR');
}

// Ordenação client-side de linhas já renderizadas no servidor (cells são ReactNode prontos,
// nunca funções — evita o erro de RSC "functions cannot be passed to client components").
// A reordenação anima via FLIP manual: mede a posição antes/depois e anima a diferença.
export function SortableTableBody({ columns, rows, caption }: { columns: SortableColumn[]; rows: SortableRow[]; caption: string }) {
  const [sort, setSort] = useState<{ index: number; dir: 1 | -1 } | null>(null);
  const sorted = useMemo(() => {
    if (!sort) return rows;
    return [...rows].sort((a, b) => compare(a.sortValues[sort.index] ?? null, b.sortValues[sort.index] ?? null) * sort.dir);
  }, [rows, sort]);

  const nodeRefs = useRef(new Map<string, HTMLTableRowElement>());
  const prevRects = useRef(new Map<string, DOMRect>());

  useLayoutEffect(() => {
    const nextRects = new Map<string, DOMRect>();
    nodeRefs.current.forEach((el, key) => {
      const rect = el.getBoundingClientRect();
      nextRects.set(key, rect);
      const prev = prevRects.current.get(key);
      if (prev && prev.top !== rect.top) {
        const dy = prev.top - rect.top;
        el.style.transition = 'none';
        el.style.transform = `translateY(${dy}px)`;
        requestAnimationFrame(() => {
          el.style.transition = 'transform .28s cubic-bezier(.2,.7,.2,1)';
          el.style.transform = '';
        });
      }
    });
    prevRects.current = nextRects;
  }, [sorted]);

  const toggleSort = (index: number) => setSort(current => current?.index === index ? (current.dir === 1 ? { index, dir: -1 } : null) : { index, dir: 1 });

  // Navegação j/k (vim) entre linhas, pra quem prefere não soltar o teclado — Enter ativa o primeiro
  // link da linha (quase toda linha de tabela deste site abre um perfil). Funciona sobre `sorted`
  // (a ordem renderizada agora), não sobre `rows`, senão j/k pularia linha ao reordenar.
  const onRowKeyDown = (event: React.KeyboardEvent<HTMLTableRowElement>, index: number) => {
    if (event.key === 'j' || event.key === 'ArrowDown') { event.preventDefault(); const next = sorted[index + 1]; if (next) nodeRefs.current.get(next.key)?.focus(); }
    else if (event.key === 'k' || event.key === 'ArrowUp') { event.preventDefault(); const prev = sorted[index - 1]; if (prev) nodeRefs.current.get(prev.key)?.focus(); }
    else if (event.key === 'Enter') { const link = event.currentTarget.querySelector('a[href]'); if (link instanceof HTMLAnchorElement) { event.preventDefault(); link.click(); } }
  };

  return <table className="w-full min-w-[680px] text-left text-sm">
    <caption className="sr-only">{caption}</caption>
    <thead className="bg-muted/60"><tr>{columns.map((column, index) => <th key={column.key} scope="col" className={cn('px-4 py-3', column.align === 'right' && 'text-right')}>
      {column.sortable ? <button type="button" onClick={() => toggleSort(index)} className={cn('focus-ring inline-flex items-center gap-1 rounded', column.align === 'right' && 'flex-row-reverse')}>
        {column.header}
        {sort?.index === index ? (sort.dir === 1 ? <ArrowUp size={13} aria-hidden="true" /> : <ArrowDown size={13} aria-hidden="true" />) : <ArrowUpDown size={13} aria-hidden="true" className="text-muted-foreground/50" />}
      </button> : column.header}
    </th>)}</tr></thead>
    <tbody>{sorted.map((row, index) => <tr key={row.key} ref={el => { if (el) nodeRefs.current.set(row.key, el); else nodeRefs.current.delete(row.key); }} tabIndex={0} onKeyDown={event => onRowKeyDown(event, index)} className="focus-ring border-t transition-colors hover:bg-muted/40">
      {row.cells.map((cell, index) => <td key={columns[index]?.key ?? index} className={cn('px-4 py-3 align-top', columns[index]?.align === 'right' && 'text-right')}>{cell}</td>)}
    </tr>)}</tbody>
  </table>;
}
