import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { verifySessionToken, SESSION_COOKIE } from '@/lib/auth/session';
import { runAuroraChat, type AuroraMessage } from '@/lib/aurora/client';
import { logAuroraUsage } from '@/lib/aurora/usage-log';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_MESSAGES = 20;
const MAX_MESSAGE_LENGTH = 4000;

function parseMessages(body: unknown): AuroraMessage[] | null {
  const raw = (body as { messages?: unknown } | null)?.messages;
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_MESSAGES) return null;
  const messages: AuroraMessage[] = [];
  for (const item of raw) {
    const entry = item as { role?: unknown; content?: unknown } | null;
    const role = entry?.role === 'assistant' ? 'assistant' : entry?.role === 'user' ? 'user' : null;
    const content = typeof entry?.content === 'string' ? entry.content.slice(0, MAX_MESSAGE_LENGTH).trim() : null;
    if (!role || !content) return null;
    messages.push({ role, content });
  }
  return messages.at(-1)?.role === 'user' ? messages : null;
}

export async function POST(request: NextRequest) {
  // Este é o limite de segurança de verdade (a página em /admin/aurora também checa a sessão, mas
  // só pra UX de redirecionar) -- chamar a OpenAI custa dinheiro real por requisição.
  const cookieStore = await cookies();
  const session = await verifySessionToken(cookieStore.get(SESSION_COOKIE)?.value);
  if (!session) return NextResponse.json({ error: 'nao_autenticado' }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'corpo_invalido' }, { status: 400 });
  }

  const messages = parseMessages(body);
  if (!messages) return NextResponse.json({ error: 'mensagens_invalidas' }, { status: 400 });

  try {
    const { reply, usage } = await runAuroraChat(messages);
    // Não aguarda a gravação: perder uma linha de custo não deve atrasar nem quebrar a resposta ao
    // usuário. Erro de gravação é só logado, dentro de logAuroraUsage.
    for (const u of usage) void logAuroraUsage(session.email, u);
    return NextResponse.json({ reply });
  } catch (error) {
    console.error('[aurora] falha no chat', error);
    return NextResponse.json({ error: 'falha_ao_responder' }, { status: 502 });
  }
}
