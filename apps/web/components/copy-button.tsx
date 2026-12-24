'use client';
import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useToast } from '@/components/toast';

export function CopyButton({ value, label = 'Copiar', className }: { value: string; label?: string; className?: string }) {
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      toast('Não foi possível copiar', 'error');
      return;
    }
    setCopied(true);
    toast('Copiado para a área de transferência', 'success');
    setTimeout(() => setCopied(false), 1600);
  };
  return <button type="button" onClick={copy} aria-label={copied ? 'Copiado' : label} title={label}
    className={cn('focus-ring inline-flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground', className)}>
    {copied ? <Check size={14} aria-hidden="true" className="text-primary" /> : <Copy size={14} aria-hidden="true" />}
  </button>;
}
