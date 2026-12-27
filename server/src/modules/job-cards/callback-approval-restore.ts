import type { PoolClient } from 'pg';
import { fieldApprovalIdentity, type FieldVerificationInput } from './field-verification.js';

type CallbackRow = {
  organization_id: string;
  job_card_id: string;
  contact_id: string;
  verified_at: Date;
  findings: string;
  proof: string;
  in_person: boolean | null;
  source: NonNullable<FieldVerificationInput['source']> | null;
  base_hash: unknown;
  intent_hash: string | null;
  receipt_hash: string | null;
  release_reason: string | null;
};

const inconsistent = () => new Error('CALLBACK_APPROVAL_INCONSISTENT');

// Run after the pinned structural guard. JSONB loses property order, so
// rebuild the same normalized input as parseFieldVerification, never hash
// the archive's serialization. The two saved hashes are outside evidence.
export async function assertRestoredCallbackApprovals(client: Pick<PoolClient, 'query'>, schema = 'public') {
  const ns = '"' + schema.replaceAll('"', '""') + '"';
  let after: [string, string] | null = null;
  const limit = 256;
  for (;;) {
    const { rows } = await client.query<CallbackRow>(`
      SELECT v.organization_id, v.job_card_id, v.contact_id, v.verified_at, v.findings, v.proof,
        v.evidence->'confirmedInPerson' = 'true'::jsonb AS in_person,
        v.evidence->'callbackSource' AS source, v.evidence->'callbackBaseHash' AS base_hash,
        i.request_hash AS intent_hash, p.request_hash AS receipt_hash,
        (SELECT pl.release_reason FROM ${ns}.job_outcome_plans pl
          WHERE pl.organization_id=v.organization_id AND pl.job_card_id=v.job_card_id
            AND pl.approval_intent_id=v.intent_id) AS release_reason
      FROM ${ns}.job_field_verifications v
      LEFT JOIN ${ns}.job_card_lifecycle_intents i
        ON (i.organization_id,i.job_card_id,i.id)=(v.organization_id,v.job_card_id,v.intent_id)
        AND i.command='APPROVE' AND i.state='COMPLETED' AND i.user_id=v.manager_id
        AND i.expected_version=v.job_version
      LEFT JOIN ${ns}.processed_actions p
        ON (p.organization_id,p.user_id,p.client_action_id,p.operation_key)=
           (i.organization_id,i.user_id,i.client_action_id,i.operation_key)
        AND p.status='completed'
      WHERE (v.evidence ? 'callbackSource' OR v.evidence ? 'callbackBaseHash')
        AND ($1::uuid IS NULL OR (v.organization_id,v.job_card_id)>($1::uuid,$2::uuid))
      ORDER BY v.organization_id,v.job_card_id LIMIT $3
    `, [after?.[0] ?? null, after?.[1] ?? null, limit]);
    for (const row of rows) {
      // An unbound pre-fix declaration cannot be certified by hashing itself.
      if (!row.source || typeof row.base_hash !== 'string' || !/^[0-9a-f]{64}$/.test(row.base_hash)) {
        throw inconsistent();
      }
      const { requestHash } = fieldApprovalIdentity(row.base_hash, {
        method: 'CUSTOMER_CALLBACK',
        contactId: row.contact_id,
        ...(row.in_person ? { confirmedInPerson: true } : {}),
        verifiedAt: row.verified_at.toISOString(),
        findings: row.findings,
        proof: row.proof,
        source: { kind: row.source.kind, description: row.source.description },
      }, row.release_reason ?? undefined);
      if (requestHash !== row.intent_hash || requestHash !== row.receipt_hash) throw inconsistent();
    }
    if (rows.length < limit) return;
    const last: CallbackRow = rows[rows.length - 1];
    after = [last.organization_id, last.job_card_id];
  }
}
