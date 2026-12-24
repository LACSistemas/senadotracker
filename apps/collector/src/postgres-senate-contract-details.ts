import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { PostgresCollectorStore } from './postgres-collector.ts';
import { resolveStrongSupplierPg } from './postgres-suppliers.ts';
import { parseSenateContractPortal, type SenatePortalDetails } from './senate-contract-details.ts';
import { InstitutionalHttp } from './institutional-http.ts';
import { isoDate, requireArray, requireRecord, scaledDecimal, stableInstitutionalId } from './institutional-normalize.ts';
import { checkpointPg, emptyInstitutionalMetrics, finishInstitutionalMetricsPg, persistInstitutionalRawPg, stageInstitutionalSourceRecordPg, startInstitutionalMetricsPg } from './postgres-institutional-run.ts';

const api = 'https://adm.senado.gov.br/adm-dadosabertos/api/v1/contratacoes';
const portal = 'https://www6g.senado.leg.br/transparencia/licitacoes-e-contratos/contratos';
const field = (row: Record<string, unknown>, ...keys: string[]) => { for (const key of keys) if (row[key] !== null && row[key] !== undefined && String(row[key]).trim()) return String(row[key]).trim(); return null; };
const safeDate = (value: unknown) => String(value ?? '').startsWith('9999-') ? null : isoDate(value);

export interface SenateContractDetailOptions { rawDirectory?: string; ids?: string[]; limit?: number | null; force?: boolean; http?: InstitutionalHttp; progress?: (message: string) => void }
interface BillingChildren { commitments: Record<string, unknown>[]; documents: Record<string, unknown>[] }
interface CollectedContract { contract: Record<string, unknown>; externalId: string; fetchedAt: string; rawId: string; items: Record<string, unknown>[]; amendments: Record<string, unknown>[]; apiBillings: Record<string, unknown>[]; billingChildren: Map<string, BillingChildren>; portal: SenatePortalDetails; completeness: string }

async function pendingContracts(client: PoolClient, limit: number, force: boolean) {
  const guard = force ? '' : `AND NOT EXISTS(SELECT 1 FROM civica_finance_poc.institutional_source_records done WHERE done.source_system='senado_adm_detail' AND done.entity_type='contract_detail' AND done.external_key=substr(c.source_contract_id,11) AND done.fetched_at>=origin.fetched_at)`;
  return (await client.query(
    `SELECT c.* FROM civica_finance_poc.institutional_contracts c JOIN civica_finance_poc.institutional_source_records origin ON origin.id=c.source_record_id
     WHERE c.source_system='senado_adm' AND c.source_contract_id LIKE 'contratos:%' ${guard}
     ORDER BY c.source_updated_at DESC NULLS LAST,c.contract_year DESC NULLS LAST LIMIT $1`,
    [limit],
  )).rows;
}

