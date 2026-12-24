/** Aurora — conhecimento indexado por embedding (metodologia, fontes, glossário, institucional).
 * Sem extensão pgvector: não está instalada no Postgres do Cívica, e instalar extensão nativa numa
 * base em produção é mudança grande demais pro volume real (dezenas de trechos). O embedding fica
 * como array de float comum e a similaridade é calculada em memória, na aplicação (ver
 * apps/web/lib/aurora/knowledge.ts) -- nesse volume o desempenho é equivalente, sem mexer na
 * instalação do Postgres. */
export const AURORA_DDL_V2 = `
CREATE TABLE IF NOT EXISTS civica_aurora.knowledge_chunks (
  id bigserial PRIMARY KEY,
  source_path text NOT NULL,
  chunk_index integer NOT NULL DEFAULT 0,
  href text,
  content text NOT NULL,
  content_hash text NOT NULL,
  embedding double precision[] NOT NULL CHECK (array_length(embedding, 1) > 0),
  embedding_model text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source_path, chunk_index)
);
CREATE INDEX IF NOT EXISTS knowledge_chunks_source_idx ON civica_aurora.knowledge_chunks (source_path);
`;
