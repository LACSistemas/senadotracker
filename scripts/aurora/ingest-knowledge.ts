import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import OpenAI from 'openai';
import { openPool } from '../exec/db.ts';
import { GLOSSARIO } from '../../apps/web/lib/glossario.ts';
import { calculateCostUsd, type AuroraUsage } from '../../apps/web/lib/aurora/pricing.ts';

// Corpus pequeno de propósito (metodologia + fontes + glossário + institucional): um arquivo/termo
// = um chunk, sem sub-divisão por cabeçalho -- o maior arquivo de docs/methodology ou docs/sources
// tem ~6KB, bem dentro do limite da API de embeddings e do orçamento de caracteres das tools da
// Aurora (ver boundedJson em apps/web/lib/aurora/tools.ts).
const EMBEDDING_MODEL = 'text-embedding-3-small';
const METODOLOGIA_HREF = '/metodologia'; // única página pública que cobre metodologia e fontes

interface Doc { sourcePath: string; chunkIndex: number; href: string | null; content: string }

function readMarkdownDir(dir: string): Doc[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.md'))
    .map((f): Doc => ({
      sourcePath: `${dir}/${f}`.replace(/\\/g, '/'),
      chunkIndex: 0,
      href: METODOLOGIA_HREF,
      content: readFileSync(join(dir, f), 'utf8').trim(),
    }));
}

function glossarioDocs(): Doc[] {
  return Object.entries(GLOSSARIO).map(([chave, termo], i): Doc => ({
    sourcePath: `apps/web/lib/glossario.ts#${chave}`,
    chunkIndex: i,
    href: null,
    content: `${termo.termo} (${termo.curto}): ${termo.explicacao}${termo.nota ? ` Nota: ${termo.nota}` : ''}`,
  }));
}

function collectDocs(): Doc[] {
  return [
    ...readMarkdownDir('docs/methodology'),
    ...readMarkdownDir('docs/sources'),
    ...glossarioDocs(),
    { sourcePath: 'docs/aurora/sobre-civica.md', chunkIndex: 0, href: null, content: readFileSync('docs/aurora/sobre-civica.md', 'utf8').trim() },
  ];
}

function sha256(s: string): string {
  return createHash('sha256').update(s, 'utf8').digest('hex');
}

async function main() {
  const pool = openPool(2);
  const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  const docs = collectDocs();
  let created = 0, updated = 0, skipped = 0;
  const usage: AuroraUsage[] = [];

  try {
    for (const doc of docs) {
      const hash = sha256(doc.content);
      const existing = await pool.query(
        'SELECT content_hash FROM civica_aurora.knowledge_chunks WHERE source_path = $1 AND chunk_index = $2',
        [doc.sourcePath, doc.chunkIndex],
      );
      if (existing.rows[0]?.content_hash === hash) { skipped++; continue; }

      const embeddingResponse = await openai.embeddings.create({ model: EMBEDDING_MODEL, input: doc.content });
      const embedding = embeddingResponse.data[0]?.embedding;
      if (!embedding) throw new Error(`embedding vazio para ${doc.sourcePath}`);
      if (embeddingResponse.usage) {
        usage.push({ kind: 'embedding', model: EMBEDDING_MODEL, promptTokens: embeddingResponse.usage.total_tokens, completionTokens: 0, cachedTokens: 0 });
      }

      const result = await pool.query(
        `INSERT INTO civica_aurora.knowledge_chunks (source_path, chunk_index, href, content, content_hash, embedding, embedding_model, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7, now())
         ON CONFLICT (source_path, chunk_index)
         DO UPDATE SET href=$3, content=$4, content_hash=$5, embedding=$6, embedding_model=$7, updated_at=now()
         RETURNING (xmax = 0) AS inserted`,
        [doc.sourcePath, doc.chunkIndex, doc.href, doc.content, hash, embedding, EMBEDDING_MODEL],
      );
      if (result.rows[0]?.inserted) created++; else updated++;
    }

    for (const u of usage) {
      const cost = calculateCostUsd(u);
      await pool.query(
        `INSERT INTO civica_aurora.usage (admin_email, model, kind, prompt_tokens, completion_tokens, cached_tokens, cost_usd)
         VALUES ('ingest-script', $1, $2, $3, $4, $5, $6)`,
        [u.model, u.kind, u.promptTokens, u.completionTokens, u.cachedTokens, cost],
      );
    }

    console.log({ docs: docs.length, created, updated, skipped, embeddingCalls: usage.length });
  } finally {
    await pool.end();
  }
}

await main();
