import type { StartVisitCycle } from '../../src/modules/job-cards/meeting-resolution.js';

// Test-only representation of the first two members. The FK/identity
// contract for a production ledger remains a separate migration.
export const startFixtureCycle: StartVisitCycle = async (client, input) => {
  const result = await client.query(`INSERT INTO eng_fixture_cycles
    (organization_id, root_id, child_id, resolution_id)
    SELECT r.organization_id, r.job_card_id, r.follow_up_job_card_id, r.id
      FROM job_card_meeting_submission_resolutions r
      JOIN job_cards j ON j.id=r.follow_up_job_card_id AND j.organization_id=r.organization_id
      JOIN job_cards root ON root.id=r.job_card_id AND root.organization_id=r.organization_id
     WHERE r.organization_id=$1 AND r.job_card_id=$2 AND r.follow_up_job_card_id=$3 AND r.id=$4
       AND r.resolution_kind='APPROVE' AND root.status='COMPLETED'
       AND j.customer_id=root.customer_id AND j.source_job_card_id=root.id AND j.engagement_kind='FOLLOW_UP'`,
  [input.organizationId, input.rootId, input.childId, input.resolutionId]);
  if (result.rowCount !== 1) throw new Error('Expected a completed root and its actual child');
};
