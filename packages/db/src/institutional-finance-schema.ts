import type { Pool } from 'pg';

const S = 'civica_finance_poc';

const guard = (name: string, ddl: string) => `
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = '${name}') THEN
    ${ddl}
  END IF;
END $$;`;

// Ordem importa: as constraints sobre as tabelas migradas da era SQLite (suppliers,
// supplier_identifiers, supplier_names, supplier_roles, institutional_contracts, commitments)
// vêm antes das tabelas novas que têm FK para elas — Postgres exige unique/PK na
// tabela referenciada antes de aceitar a FK.
export const INSTITUTIONAL_FINANCE_SCHEMA_SQL = `
CREATE SCHEMA IF NOT EXISTS ${S};
`
+ guard('suppliers_pkey', `ALTER TABLE ${S}.suppliers ADD CONSTRAINT suppliers_pkey PRIMARY KEY (id);`)
+ guard('suppliers_entity_kind_check', `ALTER TABLE ${S}.suppliers ADD CONSTRAINT suppliers_entity_kind_check CHECK (entity_kind IN ('company','individual','public_body','foreign_entity','other','unknown'));`)
+ guard('suppliers_identity_status_check', `ALTER TABLE ${S}.suppliers ADD CONSTRAINT suppliers_identity_status_check CHECK (identity_status IN ('confirmed','provisional','ambiguous','rejected'));`)
+ guard('supplier_identifiers_pkey', `ALTER TABLE ${S}.supplier_identifiers ADD CONSTRAINT supplier_identifiers_pkey PRIMARY KEY (id);`)
+ guard('supplier_identifiers_supplier_fk', `ALTER TABLE ${S}.supplier_identifiers ADD CONSTRAINT supplier_identifiers_supplier_fk FOREIGN KEY (supplier_id) REFERENCES ${S}.suppliers(id);`)
+ guard('supplier_identifiers_type_check', `ALTER TABLE ${S}.supplier_identifiers ADD CONSTRAINT supplier_identifiers_type_check CHECK (identifier_type IN ('cnpj','cpf','foreign_tax_id','other'));`)
+ guard('supplier_identifiers_masked_check', `ALTER TABLE ${S}.supplier_identifiers ADD CONSTRAINT supplier_identifiers_masked_check CHECK (is_masked IN ('0','1'));`)
+ guard('supplier_identifiers_validation_check', `ALTER TABLE ${S}.supplier_identifiers ADD CONSTRAINT supplier_identifiers_validation_check CHECK (validation_status IN ('valid','invalid','masked','not_validated','sentinel'));`)
+ guard('supplier_identifiers_unique', `ALTER TABLE ${S}.supplier_identifiers ADD CONSTRAINT supplier_identifiers_unique UNIQUE (supplier_id,identifier_type,raw_value,source,source_record_id);`)
+ `
CREATE UNIQUE INDEX IF NOT EXISTS supplier_identifier_strong_identity ON ${S}.supplier_identifiers(identifier_type,normalized_value,country_code)
  WHERE is_masked='0' AND validation_status='valid' AND identifier_type IN ('cnpj','cpf','foreign_tax_id');
CREATE INDEX IF NOT EXISTS supplier_identifiers_supplier ON ${S}.supplier_identifiers(supplier_id,identifier_type);
CREATE INDEX IF NOT EXISTS supplier_identifiers_lookup ON ${S}.supplier_identifiers(normalized_value,identifier_type,validation_status);
`
+ guard('supplier_names_pkey', `ALTER TABLE ${S}.supplier_names ADD CONSTRAINT supplier_names_pkey PRIMARY KEY (id);`)
+ guard('supplier_names_supplier_fk', `ALTER TABLE ${S}.supplier_names ADD CONSTRAINT supplier_names_supplier_fk FOREIGN KEY (supplier_id) REFERENCES ${S}.suppliers(id);`)
+ guard('supplier_names_canonical_check', `ALTER TABLE ${S}.supplier_names ADD CONSTRAINT supplier_names_canonical_check CHECK (is_canonical IN ('0','1'));`)
+ guard('supplier_names_unique', `ALTER TABLE ${S}.supplier_names ADD CONSTRAINT supplier_names_unique UNIQUE (supplier_id,name,source,source_record_id);`)
+ `
CREATE INDEX IF NOT EXISTS supplier_names_search ON ${S}.supplier_names(search_name,supplier_id);
CREATE INDEX IF NOT EXISTS supplier_names_supplier ON ${S}.supplier_names(supplier_id,is_canonical,last_seen_at);
`
+ guard('supplier_roles_pkey', `ALTER TABLE ${S}.supplier_roles ADD CONSTRAINT supplier_roles_pkey PRIMARY KEY (supplier_id,role,institution,source,source_record_id);`)
+ guard('supplier_roles_supplier_fk', `ALTER TABLE ${S}.supplier_roles ADD CONSTRAINT supplier_roles_supplier_fk FOREIGN KEY (supplier_id) REFERENCES ${S}.suppliers(id);`)
+ guard('supplier_roles_role_check', `ALTER TABLE ${S}.supplier_roles ADD CONSTRAINT supplier_roles_role_check CHECK (role IN ('PARLIAMENTARY_EXPENSE','INSTITUTIONAL_TENDER','INSTITUTIONAL_CONTRACT','INSTITUTIONAL_PAYMENT'));`)
+ guard('supplier_roles_institution_check', `ALTER TABLE ${S}.supplier_roles ADD CONSTRAINT supplier_roles_institution_check CHECK (institution IN ('CAMARA','SENADO'));`)
+ `
CREATE INDEX IF NOT EXISTS supplier_roles_filter ON ${S}.supplier_roles(role,institution,supplier_id);

CREATE TABLE IF NOT EXISTS ${S}.supplier_identifier_observations (
  supplier_identifier_id text NOT NULL REFERENCES ${S}.supplier_identifiers(id),
  raw_value text NOT NULL,
  source text NOT NULL,
  source_record_id text NOT NULL,
  first_seen_at text NOT NULL,
  last_seen_at text NOT NULL,
  PRIMARY KEY (supplier_identifier_id, source, source_record_id)
);

CREATE TABLE IF NOT EXISTS ${S}.supplier_identity_review_queue (
  id text PRIMARY KEY,
  source text NOT NULL,
  source_record_id text NOT NULL,
  raw_identifier text,
  normalized_identifier text,
  validation_status text NOT NULL CHECK (validation_status IN ('invalid','masked','sentinel','not_validated','conflict')),
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','resolved','dismissed')),
  evidence jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at text NOT NULL,
  resolved_at text,
  UNIQUE (source, source_record_id, validation_status)
);
CREATE INDEX IF NOT EXISTS supplier_identity_review_status ON ${S}.supplier_identity_review_queue(status, validation_status, created_at);

CREATE TABLE IF NOT EXISTS ${S}.institutional_collection_batches (
  id text PRIMARY KEY REFERENCES civica.ingestion_runs(id),
  institution text NOT NULL CHECK (institution IN ('CAMARA','SENADO')),
  source_system text NOT NULL,
  dataset text NOT NULL,
  period_from text,
  period_to text,
  published_at text NOT NULL,
  availability text NOT NULL CHECK (availability IN ('available','partial','unavailable','stale')),
  record_count integer NOT NULL CHECK (record_count >= 0),
  reconciliation jsonb NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (institution, source_system, dataset, id)
);

CREATE TABLE IF NOT EXISTS ${S}.active_institutional_publications (
  institution text NOT NULL,
  source_system text NOT NULL,
  dataset text NOT NULL,
  batch_id text NOT NULL REFERENCES ${S}.institutional_collection_batches(id),
  PRIMARY KEY (institution, source_system, dataset)
);

CREATE TABLE IF NOT EXISTS ${S}.institutional_source_records (
  id text PRIMARY KEY,
  batch_id text NOT NULL REFERENCES ${S}.institutional_collection_batches(id),
  source_system text NOT NULL,
  entity_type text NOT NULL,
  external_key text NOT NULL,
  payload_hash text NOT NULL,
  source_updated_at text,
  fetched_at text NOT NULL,
  raw_id text NOT NULL REFERENCES civica.raw_objects(id),
  payload jsonb NOT NULL,
  UNIQUE (batch_id, entity_type, external_key)
);
CREATE INDEX IF NOT EXISTS institutional_source_records_lookup ON ${S}.institutional_source_records(source_system, entity_type, external_key, fetched_at);

CREATE TABLE IF NOT EXISTS ${S}.procurement_processes (
  id text PRIMARY KEY,
  institution text NOT NULL CHECK (institution IN ('CAMARA','SENADO')),
  source_system text NOT NULL,
  source_process_id text NOT NULL,
  process_number text,
  object text,
  status text,
  opened_at text,
  source_updated_at text,
  fetched_at text NOT NULL,
  source_record_id text NOT NULL REFERENCES ${S}.institutional_source_records(id),
  UNIQUE (source_system, source_process_id)
);

CREATE TABLE IF NOT EXISTS ${S}.procurement_requests (
  id text PRIMARY KEY,
  process_id text REFERENCES ${S}.procurement_processes(id),
  source_system text NOT NULL,
  source_request_id text NOT NULL,
  requesting_unit text,
  object text,
  requested_at text,
  source_record_id text NOT NULL REFERENCES ${S}.institutional_source_records(id),
  UNIQUE (source_system, source_request_id)
);

CREATE TABLE IF NOT EXISTS ${S}.tenders (
  id text PRIMARY KEY,
  process_id text REFERENCES ${S}.procurement_processes(id),
  institution text NOT NULL CHECK (institution IN ('CAMARA','SENADO')),
  source_system text NOT NULL,
  source_tender_id text NOT NULL,
  tender_number text,
  tender_year integer,
  modality text,
  status text,
  object text,
  published_at text,
  opening_at text,
  currency text NOT NULL DEFAULT 'BRL',
  estimated_value_scaled bigint,
  value_scale integer NOT NULL DEFAULT 2 CHECK (value_scale BETWEEN 0 AND 6),
  source_updated_at text,
  fetched_at text NOT NULL,
  source_record_id text NOT NULL REFERENCES ${S}.institutional_source_records(id),
  UNIQUE (source_system, source_tender_id)
);
CREATE INDEX IF NOT EXISTS tenders_period ON ${S}.tenders(institution, tender_year, status);

CREATE TABLE IF NOT EXISTS ${S}.tender_items (
  id text PRIMARY KEY,
  tender_id text NOT NULL REFERENCES ${S}.tenders(id),
  source_system text NOT NULL,
  source_item_id text NOT NULL,
  item_number text,
  description text,
  quantity_scaled bigint,
  quantity_scale integer NOT NULL DEFAULT 0 CHECK (quantity_scale BETWEEN 0 AND 6),
  unit text,
  estimated_unit_value_scaled bigint,
  estimated_total_value_scaled bigint,
  value_scale integer NOT NULL DEFAULT 2 CHECK (value_scale BETWEEN 0 AND 6),
  status text,
  source_record_id text NOT NULL REFERENCES ${S}.institutional_source_records(id),
  UNIQUE (source_system, source_item_id)
);
CREATE INDEX IF NOT EXISTS tender_items_tender ON ${S}.tender_items(tender_id, item_number);

CREATE TABLE IF NOT EXISTS ${S}.supplier_proposals (
  id text PRIMARY KEY,
  tender_id text NOT NULL REFERENCES ${S}.tenders(id),
  tender_item_id text REFERENCES ${S}.tender_items(id),
  supplier_id text REFERENCES ${S}.suppliers(id),
  source_system text NOT NULL,
  source_proposal_id text NOT NULL,
  proposed_unit_value_scaled bigint,
  proposed_total_value_scaled bigint,
  value_scale integer NOT NULL DEFAULT 2 CHECK (value_scale BETWEEN 0 AND 6),
  status text,
  submitted_at text,
  source_record_id text NOT NULL REFERENCES ${S}.institutional_source_records(id),
  UNIQUE (source_system, source_proposal_id)
);
CREATE INDEX IF NOT EXISTS supplier_proposals_supplier ON ${S}.supplier_proposals(supplier_id, tender_id);

CREATE TABLE IF NOT EXISTS ${S}.item_awards (
  id text PRIMARY KEY,
  tender_item_id text NOT NULL REFERENCES ${S}.tender_items(id),
  supplier_id text REFERENCES ${S}.suppliers(id),
  source_system text NOT NULL,
  source_award_id text NOT NULL,
  awarded_value_scaled bigint,
  value_scale integer NOT NULL DEFAULT 2 CHECK (value_scale BETWEEN 0 AND 6),
  awarded_at text,
  status text,
  source_record_id text NOT NULL REFERENCES ${S}.institutional_source_records(id),
  UNIQUE (source_system, source_award_id)
);

-- Colunas que a migração original da era SQLite não trouxe para institutional_contracts.
ALTER TABLE ${S}.institutional_contracts
  ADD COLUMN IF NOT EXISTS source_system text,
  ADD COLUMN IF NOT EXISTS source_contract_id text,
  ADD COLUMN IF NOT EXISTS pncp_control_number text,
  ADD COLUMN IF NOT EXISTS tender_id text,
  ADD COLUMN IF NOT EXISTS contract_number text,
  ADD COLUMN IF NOT EXISTS instrument_type text,
  ADD COLUMN IF NOT EXISTS object text,
  ADD COLUMN IF NOT EXISTS process_number text,
  ADD COLUMN IF NOT EXISTS published_at text,
  ADD COLUMN IF NOT EXISTS start_at text,
  ADD COLUMN IF NOT EXISTS original_end_at text,
  ADD COLUMN IF NOT EXISTS current_end_at text,
  ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'BRL',
  ADD COLUMN IF NOT EXISTS value_scale integer NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS current_value_semantics text,
  ADD COLUMN IF NOT EXISTS source_updated_at text,
  ADD COLUMN IF NOT EXISTS fetched_at text,
  ADD COLUMN IF NOT EXISTS source_record_id text;
`
+ guard('institutional_contracts_pkey', `ALTER TABLE ${S}.institutional_contracts ADD CONSTRAINT institutional_contracts_pkey PRIMARY KEY (id);`)
+ guard('institutional_contracts_supplier_fk', `ALTER TABLE ${S}.institutional_contracts ADD CONSTRAINT institutional_contracts_supplier_fk FOREIGN KEY (supplier_id) REFERENCES ${S}.suppliers(id);`)
+ guard('institutional_contracts_tender_fk', `ALTER TABLE ${S}.institutional_contracts ADD CONSTRAINT institutional_contracts_tender_fk FOREIGN KEY (tender_id) REFERENCES ${S}.tenders(id);`)
+ guard('institutional_contracts_source_record_fk', `ALTER TABLE ${S}.institutional_contracts ADD CONSTRAINT institutional_contracts_source_record_fk FOREIGN KEY (source_record_id) REFERENCES ${S}.institutional_source_records(id);`)
+ guard('institutional_contracts_source_unique', `ALTER TABLE ${S}.institutional_contracts ADD CONSTRAINT institutional_contracts_source_unique UNIQUE (source_system,source_contract_id);`)
+ guard('institutional_contracts_institution_check', `ALTER TABLE ${S}.institutional_contracts ADD CONSTRAINT institutional_contracts_institution_check CHECK (institution IN ('CAMARA','SENADO'));`)
+ `
CREATE INDEX IF NOT EXISTS institutional_contracts_supplier ON ${S}.institutional_contracts(supplier_id,institution,contract_year);
CREATE INDEX IF NOT EXISTS institutional_contracts_process ON ${S}.institutional_contracts(process_number,institution);

CREATE TABLE IF NOT EXISTS ${S}.contract_items (
  id text PRIMARY KEY,
  contract_id text NOT NULL REFERENCES ${S}.institutional_contracts(id),
  tender_item_id text REFERENCES ${S}.tender_items(id),
  source_system text NOT NULL,
  source_item_id text NOT NULL,
  description text,
  quantity_scaled bigint,
  quantity_scale integer NOT NULL DEFAULT 0 CHECK (quantity_scale BETWEEN 0 AND 6),
  unit_value_scaled bigint,
  total_value_scaled bigint,
  value_scale integer NOT NULL DEFAULT 2 CHECK (value_scale BETWEEN 0 AND 6),
  source_record_id text NOT NULL REFERENCES ${S}.institutional_source_records(id),
  UNIQUE (source_system, source_item_id)
);

CREATE TABLE IF NOT EXISTS ${S}.contract_amendments (
  id text PRIMARY KEY,
  contract_id text NOT NULL REFERENCES ${S}.institutional_contracts(id),
  source_system text NOT NULL,
  source_amendment_id text NOT NULL,
  amendment_number text,
  kind text,
  description text,
  signed_at text,
  published_at text,
  start_at text,
  end_at text,
  currency text NOT NULL DEFAULT 'BRL',
  added_value_scaled bigint,
  suppressed_value_scaled bigint,
  resulting_value_scaled bigint,
  value_scale integer NOT NULL DEFAULT 2 CHECK (value_scale BETWEEN 0 AND 6),
  source_record_id text NOT NULL REFERENCES ${S}.institutional_source_records(id),
  UNIQUE (source_system, source_amendment_id)
);
CREATE INDEX IF NOT EXISTS contract_amendments_contract ON ${S}.contract_amendments(contract_id, signed_at);

CREATE TABLE IF NOT EXISTS ${S}.contract_billings (
  id text PRIMARY KEY,
  contract_id text NOT NULL REFERENCES ${S}.institutional_contracts(id),
  source_system text NOT NULL,
  source_billing_id text NOT NULL,
  reference_period text,
  billed_at text,
  currency text NOT NULL DEFAULT 'BRL',
  billed_value_scaled bigint,
  penalty_value_scaled bigint,
  withheld_value_scaled bigint,
  gloss_value_scaled bigint,
  value_scale integer NOT NULL DEFAULT 2 CHECK (value_scale BETWEEN 0 AND 6),
  status text,
  source_record_id text NOT NULL REFERENCES ${S}.institutional_source_records(id),
  UNIQUE (source_system, source_billing_id)
);

CREATE TABLE IF NOT EXISTS ${S}.fiscal_documents (
  id text PRIMARY KEY,
  billing_id text REFERENCES ${S}.contract_billings(id),
  contract_id text REFERENCES ${S}.institutional_contracts(id),
  source_system text NOT NULL,
  source_document_id text NOT NULL,
  document_type text,
  document_number text,
  issued_at text,
  currency text NOT NULL DEFAULT 'BRL',
  document_value_scaled bigint,
  value_scale integer NOT NULL DEFAULT 2 CHECK (value_scale BETWEEN 0 AND 6),
  official_url text,
  source_record_id text NOT NULL REFERENCES ${S}.institutional_source_records(id),
  UNIQUE (source_system, source_document_id)
);

CREATE TABLE IF NOT EXISTS ${S}.price_registration_atas (
  id text PRIMARY KEY,
  institution text NOT NULL CHECK (institution IN ('CAMARA','SENADO')),
  source_system text NOT NULL,
  source_ata_id text NOT NULL,
  tender_id text REFERENCES ${S}.tenders(id),
  supplier_id text REFERENCES ${S}.suppliers(id),
  ata_number text,
  status text,
  signed_at text,
  start_at text,
  end_at text,
  currency text NOT NULL DEFAULT 'BRL',
  total_value_scaled bigint,
  value_scale integer NOT NULL DEFAULT 2 CHECK (value_scale BETWEEN 0 AND 6),
  source_record_id text NOT NULL REFERENCES ${S}.institutional_source_records(id),
  UNIQUE (source_system, source_ata_id)
);

CREATE TABLE IF NOT EXISTS ${S}.ata_items (
  id text PRIMARY KEY,
  ata_id text NOT NULL REFERENCES ${S}.price_registration_atas(id),
  source_system text NOT NULL,
  source_item_id text NOT NULL,
  description text,
  quantity_scaled bigint,
  quantity_scale integer NOT NULL DEFAULT 0 CHECK (quantity_scale BETWEEN 0 AND 6),
  unit_value_scaled bigint,
  total_value_scaled bigint,
  value_scale integer NOT NULL DEFAULT 2 CHECK (value_scale BETWEEN 0 AND 6),
  source_record_id text NOT NULL REFERENCES ${S}.institutional_source_records(id),
  UNIQUE (source_system, source_item_id)
);

CREATE TABLE IF NOT EXISTS ${S}.ata_activations (
  id text PRIMARY KEY,
  ata_id text NOT NULL REFERENCES ${S}.price_registration_atas(id),
  source_system text NOT NULL,
  source_activation_id text NOT NULL,
  activated_at text,
  requesting_unit text,
  currency text NOT NULL DEFAULT 'BRL',
  activated_value_scaled bigint,
  value_scale integer NOT NULL DEFAULT 2 CHECK (value_scale BETWEEN 0 AND 6),
  source_record_id text NOT NULL REFERENCES ${S}.institutional_source_records(id),
  UNIQUE (source_system, source_activation_id)
);

CREATE TABLE IF NOT EXISTS ${S}.supplier_sanctions (
  id text PRIMARY KEY,
  supplier_id text REFERENCES ${S}.suppliers(id),
  institution text NOT NULL CHECK (institution IN ('CAMARA','SENADO')),
  source_system text NOT NULL,
  source_sanction_id text NOT NULL,
  kind text,
  reason text,
  start_at text,
  end_at text,
  status text,
  source_record_id text NOT NULL REFERENCES ${S}.institutional_source_records(id),
  UNIQUE (source_system, source_sanction_id)
);

CREATE TABLE IF NOT EXISTS ${S}.procurement_plans (
  id text PRIMARY KEY,
  institution text NOT NULL CHECK (institution IN ('CAMARA','SENADO')),
  source_system text NOT NULL,
  source_plan_id text NOT NULL,
  plan_year integer NOT NULL,
  status text,
  published_at text,
  source_record_id text NOT NULL REFERENCES ${S}.institutional_source_records(id),
  UNIQUE (source_system, source_plan_id)
);

CREATE TABLE IF NOT EXISTS ${S}.procurement_plan_items (
  id text PRIMARY KEY,
  plan_id text NOT NULL REFERENCES ${S}.procurement_plans(id),
  source_system text NOT NULL,
  source_item_id text NOT NULL,
  category text,
  description text,
  planned_at text,
  currency text NOT NULL DEFAULT 'BRL',
  estimated_value_scaled bigint,
  value_scale integer NOT NULL DEFAULT 2 CHECK (value_scale BETWEEN 0 AND 6),
  source_record_id text NOT NULL REFERENCES ${S}.institutional_source_records(id),
  UNIQUE (source_system, source_item_id)
);

CREATE TABLE IF NOT EXISTS ${S}.institutional_collector_checkpoints (
  collector text NOT NULL,
  scope text NOT NULL,
  cursor text,
  updated_at text NOT NULL,
  status text NOT NULL CHECK (status IN ('pending','running','complete','failed')),
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (collector, scope)
);

CREATE TABLE IF NOT EXISTS ${S}.institutional_collector_metrics (
  run_id text NOT NULL REFERENCES civica.ingestion_runs(id),
  collector text NOT NULL,
  scope text NOT NULL,
  records_fetched integer NOT NULL DEFAULT 0,
  records_inserted integer NOT NULL DEFAULT 0,
  records_updated integer NOT NULL DEFAULT 0,
  records_unchanged integer NOT NULL DEFAULT 0,
  suppliers_created integer NOT NULL DEFAULT 0,
  suppliers_matched integer NOT NULL DEFAULT 0,
  invalid_identifiers integer NOT NULL DEFAULT 0,
  masked_identifiers integer NOT NULL DEFAULT 0,
  contracts_without_supplier integer NOT NULL DEFAULT 0,
  contracts_without_tender integer NOT NULL DEFAULT 0,
  orphan_items integer NOT NULL DEFAULT 0,
  orphan_commitments integer NOT NULL DEFAULT 0,
  duplicate_external_keys integer NOT NULL DEFAULT 0,
  api_empty_responses integer NOT NULL DEFAULT 0,
  portal_fallbacks integer NOT NULL DEFAULT 0,
  value_conflicts integer NOT NULL DEFAULT 0,
  requests integer NOT NULL DEFAULT 0,
  retries integer NOT NULL DEFAULT 0,
  bytes bigint NOT NULL DEFAULT 0,
  oldest_record text,
  newest_record text,
  started_at text NOT NULL,
  finished_at text,
  status text NOT NULL CHECK (status IN ('running','complete','failed')),
  error text,
  PRIMARY KEY (run_id, collector, scope)
);
CREATE INDEX IF NOT EXISTS institutional_metrics_collector ON ${S}.institutional_collector_metrics(collector, started_at, status);
`
// commitments: colunas que faltam e constraints, depois do que já depende dele (institutional_contracts)
+ `
ALTER TABLE ${S}.commitments
  ADD COLUMN IF NOT EXISTS source_system text,
  ADD COLUMN IF NOT EXISTS source_commitment_id text,
  ADD COLUMN IF NOT EXISTS commitment_number text,
  ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'BRL',
  ADD COLUMN IF NOT EXISTS value_scale integer NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS link_evidence text,
  ADD COLUMN IF NOT EXISTS source_record_id text;
`
+ guard('commitments_pkey', `ALTER TABLE ${S}.commitments ADD CONSTRAINT commitments_pkey PRIMARY KEY (id);`)
+ guard('commitments_supplier_fk', `ALTER TABLE ${S}.commitments ADD CONSTRAINT commitments_supplier_fk FOREIGN KEY (supplier_id) REFERENCES ${S}.suppliers(id);`)
+ guard('commitments_contract_fk', `ALTER TABLE ${S}.commitments ADD CONSTRAINT commitments_contract_fk FOREIGN KEY (contract_id) REFERENCES ${S}.institutional_contracts(id);`)
+ guard('commitments_source_unique', `ALTER TABLE ${S}.commitments ADD CONSTRAINT commitments_source_unique UNIQUE (source_system,source_commitment_id);`)
+ guard('commitments_institution_check', `ALTER TABLE ${S}.commitments ADD CONSTRAINT commitments_institution_check CHECK (institution IN ('CAMARA','SENADO'));`)
+ `
CREATE INDEX IF NOT EXISTS commitments_contract ON ${S}.commitments(contract_id,commitment_year);

-- financial_movements já existia (migrado da era SQLite, ~48 mil linhas) com apenas
-- id/commitment_id/occurred_at/movement_year/amount_signed_scaled/phase; CREATE TABLE
-- IF NOT EXISTS seria no-op, então o resto das colunas/constraints é adicionado via
-- ALTER, igual ao tratamento já dado a institutional_contracts/commitments.
CREATE TABLE IF NOT EXISTS ${S}.financial_movements (
  id text,
  commitment_id text,
  occurred_at text,
  movement_year integer,
  amount_signed_scaled bigint,
  phase text
);
ALTER TABLE ${S}.financial_movements
  ADD COLUMN IF NOT EXISTS source_system text,
  ADD COLUMN IF NOT EXISTS source_movement_id text,
  ADD COLUMN IF NOT EXISTS movement_kind text,
  ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'BRL',
  ADD COLUMN IF NOT EXISTS value_scale integer NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS restos_a_pagar boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS source_record_id text;
`
+ guard('financial_movements_pkey', `ALTER TABLE ${S}.financial_movements ADD CONSTRAINT financial_movements_pkey PRIMARY KEY (id);`)
+ guard('financial_movements_commitment_fk', `ALTER TABLE ${S}.financial_movements ADD CONSTRAINT financial_movements_commitment_fk FOREIGN KEY (commitment_id) REFERENCES ${S}.commitments(id);`)
+ guard('financial_movements_phase_check', `ALTER TABLE ${S}.financial_movements ADD CONSTRAINT financial_movements_phase_check CHECK (phase IN ('commitment','liquidation','payment'));`)
+ guard('financial_movements_value_scale_check', `ALTER TABLE ${S}.financial_movements ADD CONSTRAINT financial_movements_value_scale_check CHECK (value_scale BETWEEN 0 AND 6);`)
+ guard('financial_movements_source_unique', `ALTER TABLE ${S}.financial_movements ADD CONSTRAINT financial_movements_source_unique UNIQUE (source_system, source_movement_id);`)
+ guard('financial_movements_source_record_fk', `ALTER TABLE ${S}.financial_movements ADD CONSTRAINT financial_movements_source_record_fk FOREIGN KEY (source_record_id) REFERENCES ${S}.institutional_source_records(id);`)
+ `
CREATE INDEX IF NOT EXISTS financial_movements_commitment ON ${S}.financial_movements(commitment_id, phase, movement_year);

CREATE TABLE IF NOT EXISTS ${S}.financial_reconciliation_issues (
  id text PRIMARY KEY,
  institution text NOT NULL CHECK (institution IN ('CAMARA','SENADO')),
  contract_id text REFERENCES ${S}.institutional_contracts(id),
  commitment_id text REFERENCES ${S}.commitments(id),
  source_system text NOT NULL,
  issue_kind text NOT NULL,
  expected_scaled bigint,
  observed_scaled bigint,
  value_scale integer NOT NULL DEFAULT 2 CHECK (value_scale BETWEEN 0 AND 6),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','accepted_limitation')),
  evidence jsonb NOT NULL DEFAULT '{}'::jsonb,
  observed_at text NOT NULL,
  UNIQUE (source_system, issue_kind, commitment_id)
);
CREATE INDEX IF NOT EXISTS financial_reconciliation_open ON ${S}.financial_reconciliation_issues(status, institution, issue_kind);
`;

export async function ensureInstitutionalFinanceSchema(pool: Pool): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(INSTITUTIONAL_FINANCE_SCHEMA_SQL);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