export async function collectSenateContractDetailsPostgres(options: SenateContractDetailOptions) {
  const store = new PostgresCollectorStore(); await store.assertTarget();
  const rawDirectory = options.rawDirectory ?? (process.env.SENADOTRACKER_DATA_DIR ?? 'data');
  const selected = options.ids?.length
    ? await Promise.all(options.ids.map(async externalId => {
        const row = (await store.query(`SELECT * FROM civica_finance_poc.institutional_contracts WHERE source_system='senado_adm' AND (id=$1 OR source_contract_id=$2)`, [externalId, `contratos:${externalId}`])).rows[0];
        return row ?? { id: stableInstitutionalId('contract', 'senado_adm', 'contratos', externalId), source_contract_id: `contratos:${externalId}`, supplier_id: null, fetched_at: null };
      }))
    : await store.transaction(client => pendingContracts(client, options.limit ?? 25, Boolean(options.force)));
  if (!selected.length) { await store.pool.end(); return { skipped: true, reason: 'up-to-date' }; }

  const scope = 'contract-details';
  const runId = `pg:senado:${randomUUID()}`;
  await store.query(`INSERT INTO civica.ingestion_runs(id,source,started_at,status,parser_version,roster_complete) VALUES($1,'senado',$2,'running','collector-pg-senate-contract-details-v1',0)`, [runId, new Date().toISOString()]);
  const metrics = emptyInstitutionalMetrics();
  const http = options.http ?? new InstitutionalHttp({ delayMs: 160 });
  await store.transaction(async client => { await startInstitutionalMetricsPg(client, runId, 'senate-contract-details', scope); await checkpointPg(client, 'senate-contract-details', scope, { status: 'running' }); });
  try {
    const collected: CollectedContract[] = [];
    for (const contract of selected) {
      const externalId = String(contract.source_contract_id).replace(/^contratos:/, '');
      const responses = await Promise.all([
        http.bytes(`${api}/contratos/${externalId}/itens`).catch(() => null),
        http.bytes(`${api}/contratos/${externalId}/aditivos`).catch(() => null),
        http.bytes(`${api}/contratos/${externalId}/garantias`).catch(() => null),
        http.bytes(`${api}/contratos/${externalId}/pagamentos`).catch(() => null),
        http.bytes(`${portal}/${externalId}`, { Accept: 'text/html' }),
        http.bytes(`${portal}/${externalId}/pagamentos/`, { Accept: 'text/html' }).catch(() => null),
      ]);
      const raws = await store.transaction(async client => Promise.all(responses.map(response => response ? persistInstitutionalRawPg(client, runId, rawDirectory, response) : null)));
      const items = responses[0] ? requireArray(JSON.parse(new TextDecoder().decode(responses[0].bytes)), 'itens').map(row => requireRecord(row, 'item')) : [];
      const amendments = responses[1] ? requireArray(JSON.parse(new TextDecoder().decode(responses[1].bytes)), 'aditivos').map(row => requireRecord(row, 'aditivo')) : [];
      const apiBillings = responses[3] ? requireArray(JSON.parse(new TextDecoder().decode(responses[3].bytes)), 'pagamentos').map(row => requireRecord(row, 'pagamento')) : [];
      const billingChildren = new Map<string, BillingChildren>();
      for (const billing of apiBillings) {
        const billingId = field(billing, 'id');
        if (!billingId) continue;
        const [commitmentResponse, documentResponse] = await Promise.all([
          http.bytes(`${api}/contratos/${externalId}/pagamentos/${billingId}/empenhos`).catch(() => null),
          http.bytes(`${api}/contratos/${externalId}/pagamentos/${billingId}/documentos_fiscais`).catch(() => null),
        ]);
        const commitments = commitmentResponse ? requireArray(JSON.parse(new TextDecoder().decode(commitmentResponse.bytes)), 'empenhos').map(row => requireRecord(row)) : [];
        const documents = documentResponse ? requireArray(JSON.parse(new TextDecoder().decode(documentResponse.bytes)), 'documentos fiscais').map(row => requireRecord(row)) : [];
        billingChildren.set(billingId, { commitments, documents });
        for (const response of [commitmentResponse, documentResponse]) if (response) { await store.transaction(client => persistInstitutionalRawPg(client, runId, rawDirectory, response)); metrics.requests++; metrics.bytes += response.bytes.length; }
        metrics.recordsFetched += commitments.length + documents.length;
      }
      const portalDetails = parseSenateContractPortal(new TextDecoder().decode(responses[4]!.bytes), responses[5] ? new TextDecoder().decode(responses[5].bytes) : '');
      const completeness = apiBillings.length ? 'complete' : portalDetails.billings.length ? 'empty_but_portal_has_data' : 'api_empty';
      if (!apiBillings.length) metrics.apiEmptyResponses++;
      if (completeness === 'empty_but_portal_has_data') metrics.portalFallbacks++;
      collected.push({ contract, externalId, fetchedAt: responses[4]!.fetchedAt, rawId: raws[4]!.rawId, items, amendments, apiBillings, billingChildren, portal: portalDetails, completeness });
      metrics.requests += responses.length; metrics.bytes += responses.reduce((sum, response) => sum + (response?.bytes.length ?? 0), 0); metrics.recordsFetched += items.length + amendments.length + (apiBillings.length || portalDetails.billings.length) + portalDetails.commitments.length;
      options.progress?.(`${externalId}: ${items.length} itens, ${amendments.length} aditivos, ${apiBillings.length || portalDetails.billings.length} cobranças (${completeness})`);
    }

    await store.transaction(async client => {
      const now = new Date().toISOString();
      await client.query(
        `INSERT INTO civica_finance_poc.institutional_collection_batches(id,institution,source_system,dataset,period_from,period_to,published_at,availability,record_count,reconciliation) VALUES ($1,'SENADO','senado_adm_detail','contract_details',NULL,NULL,$2,$3,$4,$5)`,
        [runId, now, collected.some(row => row.completeness !== 'complete') ? 'partial' : 'available', metrics.recordsFetched, metrics],
      );
      for (const entry of collected) {
        const record = await stageInstitutionalSourceRecordPg(client, { batchId: runId, sourceSystem: 'senado_adm_detail', entityType: 'contract_detail', externalKey: entry.externalId, payload: { items: entry.items, amendments: entry.amendments, apiBillings: entry.apiBillings, billingChildren: Object.fromEntries(entry.billingChildren), portal: entry.portal, completeness: entry.completeness }, fetchedAt: entry.fetchedAt, rawId: entry.rawId });
        const supplier = await resolveStrongSupplierPg(client, { document: entry.portal.supplierDocument, name: entry.portal.supplierName, source: 'senado_portal', sourceRecordId: record.id, institution: 'SENADO', role: 'INSTITUTIONAL_CONTRACT', observedAt: entry.fetchedAt });
        const tenderId = entry.portal.tenderNumber ? ((await client.query(`SELECT id FROM civica_finance_poc.tenders WHERE institution='SENADO' AND tender_number=$1 LIMIT 1`, [entry.portal.tenderNumber])).rows[0]?.id ?? null) : null;
        await client.query(
          // Garante a linha antes do UPDATE coalesce abaixo; se já existir (migrada da era
          // SQLite ou criada pelo collector de procurement), não sobrescreve nada aqui.
          `INSERT INTO civica_finance_poc.institutional_contracts(id,institution,source_system,source_contract_id,currency,value_scale,current_value_semantics,fetched_at,source_record_id) VALUES ($1,'SENADO','senado_adm',$2,'BRL',2,'registro histórico de suporte recuperado pelo detalhe oficial',$3,$4) ON CONFLICT(id) DO NOTHING`,
          [String(entry.contract.id), `contratos:${entry.externalId}`, entry.fetchedAt, record.id],
        );
        await client.query(
          `UPDATE civica_finance_poc.institutional_contracts SET tender_id=coalesce($1,tender_id),supplier_id=coalesce($2,supplier_id),contract_number=coalesce($3,contract_number),contract_year=coalesce($4,contract_year),object=coalesce($5,object),process_number=coalesce($6,process_number),signed_at=coalesce($7,signed_at),published_at=coalesce($8,published_at),start_at=coalesce($9,start_at),current_end_at=coalesce($10,current_end_at),current_published_value_scaled=coalesce($11,current_published_value_scaled),current_value_semantics=CASE WHEN $11::bigint IS NULL THEN current_value_semantics ELSE 'valor global publicado na página oficial; não representa pagamento' END,fetched_at=$12 WHERE id=$13`,
          [tenderId == null ? null : String(tenderId), supplier?.supplierId ?? null, entry.portal.contractNumber, entry.portal.contractYear, entry.portal.object, entry.portal.processNumber, entry.portal.signedAt, entry.portal.publishedAt, entry.portal.startAt, entry.portal.currentEndAt, entry.portal.currentValueScaled, entry.fetchedAt, String(entry.contract.id)],
        );
        for (const row of entry.items) {
          const sourceId = field(row, 'id'); if (!sourceId) continue;
          await client.query(
            `INSERT INTO civica_finance_poc.contract_items(id,contract_id,tender_item_id,source_system,source_item_id,description,quantity_scaled,quantity_scale,unit_value_scaled,total_value_scaled,value_scale,source_record_id) VALUES ($1,$2,NULL,'senado_adm_detail',$3,$4,$5,0,NULL,NULL,2,$6) ON CONFLICT(source_system,source_item_id) DO UPDATE SET description=excluded.description,quantity_scaled=excluded.quantity_scaled,source_record_id=excluded.source_record_id`,
            [stableInstitutionalId('contract_item', 'senado_adm', sourceId), String(entry.contract.id), sourceId, field(row, 'descricao'), scaledDecimal(field(row, 'quantidade'), 0), record.id],
          );
          metrics.recordsInserted++;
        }
        for (const row of entry.amendments) {
          const sourceId = field(row, 'id'); if (!sourceId) continue;
          await client.query(
            `INSERT INTO civica_finance_poc.contract_amendments(id,contract_id,source_system,source_amendment_id,amendment_number,kind,description,signed_at,published_at,start_at,end_at,currency,added_value_scaled,suppressed_value_scaled,resulting_value_scaled,value_scale,source_record_id) VALUES ($1,$2,'senado_adm_detail',$3,$4,$5,$6,$7,$8,NULL,NULL,'BRL',NULL,NULL,$9,2,$10) ON CONFLICT(source_system,source_amendment_id) DO UPDATE SET amendment_number=excluded.amendment_number,signed_at=excluded.signed_at,published_at=excluded.published_at,resulting_value_scaled=excluded.resulting_value_scaled,source_record_id=excluded.source_record_id`,
            [stableInstitutionalId('amendment', 'senado_adm', sourceId), String(entry.contract.id), sourceId, field(row, 'numero'), 'semântica do valor não publicada no DTO', null, safeDate(row.data_assinatura), safeDate(row.data_publicacao), scaledDecimal(field(row, 'valor')), record.id],
          );
          metrics.recordsInserted++;
        }
        const billings = entry.apiBillings.length
          ? entry.apiBillings.map(row => ({ id: field(row, 'id')!, billedAt: safeDate(row.data), billedValueScaled: scaledDecimal(field(row, 'valor_cobrado')), penaltyValueScaled: scaledDecimal(field(row, 'multa')), glossValueScaled: scaledDecimal(field(row, 'glosa')), documentNumber: null as string | null, documentIssuedAt: null as string | null }))
          : entry.portal.billings;
        for (const billing of billings) {
          if (!billing.id) continue;
          const billingId = stableInstitutionalId('billing', 'senado_adm', entry.externalId, billing.id);
          await client.query(
            `INSERT INTO civica_finance_poc.contract_billings(id,contract_id,source_system,source_billing_id,reference_period,billed_at,currency,billed_value_scaled,penalty_value_scaled,withheld_value_scaled,gloss_value_scaled,value_scale,status,source_record_id) VALUES ($1,$2,'senado_adm_detail',$3,NULL,$4,'BRL',$5,$6,NULL,$7,2,$8,$9) ON CONFLICT(source_system,source_billing_id) DO UPDATE SET billed_at=excluded.billed_at,billed_value_scaled=excluded.billed_value_scaled,penalty_value_scaled=excluded.penalty_value_scaled,gloss_value_scaled=excluded.gloss_value_scaled,status=excluded.status,source_record_id=excluded.source_record_id`,
            [billingId, String(entry.contract.id), `${entry.externalId}:${billing.id}`, billing.billedAt, billing.billedValueScaled, billing.penaltyValueScaled, billing.glossValueScaled, entry.completeness === 'complete' ? 'api' : 'portal_fallback', record.id],
          );
          if ('documentNumber' in billing && billing.documentNumber) {
            await client.query(
              `INSERT INTO civica_finance_poc.fiscal_documents(id,billing_id,contract_id,source_system,source_document_id,document_type,document_number,issued_at,currency,document_value_scaled,value_scale,official_url,source_record_id) VALUES ($1,$2,$3,'senado_adm_detail',$4,'documento fiscal',$5,$6,'BRL',NULL,2,NULL,$7) ON CONFLICT(source_system,source_document_id) DO UPDATE SET billing_id=excluded.billing_id,issued_at=excluded.issued_at,source_record_id=excluded.source_record_id`,
              [stableInstitutionalId('fiscal', 'senado_adm', entry.externalId, billing.documentNumber), billingId, String(entry.contract.id), `${entry.externalId}:${billing.documentNumber}`, billing.documentNumber, billing.documentIssuedAt, record.id],
            );
          }
          const children = entry.billingChildren.get(billing.id);
          for (const document of children?.documents ?? []) {
            const documentId = field(document, 'id', 'numero'); if (!documentId) continue;
            await client.query(
              `INSERT INTO civica_finance_poc.fiscal_documents(id,billing_id,contract_id,source_system,source_document_id,document_type,document_number,issued_at,currency,document_value_scaled,value_scale,official_url,source_record_id) VALUES ($1,$2,$3,'senado_adm_detail',$4,'documento fiscal',$5,$6,'BRL',NULL,2,NULL,$7) ON CONFLICT(source_system,source_document_id) DO UPDATE SET billing_id=excluded.billing_id,issued_at=excluded.issued_at,source_record_id=excluded.source_record_id`,
              [stableInstitutionalId('fiscal', 'senado_adm', entry.externalId, documentId), billingId, String(entry.contract.id), `${entry.externalId}:${documentId}`, field(document, 'numero'), safeDate(document.data_emissao), record.id],
            );
          }
          for (const commitment of children?.commitments ?? []) {
            const commitmentIdSource = field(commitment, 'id', 'numero'); if (!commitmentIdSource) continue;
            const number = field(commitment, 'numero') ?? commitmentIdSource;
            const year = Number(/20\d{2}/.exec(number)?.[0] ?? String(entry.contract.contract_year ?? '')) || null;
            await client.query(
              `INSERT INTO civica_finance_poc.commitments(id,institution,source_system,source_commitment_id,contract_id,supplier_id,commitment_number,commitment_year,issued_at,currency,committed_value_scaled,value_scale,status,link_evidence,source_record_id) VALUES ($1,'SENADO','senado_adm_detail',$2,$3,$4,$5,$6,NULL,'BRL',$7,2,'api',$8,$9) ON CONFLICT(id) DO UPDATE SET source_system=excluded.source_system,source_commitment_id=excluded.source_commitment_id,contract_id=excluded.contract_id,supplier_id=excluded.supplier_id,commitment_number=excluded.commitment_number,committed_value_scaled=excluded.committed_value_scaled,source_record_id=excluded.source_record_id`,
              [stableInstitutionalId('commitment', 'senado_adm', entry.externalId, commitmentIdSource), `${entry.externalId}:${commitmentIdSource}`, String(entry.contract.id), entry.contract.supplier_id == null ? null : String(entry.contract.supplier_id), number, year, scaledDecimal(field(commitment, 'valor_empenhado')), `${api}/contratos/${entry.externalId}/pagamentos/${billing.id}/empenhos`, record.id],
            );
          }
          metrics.recordsInserted++;
        }
        for (const commitment of entry.portal.commitments) {
          const sourceId = `${entry.externalId}:${commitment.number}`;
          const commitmentId = stableInstitutionalId('commitment', 'senado_portal', sourceId);
          await client.query(
            `INSERT INTO civica_finance_poc.commitments(id,institution,source_system,source_commitment_id,contract_id,supplier_id,commitment_number,commitment_year,issued_at,currency,committed_value_scaled,value_scale,status,link_evidence,source_record_id) VALUES ($1,'SENADO','senado_portal',$2,$3,$4,$5,$6,NULL,'BRL',$7,2,'portal_fallback',$8,$9) ON CONFLICT(id) DO UPDATE SET source_system=excluded.source_system,source_commitment_id=excluded.source_commitment_id,contract_id=excluded.contract_id,supplier_id=excluded.supplier_id,commitment_number=excluded.commitment_number,committed_value_scaled=excluded.committed_value_scaled,status=excluded.status,source_record_id=excluded.source_record_id`,
            [commitmentId, sourceId, String(entry.contract.id), entry.contract.supplier_id == null ? null : String(entry.contract.supplier_id), commitment.number, commitment.year, commitment.committedValueScaled, `${portal}/${entry.externalId}/pagamentos/`, record.id],
          );
          if (commitment.liquidatedValueScaled !== null) {
            await client.query(
              `INSERT INTO civica_finance_poc.financial_movements(id,commitment_id,source_system,source_movement_id,phase,movement_kind,movement_year,occurred_at,currency,amount_signed_scaled,value_scale,restos_a_pagar,source_record_id) VALUES ($1,$2,'senado_portal',$3,'liquidation','agregado publicado no contrato',$4,NULL,'BRL',$5,2,false,$6) ON CONFLICT(id) DO UPDATE SET source_system=excluded.source_system,source_movement_id=excluded.source_movement_id,movement_kind=excluded.movement_kind,amount_signed_scaled=excluded.amount_signed_scaled,source_record_id=excluded.source_record_id`,
              [stableInstitutionalId('movement', 'senado_portal', sourceId, 'liquidated'), commitmentId, `${sourceId}:liquidated`, commitment.year, commitment.liquidatedValueScaled, record.id],
            );
          }
          metrics.recordsInserted++;
        }
      }
      await client.query(`INSERT INTO civica_finance_poc.active_institutional_publications VALUES ('SENADO','senado_adm_detail','contract_details',$1) ON CONFLICT(institution,source_system,dataset) DO UPDATE SET batch_id=excluded.batch_id`, [runId]);
      await client.query(`UPDATE civica.ingestion_runs SET status='published',finished_at=$1,expected_count=$2,roster_complete=1,reconciliation_json=$3 WHERE id=$4`, [now, metrics.recordsFetched, metrics, runId]);
      await finishInstitutionalMetricsPg(client, runId, 'senate-contract-details', scope, metrics, 'complete');
      await checkpointPg(client, 'senate-contract-details', scope, { status: 'complete', metadata: { runId, contracts: collected.length } });
    });
    await store.pool.end();
    return { runId, contracts: collected.length, metrics };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await store.transaction(async client => { try { await finishInstitutionalMetricsPg(client, runId, 'senate-contract-details', scope, metrics, 'failed', message); } catch {} await checkpointPg(client, 'senate-contract-details', scope, { status: 'failed', error: message }); }).catch(() => {});
    await store.query(`UPDATE civica.ingestion_runs SET status='failed',finished_at=$1,error=$2 WHERE id=$3`, [new Date().toISOString(), message, runId]).catch(() => {});
    await store.pool.end();
    throw error;
  }
}
