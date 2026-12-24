/** Aurora (IA do Cívica) — log de uso/custo por chamada à OpenAI. Sem conteúdo de mensagem: por
 * decisão de não reter histórico de conversa (ver conversa.md), só metadados de tokens e custo. */
export const AURORA_DDL_V1 = `
CREATE TABLE IF NOT EXISTS civica_aurora.usage (
  id bigserial PRIMARY KEY,
  admin_email text NOT NULL,
  model text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('chat','embedding','classifier')),
  prompt_tokens integer NOT NULL CHECK (prompt_tokens >= 0),
  completion_tokens integer NOT NULL DEFAULT 0 CHECK (completion_tokens >= 0),
  cached_tokens integer NOT NULL DEFAULT 0 CHECK (cached_tokens >= 0),
  cost_usd numeric(10,6),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS usage_admin_created_idx ON civica_aurora.usage (admin_email, created_at);
CREATE INDEX IF NOT EXISTS usage_created_idx ON civica_aurora.usage (created_at);
`;
