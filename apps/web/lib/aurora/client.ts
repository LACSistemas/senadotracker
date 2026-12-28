import OpenAI from 'openai';
import { AURORA_SYSTEM_PROMPT } from './system-prompt';
import { AURORA_TOOLS, runAuroraTool } from './tools';
import { classifyScope } from './scope-classifier';
import type { AuroraUsage } from './pricing';

export type { AuroraUsage };
export type AuroraMessage = { role: 'user' | 'assistant'; content: string };
export interface AuroraChatResult { reply: string; usage: AuroraUsage[] }

// Limite de idas e vindas de ferramenta por pergunta. Evita loop infinito se o modelo insistir em
// chamar ferramenta sem nunca fechar com uma resposta de texto.
const MAX_TOOL_ROUNDS = 4;

let client: OpenAI | undefined;
function openaiClient(): OpenAI {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error('OPENAI_API_KEY ausente no ambiente.');
  return (client ??= new OpenAI({ apiKey }));
}

export async function runAuroraChat(history: AuroraMessage[]): Promise<AuroraChatResult> {
  const model = process.env.AURORA_CHAT_MODEL;
  if (!model) throw new Error('AURORA_CHAT_MODEL ausente no ambiente — ver o tier mais barato em developers.openai.com/api/docs/pricing.');
  const openai = openaiClient();
  const usage: AuroraUsage[] = [];

  // Classificador de escopo barato (embedding, não chat): só corta o caso confiante de pergunta
  // obviamente fora do tema, pra não gastar uma chamada de chat inteira (que pode rodar várias
  // idas e vindas de tool call) só pra recusar. Em dúvida, segue pro fluxo normal -- quem decide
  // nesse caso é o system prompt de qualquer jeito.
  const lastUserMessage = [...history].reverse().find((m) => m.role === 'user');
  if (lastUserMessage) {
    const { decision, usage: scopeUsage } = await classifyScope(lastUserMessage.content);
    usage.push(...scopeUsage);
    if (decision === 'out_of_scope') {
      return {
        reply:
          'Isso foge do que o Cívica cobre. Eu só respondo sobre parlamentares, partidos, governo, orçamento, Judiciário e os demais temas que a plataforma rastreia com dado público. Quer perguntar algo dentro disso?',
        usage,
      };
    }
  }

  // Nunca confiar em `system` vindo do client: o prompt real é sempre este, prependido aqui.
  const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
    { role: 'system', content: AURORA_SYSTEM_PROMPT },
    ...history
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .map((m): OpenAI.Chat.Completions.ChatCompletionMessageParam => ({ role: m.role, content: m.content })),
  ];

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const response = await openai.chat.completions.create({
      model,
      messages,
      tools: AURORA_TOOLS,
      tool_choice: 'auto',
      store: false,
      // Modelo com raciocínio embutido: por padrão a Chat Completions ativa `reasoning_effort`, que
      // conflita com `tools` ('400 function tools conflict with the default reasoning_effort',
      // achado real rodando contra a API). 'none' desliga o raciocínio -- a Aurora não precisa dele,
      // o grounding real é feito pelas tool calls. O mesmo erro pede pra omitir `temperature` nesse
      // modelo (usa só os defaults de amostragem dele).
      reasoning_effort: 'none',
    });
    if (response.usage) {
      usage.push({
        kind: 'chat',
        promptTokens: response.usage.prompt_tokens,
        completionTokens: response.usage.completion_tokens,
        cachedTokens: response.usage.prompt_tokens_details?.cached_tokens ?? 0,
        model,
      });
    }

    const message = response.choices[0]?.message;
    if (!message) return { reply: 'A Aurora não recebeu uma resposta válida da OpenAI. Tente de novo.', usage };
    messages.push(message);

    const toolCalls = message.tool_calls;
    if (!toolCalls || toolCalls.length === 0) return { reply: message.content ?? '', usage };

    for (const call of toolCalls) {
      if (call.type !== 'function') {
        messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify({ erro: 'tipo_de_ferramenta_nao_suportado' }) });
        continue;
      }
      // Algumas tools (buscar_conhecimento) chamam a API de embeddings por dentro -- o custo delas
      // entra no mesmo array de uso da conversa, pra não ter uma segunda via de log.
      const { content, usage: toolUsage } = await runAuroraTool(call.function.name, call.function.arguments);
      usage.push(...toolUsage);
      messages.push({ role: 'tool', tool_call_id: call.id, content });
    }
  }

  return {
    reply:
      'Não consegui montar essa resposta com os dados do Cívica -- pode ser que a pergunta precise ser mais específica, ou que o Cívica simplesmente não tenha essa informação ainda. Tente reformular ou perguntar sobre outro dado.',
    usage,
  };
}
