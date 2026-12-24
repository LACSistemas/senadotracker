import type { Pool } from 'pg';

export interface AuroraUsageKpis { requests: number; promptTokens: number; completionTokens: number; costUsd: number; unpriced: number }

/** `unpriced` conta requisições de um modelo ausente de MODEL_PRICING -- custo somado ignora essas
 * linhas (cost_usd fica NULL), então o card deixa isso visível em vez de aparentar custo zero. */
export async function getAuroraKpis(pool: Pool, days: number): Promise<AuroraUsageKpis> {
  const { rows } = await pool.query(
    `SELECT count(*)::int AS requests,
            COALESCE(sum(prompt_tokens),0)::bigint AS prompt_tokens,
            COALESCE(sum(completion_tokens),0)::bigint AS completion_tokens,
            COALESCE(sum(cost_usd),0)::numeric AS cost_usd,
            count(*) FILTER (WHERE cost_usd IS NULL)::int AS unpriced
     FROM civica_aurora.usage WHERE created_at >= now() - ($1 || ' days')::interval`,
    [days],
  );
  const r = rows[0] as { requests: number; prompt_tokens: string; completion_tokens: string; cost_usd: string; unpriced: number };
  return { requests: Number(r.requests), promptTokens: Number(r.prompt_tokens), completionTokens: Number(r.completion_tokens), costUsd: Number(r.cost_usd), unpriced: Number(r.unpriced) };
}

export interface AuroraUserUsage { adminEmail: string; requests: number; promptTokens: number; completionTokens: number; costUsd: number }

export async function getAuroraUsageByUser(pool: Pool, days: number): Promise<AuroraUserUsage[]> {
  const { rows } = await pool.query(
    `SELECT admin_email,
            count(*)::int AS requests,
            COALESCE(sum(prompt_tokens),0)::bigint AS prompt_tokens,
            COALESCE(sum(completion_tokens),0)::bigint AS completion_tokens,
            COALESCE(sum(cost_usd),0)::numeric AS cost_usd
     FROM civica_aurora.usage WHERE created_at >= now() - ($1 || ' days')::interval
     GROUP BY admin_email ORDER BY cost_usd DESC, requests DESC`,
    [days],
  );
  return (rows as { admin_email: string; requests: number; prompt_tokens: string; completion_tokens: string; cost_usd: string }[]).map((r) => ({
    adminEmail: r.admin_email,
    requests: Number(r.requests),
    promptTokens: Number(r.prompt_tokens),
    completionTokens: Number(r.completion_tokens),
    costUsd: Number(r.cost_usd),
  }));
}
