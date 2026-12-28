import { Pool } from 'pg';
import { webPostgresPool } from '@/lib/postgres-pool';
import { validateReadOnlySelect } from './sql-guard';

// Com AURORA_SQL_DB_USER/AURORA_SQL_DB_PASSWORD no ambiente (papel `aurora_sql_readonly`, criado via
// scripts/aurora/create-readonly-role.sql por um superusuário -- CREATE ROLE exige privilégio de
// cluster que a credencial da aplicação não tem), esta conexão roda sob esse papel restrito: isolamento
// real em nível de banco, não só do validador de `sql-guard.ts`. Sem essas variáveis (ambiente sem o
// papel ainda criado), cai pra credencial da aplicação -- aí o validador e a transação `READ ONLY`/
// `search_path` abaixo são a única barreira.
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
    // "public" só entra pra resolver unaccent()/similarity() (pg_trgm), instaladas lá -- não afeta o
    // que o SQL pode acessar: sql-guard.ts já rejeita qualquer tabela/view fora do allowlist pelo texto
    // da consulta, antes de chegar aqui, independente do search_path.
    await client.query('SET LOCAL search_path TO civica_aurora_sql, public');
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
