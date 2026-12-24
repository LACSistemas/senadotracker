'use client';
import { useEffect } from 'react';
import { Button, buttonVariants } from '@/components/ui/button';

export default function Error({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <div className="mx-auto flex min-h-[50vh] max-w-xl flex-col items-center justify-center gap-4 px-4 text-center">
      <h1 className="display-title text-2xl">Algo deu errado</h1>
      <p className="text-muted-foreground">Essa página encontrou um erro inesperado. Tente de novo ou volte para a home.</p>
      <div className="flex gap-3">
        <Button onClick={() => retry()}>Tentar de novo</Button>
        <a href="/" className={buttonVariants({ variant: 'outline' })}>Voltar para a home</a>
      </div>
    </div>
  );
}
