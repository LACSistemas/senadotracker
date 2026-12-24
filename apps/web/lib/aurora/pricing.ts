// Módulo sem dependências de propósito: é importado tanto de dentro do app (client.ts,
// usage-log.ts) quanto direto por scripts/aurora/ingest-knowledge.ts, que roda fora do bundler do
// Next e não resolve o alias `@/` nem "use server"/"use client".

export type AuroraUsageKind = 'chat' | 'embedding' | 'classifier';
export interface AuroraUsage { model: string; kind: AuroraUsageKind; promptTokens: number; completionTokens: number; cachedTokens: number }

export interface ChatModelPricing { inputPerMillion: number; cachedInputPerMillion: number; outputPerMillion: number }

// Mantenha isto atualizado manualmente -- a OpenAI muda preço e lineup de modelo com frequência
// (conferir sempre em developers.openai.com/api/docs/pricing antes de confiar nestes números).
// Modelo ausente daqui = custo fica `null` no log, nunca uma estimativa inventada.
// 'gpt-6-luna' conferido por busca em 2026-12-24 (múltiplas fontes concordando em $0,10/$0,50;
// cache em $0,01) -- não é a página oficial de preços, reconferir se o valor parecer estranho.
export const CHAT_MODEL_PRICING: Record<string, ChatModelPricing> = {
  'gpt-6-luna': { inputPerMillion: 0.10, cachedInputPerMillion: 0.01, outputPerMillion: 0.50 },
};

// USD por milhão de tokens de entrada -- embeddings não têm token de saída nem cache separado.
// 'text-embedding-3-small' conferido na página oficial de preços em 2026-12-24.
export const EMBEDDING_MODEL_PRICING: Record<string, number> = {
  'text-embedding-3-small': 0.02,
};

export function calculateCostUsd(usage: AuroraUsage): number | null {
  // O classificador de escopo (ver scope-classifier.ts) só chama a API de embeddings por baixo --
  // o 'kind' diferente é pra distinguir no painel admin, não porque usa um modelo/preço diferente.
  if (usage.kind === 'embedding' || usage.kind === 'classifier') {
    const rate = EMBEDDING_MODEL_PRICING[usage.model];
    return rate == null ? null : (usage.promptTokens / 1_000_000) * rate;
  }
  const pricing = CHAT_MODEL_PRICING[usage.model];
  if (!pricing) return null;
  const billablePromptTokens = Math.max(usage.promptTokens - usage.cachedTokens, 0);
  return (
    (billablePromptTokens / 1_000_000) * pricing.inputPerMillion +
    (usage.cachedTokens / 1_000_000) * pricing.cachedInputPerMillion +
    (usage.completionTokens / 1_000_000) * pricing.outputPerMillion
  );
}
