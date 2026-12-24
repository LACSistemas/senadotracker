'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';

type ChatMessage = { role: 'user' | 'assistant'; content: string };

export function AuroraChat() {
  // Só em memória: sem histórico persistente é decisão do plano (conversa.md), não detalhe
  // esquecido -- recarregar a página apaga a conversa de propósito.
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages, loading]);

  async function send() {
    const content = input.trim();
    if (!content || loading) return;
    const next = [...messages, { role: 'user' as const, content }];
    setMessages(next);
    setInput('');
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/aurora/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ messages: next }),
      });
      const data = (await res.json()) as { reply?: string; error?: string };
      if (!res.ok || typeof data.reply !== 'string') throw new Error(data.error ?? 'falha_ao_responder');
      setMessages((prev) => [...prev, { role: 'assistant', content: data.reply! }]);
    } catch {
      setError('A Aurora não conseguiu responder agora. Tente de novo.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex h-[70vh] flex-col rounded-2xl border bg-card">
      <div className="flex-1 space-y-3 overflow-y-auto p-5">
        {!messages.length && <p className="text-sm text-muted-foreground">Pergunte algo sobre parlamentares, gastos, votos ou os termos do Cívica.</p>}
        {messages.map((m, i) => (
          <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[80%] whitespace-pre-wrap rounded-2xl px-4 py-2 text-sm ${m.role === 'user' ? 'bg-primary text-primary-foreground' : 'bg-muted'}`}>
              {m.content}
            </div>
          </div>
        ))}
        {loading && <p className="text-sm text-muted-foreground">Aurora está pensando…</p>}
        {error && <p className="text-sm text-danger">{error}</p>}
        <div ref={bottomRef} />
      </div>
      <form onSubmit={(e) => { e.preventDefault(); void send(); }} className="flex items-center gap-2 border-t p-3">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Pergunte à Aurora…"
          className="focus-ring h-10 flex-1 rounded-full border bg-background px-4 text-sm"
          disabled={loading}
        />
        <Button type="submit" disabled={loading || !input.trim()}>Enviar</Button>
      </form>
    </div>
  );
}
