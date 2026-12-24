import OpenAI from 'openai';
import { auroraPool } from './db';
import type { AuroraUsage } from './pricing';

export const EMBEDDING_MODEL = 'text-embedding-3-small';

export interface KnowledgeHit { sourcePath: string; href: string | null; content: string; score: number }
export interface KnowledgeSearchResult { hits: KnowledgeHit[]; usage: AuroraUsage[] }

let client: OpenAI | undefined;
function openaiClient(): OpenAI {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error('OPENAI_API_KEY ausente no ambiente.');
  return (client ??= new OpenAI({ apiKey }));
}

export function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0, normA = 0, normB = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const x = a[i] ?? 0, y = b[i] ?? 0;
    dot += x * y; normA += x * x; normB += y * y;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

interface ChunkRow { source_path: string; href: string | null; content: string; embedding: number[] }

// Corpus é pequeno (dezenas de trechos de metodologia/fontes/glossário) -- carregar tudo e comparar
// em memória é mais simples e tão rápido quanto qualquer índice nesse volume, e evita precisar do
// pgvector (não instalado no Postgres do Cívica; ver conversa.md). Cache curto evita reler a tabela
// inteira a cada pergunta dentro da mesma leva de requisições.
let cache: { expires: number; rows: ChunkRow[] } | undefined;
const CACHE_TTL_MS = 5 * 60_000;

async function loadChunks(): Promise<ChunkRow[]> {
  const now = Date.now();
  if (cache && cache.expires > now) return cache.rows;
  const { rows } = await auroraPool.query<ChunkRow>('SELECT source_path, href, content, embedding FROM civica_aurora.knowledge_chunks');
  cache = { expires: now + CACHE_TTL_MS, rows };
  return rows;
}

export async function searchKnowledge(query: string, topK = 4): Promise<KnowledgeSearchResult> {
  const openai = openaiClient();
  const embeddingResponse = await openai.embeddings.create({ model: EMBEDDING_MODEL, input: query });
  const queryEmbedding = embeddingResponse.data[0]?.embedding ?? [];
  const chunks = await loadChunks();

  const scored = chunks
    .map((c): KnowledgeHit => ({ sourcePath: c.source_path, href: c.href, content: c.content, score: cosineSimilarity(queryEmbedding, c.embedding) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);

  const usage: AuroraUsage[] = embeddingResponse.usage
    ? [{ kind: 'embedding', model: EMBEDDING_MODEL, promptTokens: embeddingResponse.usage.total_tokens, completionTokens: 0, cachedTokens: 0 }]
    : [];

  return { hits: scored, usage };
}
