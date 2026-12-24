'use client';
import { useEffect, useRef, useState } from 'react';
import { Download, ImageIcon } from 'lucide-react';
import type { DataCoverage } from '@senadotracker/domain';
import { cn } from '@/lib/utils';
import { useToast } from '@/components/toast';

const slug = (title: string) => title.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
const cell = (value: string | number | null) => typeof value === 'string' ? `"${value.replace(/"/g, '""')}"` : value ?? '';

// Imagem exportada precisa de cor literal, nunca `var(--x)`: um SVG serializado fora do documento
// (data URL numa <img> isolada) não tem o `:root`/`.dark` que resolve a variável — por isso cada
// atributo fill/stroke/stop-color é trocado pelo valor computado (getComputedStyle resolve o var()
// pro RGB real) ANTES de serializar o clone. Sem isso a imagem saía com tudo preto/transparente.
function literalizeColors(live: Element, clone: Element) {
  const liveNodes = [live, ...Array.from(live.querySelectorAll('*'))];
  const cloneNodes = [clone, ...Array.from(clone.querySelectorAll('*'))];
  liveNodes.forEach((node, index) => {
    const target = cloneNodes[index];
    if (!target) return;
    const computed = getComputedStyle(node);
    if (node.hasAttribute('fill')) target.setAttribute('fill', computed.fill);
    if (node.hasAttribute('stroke')) target.setAttribute('stroke', computed.stroke);
    if (node.hasAttribute('stop-color')) { const resolved = computed.getPropertyValue('stop-color'); if (resolved) target.setAttribute('stop-color', resolved); }
  });
}

async function buildChartImage(svg: SVGSVGElement, title: string, coverageNote: string | undefined, figure: Element): Promise<Blob> {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  literalizeColors(svg, clone);
  const box = svg.viewBox.baseVal, vbW = box?.width || svg.clientWidth || 720, vbH = box?.height || svg.clientHeight || 300;
  clone.setAttribute('width', String(vbW));
  clone.setAttribute('height', String(vbH));
  const svgText = new XMLSerializer().serializeToString(clone);
  const img = new Image();
  const loaded = new Promise<void>((resolve, reject) => { img.onload = () => resolve(); img.onerror = () => reject(new Error('Falha ao carregar o SVG exportado')); });
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`;
  await loaded;

  const cardColor = getComputedStyle(figure).backgroundColor || '#ffffff';
  const foreground = getComputedStyle(document.body).color || '#111111';
  const muted = getComputedStyle(document.body).getPropertyValue('--muted-foreground') || foreground;
  const fontFamily = getComputedStyle(document.body).fontFamily || 'sans-serif';

  const scale = 2, titleBarH = 52, footerH = coverageNote ? 34 : 0;
  const canvas = document.createElement('canvas');
  canvas.width = vbW * scale; canvas.height = (titleBarH + vbH + footerH) * scale;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  ctx.fillStyle = cardColor;
  ctx.fillRect(0, 0, vbW, titleBarH + vbH + footerH);
  ctx.fillStyle = foreground;
  ctx.font = `bold 16px ${fontFamily}`;
  ctx.textBaseline = 'middle';
  ctx.fillText(truncate(ctx, title, vbW - 32), 16, titleBarH / 2);
  ctx.drawImage(img, 0, titleBarH, vbW, vbH);
  if (coverageNote) {
    ctx.fillStyle = muted;
    ctx.font = `11px ${fontFamily}`;
    ctx.fillText(truncate(ctx, coverageNote, vbW - 32), 16, titleBarH + vbH + footerH / 2);
  }
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('toBlob falhou')), 'image/png'));
}

function truncate(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) cut = cut.slice(0, -1);
  return `${cut}…`;
}

// Baixar CSV (estilo Our World in Data: todo gráfico pode virar dado bruto na mão de quem visita) e
// copiar o gráfico como imagem (estilo Datawrapper/Flourish: pronto pra colar num grupo ou post).
// `rows[0]` é o cabeçalho; genérico (não ChartDatum[]) pra servir tanto um gráfico de 1 valor quanto
// uma dispersão com 2 eixos ou uma tabela com várias colunas, sem duplicar a lógica de CSV/Blob.
export function ChartDownloadMenu({ title, rows, coverage }: { title: string; rows: (string | number | null)[][]; coverage?: DataCoverage }) {
  const [open, setOpen] = useState(false);
  const [canExportImage, setCanExportImage] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const { toast } = useToast();

  // Nem todo `Frame`/figura embute um SVG de verdade (ex. uma composição em divs) — checado 1x no
  // mount, pra só oferecer "Copiar imagem" onde ela de fato vai funcionar.
  useEffect(() => {
    setCanExportImage(!!ref.current?.closest('figure')?.querySelector('svg[role="img"]'));
  }, []);

  useEffect(() => {
    if (!open) return;
    const onClick = (event: MouseEvent) => { if (!ref.current?.contains(event.target as Node)) setOpen(false); };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('click', onClick); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const downloadCsv = () => {
    const csv = rows.map(row => row.map(cell).join(',')).join('\n');
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `${slug(title) || 'dados'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setOpen(false);
  };

  const copyImage = async () => {
    setOpen(false);
    const figure = ref.current?.closest('figure');
    // `svg[role="img"]` especificamente: o próprio `figcaption` já tem o ícone decorativo do
    // CoverageBadge (`aria-hidden`, sem role) antes do SVG do gráfico na ordem do DOM — um seletor
    // `svg` puro pegava esse ícone em vez do gráfico de verdade.
    const svg = figure?.querySelector<SVGSVGElement>('svg[role="img"]');
    if (!figure || !svg) { toast('Não foi possível localizar o gráfico', 'error'); return; }
    let blob: Blob;
    try {
      blob = await buildChartImage(svg, title, coverage?.note, figure);
    } catch {
      toast('Não foi possível gerar a imagem', 'error');
      return;
    }
    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        toast('Imagem copiada para a área de transferência', 'success');
        return;
      } catch { /* navegador recusou a cópia direta — cai pro download abaixo, nunca um beco sem saída */ }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `${slug(title) || 'grafico'}.png`;
    a.click();
    URL.revokeObjectURL(url);
    toast('Este navegador não copia imagens direto — a imagem foi baixada', 'success');
  };

  return <div ref={ref} className="relative">
    <button type="button" onClick={() => setOpen(v => !v)} aria-label="Baixar ou compartilhar este gráfico" aria-expanded={open}
      className="focus-ring grid size-7 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
      <Download size={14} aria-hidden="true" />
    </button>
    {open && <div role="menu" className="prop-fade-in absolute right-0 top-full z-10 mt-1 w-48 rounded-xl border bg-card p-1 shadow-xl">
      <button type="button" role="menuitem" onClick={downloadCsv} className="focus-ring w-full rounded-lg px-3 py-2 text-left text-sm font-semibold hover:bg-muted">Baixar CSV</button>
      {canExportImage && <button type="button" role="menuitem" onClick={copyImage} className={cn('focus-ring flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-semibold hover:bg-muted')}><ImageIcon size={14} aria-hidden="true" />Copiar imagem</button>}
    </div>}
  </div>;
}
