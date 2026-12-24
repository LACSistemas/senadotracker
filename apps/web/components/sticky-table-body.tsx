'use client';
import { useRef, type CSSProperties, type ReactNode } from 'react';

export interface StickyBodyCell { node: ReactNode; style?: CSSProperties | undefined; className: string; title?: string | undefined }
export interface StickyBodyRow { key: string; className: string; cells: StickyBodyCell[] }

// Navegação j/k (vim) entre linhas — mesmo padrão de `sortable-table-body.tsx`, mas aqui as células já
// vêm prontas do servidor (`StickyTable` chama `column.render` antes de passar pra baixo), porque este
// componente precisa de 'use client' só pro teclado, e colunas com `render`/`title` como FUNÇÃO não
// podem atravessar a fronteira de Server->Client Component.
export function StickyTableBody({ rows }: { rows: StickyBodyRow[] }) {
  const nodeRefs = useRef(new Map<string, HTMLTableRowElement>());
  const onRowKeyDown = (event: React.KeyboardEvent<HTMLTableRowElement>, index: number) => {
    if (event.key === 'j' || event.key === 'ArrowDown') { event.preventDefault(); const next = rows[index + 1]; if (next) nodeRefs.current.get(next.key)?.focus(); }
    else if (event.key === 'k' || event.key === 'ArrowUp') { event.preventDefault(); const prev = rows[index - 1]; if (prev) nodeRefs.current.get(prev.key)?.focus(); }
    else if (event.key === 'Enter') { const link = event.currentTarget.querySelector('a[href]'); if (link instanceof HTMLAnchorElement) { event.preventDefault(); link.click(); } }
  };
  return <tbody>{rows.map((row, index) => <tr key={row.key} ref={el => { if (el) nodeRefs.current.set(row.key, el); else nodeRefs.current.delete(row.key); }}
    tabIndex={0} onKeyDown={event => onRowKeyDown(event, index)} className={`focus-ring ${row.className}`}>
    {row.cells.map((cell, ci) => <td key={ci} style={cell.style} title={cell.title} className={cell.className}>{cell.node}</td>)}
  </tr>)}</tbody>;
}
