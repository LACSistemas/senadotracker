/** Views read-only pra tool "consultar_dados" da Aurora (fase 13) — só agregam/renomeiam colunas
 * de tabelas já públicas (as mesmas que `apps/web/lib/data*.ts` e `person-vote-filter.ts` usam), sem
 * trazer nada que não esteja já em alguma página do site. Nunca inclui schemas internos/operacionais
 * (civica_analytics tem admin_users com password_hash; civica_aurora.usage tem admin_email; civica_ops
 * é estado do scheduler) — essas views são o ÚNICO ponto de acesso que a SQL gerada pela Aurora pode
 * atingir (reforçado em código por um allowlist de relações em `apps/web/lib/aurora/sql-guard.ts`, não
 * só por este schema). */
export const AURORA_DDL_V3 = `
CREATE SCHEMA IF NOT EXISTS civica_aurora_sql;

CREATE OR REPLACE VIEW civica_aurora_sql.pessoas AS
SELECT a.source, p.external_id AS person_external_id, p.name, p.uf, p.party
FROM civica.profiles p
JOIN civica.active_publications a ON a.batch_id = p.batch_id;

CREATE OR REPLACE VIEW civica_aurora_sql.votos AS
SELECT
  v.source,
  al.year,
  v.deliberation_id,
  v.external_id AS person_external_id,
  v.payload->>'party' AS person_party_no_voto,
  v.payload->>'vote' AS voto_bruto,
  CASE lower(unaccent(trim(coalesce(v.payload->>'vote', ''))))
    WHEN 'sim' THEN 'sim'
    WHEN 'nao' THEN 'nao'
    WHEN 'abstencao' THEN 'abstencao'
    WHEN 'obstrucao' THEN (CASE WHEN v.source = 'camara' THEN 'obstrucao' ELSE NULL END)
    ELSE NULL
  END AS direcao,
  d.date AS data_votacao,
  coalesce(d.payload->>'chamberBody', '') AS orgao,
  coalesce(v.payload->>'proposalId', d.payload->>'proposalId', d.payload->>'actualVotedProposalId', d.payload->>'anchorProposalId') AS proposal_id,
  coalesce(v.payload->>'proposalLabel', d.payload->>'proposalLabel') AS pl,
  d.payload->>'description' AS descricao,
  d.payload->>'result' AS resultado_votacao,
  coalesce(d.payload->>'officialUrl', v.payload->>'officialUrl') AS fonte_oficial
FROM civica_votes_presence_poc.votes v
JOIN civica_votes_presence_poc.active_legislative al ON al.source = v.source AND al.batch_id = v.batch_id
JOIN civica_votes_presence_poc.deliberations d ON d.source = v.source AND d.batch_id = v.batch_id AND d.external_id = v.deliberation_id;

CREATE OR REPLACE VIEW civica_aurora_sql.proposicao_temas AS
SELECT t.source, t.proposal_id, t.label AS tema
FROM civica_poc.proposal_themes t
JOIN civica_poc.active_publications tp ON tp.source = t.source AND tp.batch_id = t.batch_id;

CREATE OR REPLACE VIEW civica_aurora_sql.despesas AS
SELECT
  e.source,
  e.external_id AS person_external_id,
  e.year,
  e.month,
  e.category,
  (e.net_cents - coalesce(e.refund_cents, 0)) AS valor_liquido_centavos,
  e.supplier
FROM civica.expenses e
JOIN civica.active_expense_publications a ON a.source = e.source AND a.year = e.year AND a.batch_id = e.batch_id;
`;
