import pg from 'pg';

// Pool pequeno e separado do pool público (webPostgresPool) e do de analytics -- mesmo padrão de
// apps/web/lib/analytics/db.ts: tráfego de admin/baixo volume não deve disputar conexão com o
// tráfego público, e a Aurora hoje é usada por pouquíssimas pessoas.
export const auroraPool = new pg.Pool({
  host: process.env.DB_HOST, port: Number(process.env.DB_PORT ?? 5432), database: process.env.DB_NAME,
  user: process.env.DB_USER, password: process.env.DB_PASSWORD, max: 5,
});
