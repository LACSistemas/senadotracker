import { Pool } from 'pg';
import { webPostgresPool } from '@/lib/postgres-pool';
import { validateReadOnlySelect } from './sql-guard';

// Sem papel de banco dedicado pra isso ainda (precisa de CREATE ROLE, que exige privilégio de
// cluster/superusuário -- a credencial da aplicação não tem). Até existir `AURORA_SQL_DB_USER`/
// `AURORA_SQL_DB_PASSWORD` (um papel só-leitura de verdade, com GRANT restrito a `civica_aurora_sql`),
// esta conexão roda sob a MESMA credencial da aplicação -- por isso o validador de `sql-guard.ts` e a
// transação `READ ONLY`/`search_path` abaixo são a única barreira real hoje, não um reforço de uma
// separação que já existiria no Postgres.
let singleton: Pool | undefined;
function pool(): Pool {
  if (process.env.AURORA_SQL_DB_USER && process.env.AURORA_SQL_DB_PASSWORD) {
    return (singleton ??= new Pool({
      host: process.env.DB_HOST,
      port: Number(process.env.DB_PORT ?? 5432),
      database: process.env.DB_NAME,
      user: process.env.AURORA_SQL_DB_USER,
      password: process.env.AURORA_SQL_DB_PASSWORD,
      max: 3,
    }));
  }
  return webPostgresPool();
}

const MAX_ROWS = 200;
const STATEMENT_TIMEOUT_MS = 5000;

export interface SqlQueryResult {
  colunas: string[];
  linhas: Record<string, unknown>[];
  truncado: boolean;
}

export async function runGuardedSelect(sqlInput: string): Promise<{ ok: true; data: SqlQueryResult } | { ok: false; erro: string }> {
  const validated = validateReadOnlySelect(sqlInput);
  if (!validated.ok) return { ok: false, erro: validated.erro };

  const client = await pool().connect();
  try {
    await client.query('BEGIN');
    await client.query('SET TRANSACTION READ ONLY');
    await client.query(`SET LOCAL statement_timeout = '${STATEMENT_TIMEOUT_MS}'`);
    await client.query('SET LOCAL search_path TO civica_aurora_sql');
    const wrapped = `SELECT * FROM (${validated.sql}) AS _aurora_sql_wrap LIMIT ${MAX_ROWS + 1}`;
    const result = await client.query(wrapped);
    const truncado = result.rows.length > MAX_ROWS;
    const linhas = truncado ? result.rows.slice(0, MAX_ROWS) : result.rows;
    return { ok: true, data: { colunas: result.fields.map((f) => f.name), linhas, truncado } };
  } catch (error) {
    return { ok: false, erro: error instanceof Error ? error.message : 'erro_desconhecido' };
  } finally {
    try { await client.query('ROLLBACK'); } catch { /* conexão pode já ter caído com o erro acima */ }
    client.release();
  }
}
