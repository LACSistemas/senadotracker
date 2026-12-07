import type { Pool, PoolClient } from 'pg';

/**
 * Schema `civica_elections_poc` (extensão): histórico territorial de votação ("Votações"), além do que
 * já existe (`elections`/`candidacies`/`electoral_assets`). `municipality_crosswalk` traduz o código de
 * município do TSE (`CD_MUNICIPIO`, próprio, != IBGE) para `ibge7` via nome normalizado + UF (ver
 * `apps/collector/src/elections-territory.ts`); `tse_territorial_votes` guarda só candidatos cuja
 * candidatura já está `confirmed` em `candidacies` (ligados a uma pessoa rastreada) — nunca o universo
 * total de candidatos (orçamento de armazenamento).
 */
type Queryable = Pick<Pool | PoolClient, 'query'>;

export const ELECTIONS_TERRITORY_SCHEMA_SQL = [
  `CREATE TABLE IF NOT EXISTS civica_elections_poc.municipality_crosswalk (
    uf text NOT NULL, tse_code text NOT NULL, tse_names jsonb NOT NULL,
    ibge7 integer, ibge_name text, match_method text NOT NULL CHECK (match_method IN ('exact','loose','manual','foreign','transit','none')),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (uf, tse_code))`,
  `CREATE INDEX IF NOT EXISTS municipality_crosswalk_ibge7_idx ON civica_elections_poc.municipality_crosswalk (ibge7)`,
  `CREATE TABLE IF NOT EXISTS civica_elections_poc.tse_territorial_votes (
    year integer NOT NULL, uf text NOT NULL, tse_municipality_code text NOT NULL, zone_number integer NOT NULL,
    sequence_id text NOT NULL, person_id text NOT NULL REFERENCES civica.people(id), office text NOT NULL, ibge7 integer, votes integer NOT NULL,
    PRIMARY KEY (year, uf, tse_municipality_code, zone_number, sequence_id))`,
  `CREATE INDEX IF NOT EXISTS tse_territorial_votes_person_idx ON civica_elections_poc.tse_territorial_votes (person_id, year)`,
  `CREATE INDEX IF NOT EXISTS tse_territorial_votes_ibge7_idx ON civica_elections_poc.tse_territorial_votes (ibge7)`,
];

/** DDL com `IF NOT EXISTS` ainda trava tabela: só executa quando algo falta. */
export async function ensureElectionsTerritorySchema(db: Queryable) {
  const done = (await db.query(`SELECT (to_regclass('civica_elections_poc.municipality_crosswalk') IS NOT NULL AND to_regclass('civica_elections_poc.tse_territorial_votes') IS NOT NULL) ok`)).rows[0]?.ok;
  if (done) return;
  for (const sql of ELECTIONS_TERRITORY_SCHEMA_SQL) await db.query(sql);
}
