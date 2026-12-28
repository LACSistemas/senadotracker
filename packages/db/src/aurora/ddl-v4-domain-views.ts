/** Estende o allowlist de `consultar_dados` (fase 13, ddl-v3) pros domínios executivo, educação,
 * judiciário e orçamento (fase 14) -- mesma arquitetura: views em `civica_aurora_sql`, nunca a tabela
 * bruta/interna direto, agregando/renomeando colunas de tabelas já usadas por tools nomeadas já
 * testadas (`indicador_territorial`, `ranking_ideb`, `ranking_saeb`, `ranking_escolas`, a série de TJs
 * finanças/pessoal). Reforça o GRANT pro papel `aurora_sql_readonly` (criado fora deste migrator, via
 * scripts/aurora/create-readonly-role.sql, que só superusuário roda) -- esse GRANT aqui não precisa de
 * superusuário porque quem roda a migration (dono do schema) já pode conceder SELECT nos objetos que
 * ele mesmo criou pra um papel que já existe; se o papel ainda não existir nesse ambiente, o bloco não
 * falha, só não concede nada ainda. */
export const AURORA_DDL_V4 = `
CREATE OR REPLACE VIEW civica_aurora_sql.indicadores_territoriais AS
SELECT
  d.code AS indicador_codigo,
  d.label AS indicador_nome,
  d.unit AS unidade,
  d.ranking_allowed AS ranking_permitido,
  CASE e.kind WHEN 1 THEN 'pais' WHEN 2 THEN 'regiao' WHEN 3 THEN 'uf' WHEN 4 THEN 'municipio' END AS territorio_tipo,
  e.uf AS territorio_uf,
  e.ibge7 AS territorio_ibge7,
  e.name AS territorio_nome,
  v.period_start AS periodo_inicio,
  v.value AS valor
FROM civica_exec.exec_ind_value v
JOIN civica_exec.exec_ind_def d ON d.indicator_id = v.indicator_id
JOIN civica_exec.exec_entity e ON e.entity_id = v.entity_id AND e.is_current
WHERE (v.flags & 73) = 0 AND e.kind IN (1, 2, 3, 4);

CREATE OR REPLACE VIEW civica_aurora_sql.mandatos_executivos AS
SELECT
  lower(role) AS cargo,
  uf AS territorio_uf,
  NULL::integer AS territorio_ibge7,
  NULL::text AS territorio_nome,
  election_year AS ano_eleicao,
  mandate_start,
  mandate_end,
  candidate_name AS nome,
  party AS partido,
  elected_round AS turno_eleito,
  is_reelection AS reeleicao
FROM civica_exec.exec_executive_mandate
UNION ALL
SELECT
  lower(m.role) AS cargo,
  e.uf AS territorio_uf,
  e.ibge7 AS territorio_ibge7,
  e.name AS territorio_nome,
  m.election_year,
  m.mandate_start,
  m.mandate_end,
  m.candidate_name,
  m.party,
  m.elected_round,
  m.is_reelection
FROM civica_exec.exec_executive_mandate_municipal m
JOIN civica_exec.exec_entity e ON e.entity_id = m.entity_id;

CREATE OR REPLACE VIEW civica_aurora_sql.educacao_ideb AS
SELECT
  t.year AS ano,
  CASE e.kind WHEN 3 THEN 'uf' WHEN 4 THEN 'municipio' END AS territorio_tipo,
  e.uf AS territorio_uf,
  e.ibge7 AS territorio_ibge7,
  e.name AS territorio_nome,
  t.stage AS etapa,
  t.dep AS rede,
  t.ideb,
  t.meta
FROM civica_exec.exec_edu_ideb_terr t
JOIN civica_exec.exec_entity e ON e.entity_id = t.entity_id AND e.kind IN (3, 4)
WHERE t.ideb IS NOT NULL;

CREATE OR REPLACE VIEW civica_aurora_sql.educacao_saeb AS
SELECT
  t.year AS ano,
  CASE e.kind WHEN 3 THEN 'uf' WHEN 4 THEN 'municipio' END AS territorio_tipo,
  e.uf AS territorio_uf,
  e.ibge7 AS territorio_ibge7,
  e.name AS territorio_nome,
  t.dep AS rede,
  t.loc AS localizacao,
  t.cap AS recorte_capital,
  t.grade AS serie,
  t.subj AS disciplina,
  t.media AS nota_media
FROM civica_exec.exec_edu_saeb_terr t
JOIN civica_exec.exec_entity e ON e.entity_id = t.entity_id AND e.kind IN (3, 4)
WHERE t.media IS NOT NULL;

CREATE OR REPLACE VIEW civica_aurora_sql.educacao_escolas AS
SELECT
  a.year AS ano,
  e.uf AS territorio_uf,
  e.name AS territorio_nome,
  a.dep AS rede,
  a.loc AS localizacao,
  a.schools AS escolas,
  a.mat_bas AS matriculas_educacao_basica
FROM civica_exec.exec_edu_offer_agg a
JOIN civica_exec.exec_entity e ON e.entity_id = a.uf AND e.kind = 3;

CREATE OR REPLACE VIEW civica_aurora_sql.tribunais_financas AS
SELECT
  jt.sigla AS tribunal_sigla,
  jt.official_name AS tribunal_nome,
  f.reference_year AS ano,
  f.reference_month AS mes,
  f.account AS conta,
  f.budget_stage AS fase_orcamentaria,
  f.expense_category AS categoria_despesa,
  f.beneficiary_type AS tipo_beneficiario,
  (f.amount_cents::numeric / 100) AS valor_reais
FROM civica_jud.jud_fin_fact f
JOIN civica_jud.jud_tribunal jt ON jt.tribunal_id = f.tribunal_id;

CREATE OR REPLACE VIEW civica_aurora_sql.tribunais_pessoal AS
SELECT
  jt.sigla AS tribunal_sigla,
  jt.official_name AS tribunal_nome,
  p.reference_year AS ano,
  p.reference_month AS mes,
  p.career_track AS carreira,
  p.position_title AS cargo,
  p.class_level AS classe,
  p.status,
  p.headcount AS quantidade
FROM civica_jud.jud_personnel_fact p
JOIN civica_jud.jud_tribunal jt ON jt.tribunal_id = p.tribunal_id;

CREATE OR REPLACE VIEW civica_aurora_sql.emendas_parlamentares AS
SELECT
  amendment_year AS ano,
  author_name AS autor,
  kind AS tipo_emenda,
  portal_uf AS uf,
  portal_location AS municipio,
  portal_function AS funcao,
  portal_subfunction AS subfuncao,
  portal_committed AS empenhado_reais,
  portal_liquidated AS liquidado_reais,
  portal_paid AS pago_reais,
  portal_outstanding_payables AS a_pagar_reais
FROM civica_budget.budget_amendments;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aurora_sql_readonly') THEN
    EXECUTE 'GRANT USAGE ON SCHEMA civica_aurora_sql TO aurora_sql_readonly';
    EXECUTE 'GRANT SELECT ON ALL TABLES IN SCHEMA civica_aurora_sql TO aurora_sql_readonly';
  END IF;
END
$$;
`;
