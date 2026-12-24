'use client';
import { useEffect } from 'react';
import './globals.css';

// Cobre erros lançados pelo próprio layout raiz (ex. AppHeader/GlobalSearch, que rodam fora da
// árvore que error.tsx consegue capturar) — precisa montar <html><body> porque substitui o layout
// inteiro quando aciona.
export default function GlobalError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <html lang="pt-BR">
      <body>
        <div className="mx-auto flex min-h-screen max-w-xl flex-col items-center justify-center gap-4 px-4 text-center">
          <h1 className="display-title text-2xl">Algo deu errado</h1>
          <p className="text-muted-foreground">O site encontrou um erro inesperado. Tente de novo ou volte para a home.</p>
          <div className="flex gap-3">
            <button type="button" onClick={() => retry()} className="inline-flex h-10 items-center justify-center rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground">Tentar de novo</button>
            <a href="/" className="inline-flex h-10 items-center justify-center rounded-full border border-border bg-background px-5 text-sm font-semibold">Voltar para a home</a>
          </div>
        </div>
      </body>
    </html>
  );
}
