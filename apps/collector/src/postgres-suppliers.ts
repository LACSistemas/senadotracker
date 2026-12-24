import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { canStrongMatchSupplierIdentifier, normalizeSupplierIdentifier, searchText } from '@senadotracker/domain';

const stableId = (prefix: string, ...parts: string[]) => `${prefix}_${createHash('sha256').update(parts.join('\u001f')).digest('hex').slice(0, 32)}`;

export interface ResolveSupplierInput {
  document: string | null | undefined;
  name: string | null | undefined;
  source: string;
  sourceRecordId: string;
  institution: 'CAMARA' | 'SENADO';
  role: 'INSTITUTIONAL_TENDER' | 'INSTITUTIONAL_CONTRACT' | 'INSTITUTIONAL_PAYMENT';
  observedAt: string;
}

export async function queueSupplierIdentityReviewPg(client: PoolClient, input: { source: string; sourceRecordId: string; document: string | null | undefined; name?: string | null; reason?: string; observedAt: string }): Promise<string> {
  const identity = normalizeSupplierIdentifier(input.document ?? '');
  const status = identity.validationStatus === 'valid' ? 'conflict' : identity.validationStatus;
  const id = stableId('supplier_review', input.source, input.sourceRecordId, status);
  await client.query(
    `INSERT INTO civica_finance_poc.supplier_identity_review_queue(id,source,source_record_id,raw_identifier,normalized_identifier,validation_status,reason,status,evidence,created_at,resolved_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,'pending',$8,$9,NULL)
     ON CONFLICT(source,source_record_id,validation_status) DO UPDATE SET raw_identifier=excluded.raw_identifier,normalized_identifier=excluded.normalized_identifier,reason=excluded.reason,evidence=excluded.evidence`,
    [id, input.source, input.sourceRecordId, input.document ?? null, identity.normalizedValue || null, status,
      input.reason ?? `Identificador ${status}; revisão manual necessária`,
      { name: input.name ?? null, normalizationVersion: identity.normalizationVersion, type: identity.type },
      input.observedAt],
  );
  return id;
}

export async function resolveStrongSupplierPg(client: PoolClient, input: ResolveSupplierInput): Promise<{ supplierId: string; created: boolean } | null> {
  if (!input.document) return null;
  const identity = normalizeSupplierIdentifier(input.document);
  if (!canStrongMatchSupplierIdentifier(identity)) {
    await queueSupplierIdentityReviewPg(client, { source: input.source, sourceRecordId: input.sourceRecordId, document: input.document, name: input.name ?? null, observedAt: input.observedAt });
    return null;
  }
  const key = `${identity.type}:${identity.countryCode ?? ''}:${identity.normalizedValue}`;
  const id = stableId('sup', key);
  const identifierId = stableId('sid', key);
  const existing = (await client.query(
    `SELECT supplier_id FROM civica_finance_poc.supplier_identifiers WHERE identifier_type=$1 AND normalized_value=$2 AND country_code IS NOT DISTINCT FROM $3 AND validation_status='valid'`,
    [identity.type, identity.normalizedValue, identity.countryCode ?? null],
  )).rows[0];
  if (existing && String(existing.supplier_id) !== id) {
    await queueSupplierIdentityReviewPg(client, { source: input.source, sourceRecordId: input.sourceRecordId, document: input.document, name: input.name ?? null, reason: 'Identificador forte já associado a outra entidade', observedAt: input.observedAt });
    return null;
  }
  const created = !(await client.query('SELECT 1 FROM civica_finance_poc.suppliers WHERE id=$1', [id])).rows.length;
  const name = String(input.name ?? '').trim() || null;
  await client.query(
    `INSERT INTO civica_finance_poc.suppliers(id,canonical_name,entity_kind,identity_status,created_at,updated_at) VALUES ($1,$2,$3,'confirmed',$4,$4)
     ON CONFLICT(id) DO UPDATE SET canonical_name=coalesce(civica_finance_poc.suppliers.canonical_name,excluded.canonical_name),updated_at=excluded.updated_at`,
    [id, name, identity.type === 'cpf' ? 'individual' : 'company', input.observedAt],
  );
  await client.query(
    `INSERT INTO civica_finance_poc.supplier_identifiers(id,supplier_id,identifier_type,raw_value,normalized_value,country_code,is_masked,validation_status,normalization_version,valid_from,valid_to,source,source_record_id,created_at)
     VALUES ($1,$2,$3,$4,$5,$6,'0','valid',$7,NULL,NULL,$8,$9,$10) ON CONFLICT(id) DO NOTHING`,
    [identifierId, id, identity.type, identity.rawValue, identity.normalizedValue, identity.countryCode ?? null, identity.normalizationVersion, input.source, input.sourceRecordId, input.observedAt],
  );
  await client.query(
    `INSERT INTO civica_finance_poc.supplier_identifier_observations(supplier_identifier_id,raw_value,source,source_record_id,first_seen_at,last_seen_at) VALUES ($1,$2,$3,$4,$5,$5)
     ON CONFLICT(supplier_identifier_id,source,source_record_id) DO UPDATE SET last_seen_at=excluded.last_seen_at`,
    [identifierId, identity.rawValue, input.source, input.sourceRecordId, input.observedAt],
  );
  if (name) {
    const search = searchText(name);
    const nameId = stableId('sname', id, search);
    await client.query(
      `INSERT INTO civica_finance_poc.supplier_names(id,supplier_id,name,search_name,is_canonical,valid_from,valid_to,source,source_record_id,first_seen_at,last_seen_at)
       VALUES ($1,$2,$3,$4,$5,NULL,NULL,$6,$7,$8,$8) ON CONFLICT(id) DO UPDATE SET last_seen_at=excluded.last_seen_at`,
      [nameId, id, name, search, created ? '1' : '0', input.source, input.sourceRecordId, input.observedAt],
    );
  }
  await client.query(
    `INSERT INTO civica_finance_poc.supplier_roles(supplier_id,role,institution,first_seen_at,last_seen_at,source,source_record_id) VALUES ($1,$2,$3,$4,$4,$5,$6)
     ON CONFLICT(supplier_id,role,institution,source,source_record_id) DO UPDATE SET last_seen_at=excluded.last_seen_at`,
    [id, input.role, input.institution, input.observedAt, input.source, input.sourceRecordId],
  );
  return { supplierId: id, created };
}
