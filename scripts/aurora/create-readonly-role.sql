-- Papel Postgres dedicado, só-leitura, pra tool `consultar_dados` da Aurora.
--
-- Por que isso existe: hoje a tool roda sob a credencial da aplicação
-- (projetoeleitor_user), que é dona do banco. A proteção contra SQL
-- perigoso é só em nível de aplicação (apps/web/lib/aurora/sql-guard.ts).
-- Este script cria um papel que só enxerga as views de
-- civica_aurora_sql, fechando isso também em nível de banco.
--
-- Precisa rodar como superusuário (ex.: `postgres`), porque CREATE ROLE
-- exige CREATEROLE/superusuário, privilégio que projetoeleitor_user não tem.
--
-- Como rodar (psql ou pgAdmin, como o usuário "postgres" do seu Postgres local):
--   psql -h localhost -U postgres -d projetoeleitor_db -f scripts/aurora/create-readonly-role.sql
--
-- A senha é gerada aqui dentro, nunca gravada em texto puro neste arquivo.
-- Ao rodar, o Postgres imprime a senha gerada numa mensagem NOTICE
-- ("Senha gerada para aurora_sql_readonly: ..."). Copie esse valor pro .env:
--   AURORA_SQL_DB_USER=aurora_sql_readonly
--   AURORA_SQL_DB_PASSWORD=<valor impresso no NOTICE>
-- (apps/web/lib/aurora/sql-pool.ts já prefere essas variáveis quando existem,
-- sem precisar mudar mais nada no código.)
--
-- Rodar de novo troca a senha (reporte o novo valor no NOTICE e atualize o
-- .env de novo) — útil pra rotacionar a credencial.

DO $$
DECLARE
  new_password text := md5(random()::text || clock_timestamp()::text) || md5(random()::text || clock_timestamp()::text);
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aurora_sql_readonly') THEN
    EXECUTE format('CREATE ROLE aurora_sql_readonly WITH LOGIN PASSWORD %L', new_password);
  ELSE
    EXECUTE format('ALTER ROLE aurora_sql_readonly WITH LOGIN PASSWORD %L', new_password);
  END IF;
  RAISE NOTICE 'Senha gerada para aurora_sql_readonly: %', new_password;
END
$$;

-- Defesa em profundidade além do sql-guard.ts e da transação READ ONLY do app.
ALTER ROLE aurora_sql_readonly SET statement_timeout = '5000';
ALTER ROLE aurora_sql_readonly CONNECTION LIMIT 3;

GRANT CONNECT ON DATABASE projetoeleitor_db TO aurora_sql_readonly;

-- Só o schema novo. Nada de public, civica, civica_analytics, civica_aurora etc.
GRANT USAGE ON SCHEMA civica_aurora_sql TO aurora_sql_readonly;
GRANT SELECT ON ALL TABLES IN SCHEMA civica_aurora_sql TO aurora_sql_readonly;

-- Se uma view nova for criada depois nesse schema, já nasce visível pro papel.
ALTER DEFAULT PRIVILEGES IN SCHEMA civica_aurora_sql
  GRANT SELECT ON TABLES TO aurora_sql_readonly;
