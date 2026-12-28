import type { Pool } from 'pg';
import { AURORA_DDL_V1 } from './ddl-v1.ts';
import { AURORA_DDL_V2 } from './ddl-v2.ts';
import { AURORA_DDL_V3 } from './ddl-v3-sql-views.ts';
import { AURORA_DDL_V4 } from './ddl-v4-domain-views.ts';

export interface AuroraMigration { version: number; name: string; sql: string }
export const AURORA_MIGRATIONS: AuroraMigration[] = [
  { version: 1, name: 'civica_aurora_ddl_v1_usage', sql: AURORA_DDL_V1 },
  { version: 2, name: 'civica_aurora_ddl_v2_knowledge_chunks', sql: AURORA_DDL_V2 },
  { version: 3, name: 'civica_aurora_ddl_v3_sql_views', sql: AURORA_DDL_V3 },
  { version: 4, name: 'civica_aurora_ddl_v4_domain_views', sql: AURORA_DDL_V4 },
];

/** Aplica as migrations do schema civica_aurora de forma idempotente (lock consultivo + uma
 * transação por versão), no mesmo padrão de packages/db/src/exec/migrations.ts. Nunca toca outros
 * schemas. */
export async function applyAuroraMigrations(pool: Pool): Promise<number[]> {
  const c = await pool.connect();
  const applied: number[] = [];
  try {
    await c.query('SELECT pg_advisory_lock(hashtextextended($1, 0))', ['civica_aurora:migrations']);
    await c.query('CREATE SCHEMA IF NOT EXISTS civica_aurora');
    await c.query('CREATE TABLE IF NOT EXISTS civica_aurora.schema_migrations (version integer PRIMARY KEY, name text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())');
    const done = new Set((await c.query('SELECT version FROM civica_aurora.schema_migrations')).rows.map(r => Number(r.version)));
    for (const m of AURORA_MIGRATIONS) {
      if (done.has(m.version)) continue;
      try {
        await c.query('BEGIN');
        await c.query(m.sql);
        await c.query('INSERT INTO civica_aurora.schema_migrations (version, name) VALUES ($1, $2)', [m.version, m.name]);
        await c.query('COMMIT');
        applied.push(m.version);
      } catch (error) { await c.query('ROLLBACK'); throw error; }
    }
    return applied;
  } finally {
    try { await c.query('SELECT pg_advisory_unlock(hashtextextended($1, 0))', ['civica_aurora:migrations']); } catch { /* conexão encerrada */ }
    c.release();
  }
}
