import { auroraPool } from './db';
import { calculateCostUsd, type AuroraUsage } from './pricing';

/** Nunca derruba a resposta do chat por falha de log -- o usuário já recebeu a resposta da Aurora,
 * perder uma linha de custo é bem menos grave do que quebrar a conversa. */
export async function logAuroraUsage(adminEmail: string, usage: AuroraUsage): Promise<void> {
  const cost = calculateCostUsd(usage);
  try {
    await auroraPool.query(
      `INSERT INTO civica_aurora.usage (admin_email, model, kind, prompt_tokens, completion_tokens, cached_tokens, cost_usd)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [adminEmail, usage.model, usage.kind, usage.promptTokens, usage.completionTokens, usage.cachedTokens, cost],
    );
  } catch (error) {
    console.error('[aurora] falha ao gravar uso', error);
  }
}
