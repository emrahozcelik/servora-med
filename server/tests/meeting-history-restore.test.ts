import { describe, expect, it } from 'vitest';

import {
  confirmationDigest,
  MeetingHistoryRestoreError,
  proposalChangeEvidenceProjection,
  tipState,
  verifyChain,
  verifyConfirmation,
  type ConfirmationSnapshot,
  type ProposalChangeActivity,
} from '../src/modules/job-cards/meeting-history-restore.js';
import type { EngHistoryProposalFields } from '../src/modules/job-cards/meeting-history-evidence.js';

/**
 * ENG-2b §5 pure checks. Vectors are the fixed V1 confirmation inputs of the
 * physical model §6.1; each line is one digest input without a trailing newline.
 */
const VECTORS = [
  {
    text: '["opnex.eng-a2.1.routine-effect",1,"HELD","2026-12-03T07:30:00.000Z","DECISION_PENDING",null,"FOLLOW_UP","11111111-1111-4111-8111-111111111111","CONFIRM_ROUTINE_PLAN","ON_SITE",null,null,"22222222-2222-4222-8222-222222222222","SALES_MEETING","FLEXIBLE",7,null,"Europe/Istanbul",60]',
    sha: '816cda9379cc24578a4667da8ea6b48953c61334d2f1faaa44a9aed2abed18e3',
  },
  {
    text: '["opnex.eng-a2.1.routine-effect",1,"HELD","2026-12-03T07:30:00.000Z","DECISION_PENDING",null,"FOLLOW_UP","11111111-1111-4111-8111-111111111111","REQUEST_FOLLOW_UP","ON_SITE",null,"2026-12-10T08:00:00.000Z","22222222-2222-4222-8222-222222222222","SALES_MEETING","FIXED",null,"2026-12-10T08:00:00.000Z","Europe/Istanbul",60]',
    sha: '2bd1169601bfe46ebb80d52f39cdc866ccdb84edf0bb564867535234f15e69e6',
  },
  {
    text: '["opnex.eng-a2.1.routine-effect",1,"HELD","2026-12-03T07:30:00.000Z","DECISION_PENDING",null,"FOLLOW_UP","11111111-1111-4111-8111-111111111111","REQUEST_FOLLOW_UP","ON_SITE",null,"2026-12-10T08:15:00.000Z","22222222-2222-4222-8222-222222222222","SALES_MEETING","FIXED",null,"2026-12-10T08:15:00.000Z","Europe/Istanbul",60]',
    sha: 'd3b49846f67a45d7697f728cdf652e6371d97b73dead509123a27e67cb264ca5',
  },
] as const;

function snapshotFor(text: string, signature: string): ConfirmationSnapshot {
  const v = JSON.parse(text) as unknown[];
  return {
    confirmedEffectVersion: 5,
    confirmedEffectPolicyVersion: 1,
    confirmedEffectSignature: signature,
    confirmedEffectCanonicalInput: text,
    occurrence: v[2] as string,
    meetingAt: v[3] as string,
    typedOutcome: v[4] as string,
    notHeldReason: v[5] as string | null,
    engagementKind: v[6] as string,
    customerId: v[7] as string,
    followUpIntent: v[8] as string,
    requestedChannel: v[9] as string,
    preferredAt: v[10] as string | null,
    customerConfirmedAt: v[11] as string | null,
  };
}

function expectCategory(run: () => unknown, category: string) {
  let caught: unknown;
  try {
    run();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(MeetingHistoryRestoreError);
  expect((caught as MeetingHistoryRestoreError).category).toBe(category);
}

describe('ENG-2b confirmation restore check', () => {
  it('reproduces the three fixed V1 digests from the stored bytes', () => {
    for (const vector of VECTORS) expect(confirmationDigest(vector.text)).toBe(vector.sha);
    expect(VECTORS[1].sha).not.toBe(VECTORS[2].sha);
  });

  it('accepts every vector against matching snapshot columns and an empty quartet', () => {
    for (const vector of VECTORS) expect(verifyConfirmation(snapshotFor(vector.text, vector.sha))).toBe(true);
    const empty = snapshotFor(VECTORS[0].text, VECTORS[0].sha);
    expect(verifyConfirmation({
      ...empty,
      confirmedEffectVersion: null,
      confirmedEffectPolicyVersion: null,
      confirmedEffectSignature: null,
      confirmedEffectCanonicalInput: null,
    })).toBe(false);
  });

  it('rejects a semantically wrong record even when its digest is correct', () => {
    const base = snapshotFor(VECTORS[1].text, VECTORS[1].sha);
    for (const override of [
      { customerConfirmedAt: '2026-12-10T08:15:00.000Z' },
      { followUpIntent: 'CONFIRM_ROUTINE_PLAN' },
      { engagementKind: 'CUSTOMER_VISIT' },
      { customerId: '33333333-3333-4333-8333-333333333333' },
      { meetingAt: '2026-12-03T07:31:00.000Z' },
      { confirmedEffectPolicyVersion: 2 },
    ] satisfies Array<Partial<ConfirmationSnapshot>>) {
      expectCategory(() => verifyConfirmation({ ...base, ...override }), 'CONFIRMATION');
    }
  });

  it('rejects a partial quartet, a wrong digest and non-canonical text', () => {
    const base = snapshotFor(VECTORS[0].text, VECTORS[0].sha);
    expectCategory(() => verifyConfirmation({ ...base, confirmedEffectVersion: null }), 'CONFIRMATION');
    expectCategory(() => verifyConfirmation({ ...base, confirmedEffectSignature: VECTORS[1].sha }), 'CONFIRMATION');
    expectCategory(() => verifyConfirmation({ ...base, confirmedEffectSignature: 'ABC' }), 'CONFIRMATION');
    const spaced = VECTORS[0].text.replace(',1,', ', 1,');
    expectCategory(() => verifyConfirmation({ ...base, confirmedEffectCanonicalInput: spaced,
      confirmedEffectSignature: confirmationDigest(spaced) }), 'CONFIRMATION');
    const trailing = `${VECTORS[0].text}\n`;
    expectCategory(() => verifyConfirmation({ ...base, confirmedEffectCanonicalInput: trailing,
      confirmedEffectSignature: confirmationDigest(trailing) }), 'CONFIRMATION');
  });

  it('rejects a wrong label, position count or target form', () => {
    const base = snapshotFor(VECTORS[0].text, VECTORS[0].sha);
    const variants = [
      VECTORS[0].text.replace('opnex.eng-a2.1.routine-effect', 'opnex.other'),
      VECTORS[0].text.replace(',60]', ']'),
      VECTORS[0].text.replace('"FLEXIBLE",7,null', '"FLEXIBLE",null,null'),
      VECTORS[0].text.replace('"FLEXIBLE",7,null', '"FIXED",7,null'),
      VECTORS[0].text.replace('"FLEXIBLE"', '"WEEKLY"'),
      VECTORS[0].text.replace('"Europe/Istanbul"', '""'),
    ];
    for (const text of variants) {
      expectCategory(() => verifyConfirmation({
        ...base, confirmedEffectCanonicalInput: text, confirmedEffectSignature: confirmationDigest(text),
      }), 'CONFIRMATION');
    }
  });
});

describe('P2-01 — historical confirmation format (no live rules re-run)', () => {
  const base = snapshotFor(VECTORS[1].text, VECTORS[1].sha);
  const resign = (text: string) => ({
    ...base, confirmedEffectCanonicalInput: text, confirmedEffectSignature: confirmationDigest(text),
  });

  it('rejects an unknown time zone, an impossible calendar date and a duration that does not fit the plan type', () => {
    for (const text of [
      VECTORS[1].text.replace('"Europe/Istanbul"', '"Mars/Olympus_Mons"'),
      VECTORS[1].text.replace('"FIXED",null,"2026-12-10T08:00:00.000Z"', '"FIXED",null,"2026-02-30T08:00:00.000Z"'),
      VECTORS[1].text.replace(',60]', ',null]'),
      VECTORS[1].text.replace('"SALES_MEETING","FIXED"', '"GENERAL_TASK","FIXED"'),
    ]) {
      expectCategory(() => verifyConfirmation(resign(text)), 'CONFIRMATION');
    }
  });

  it.each([
    ['SALES_MEETING', 45],
    ['PRODUCT_DELIVERY', 20],
    ['GENERAL_TASK', null],
    [null, null],
  ] as const)('keeps historical V1 duration applicability for %s', (planType, minutes) => {
    const v = JSON.parse(VECTORS[1].text) as unknown[];
    v[13] = planType;
    v[18] = minutes;
    expect(verifyConfirmation(resign(JSON.stringify(v)))).toBe(true);
    v[18] = minutes === null ? 15 : null;
    expectCategory(() => verifyConfirmation(resign(JSON.stringify(v))), 'CONFIRMATION');
  });
});

const STAFF_A = '44444444-4444-4444-8444-444444444444';
const STAFF_B = '55555555-5555-4555-8555-555555555555';
const MANAGER = '66666666-6666-4666-8666-666666666666';
const SUBMIT = 'aaaaaaaa-0000-4000-8000-000000000000';

const group = (assignee: string): EngHistoryProposalFields => ({
  proposedAt: '2026-12-08T09:00:00.000Z',
  proposedType: 'SALES_MEETING',
  proposedAssigneeId: assignee,
  instructions: 'Rutin ziyaret.',
  origin: 'SYSTEM',
  proposedBy: MANAGER,
});

function change(id: string, previous: string, before: string, after: string, from: number, to: number): ProposalChangeActivity {
  return {
    id,
    actorId: MANAGER,
    previousActivityId: previous,
    receiptId: `${id.slice(0, 8)}-1111-4111-8111-111111111111`,
    evidence: {
      evidenceVersion: 1,
      kind: 'PROPOSAL_CHANGE',
      source: 'STAFF_OFFBOARDING',
      previousJobVersion: from,
      resultingJobVersion: to,
      before: group(before),
      after: group(after),
    },
  };
}

describe('ENG-2b chain set restore check', () => {
  const c1 = change('c1111111-0000-4000-8000-000000000000', SUBMIT, STAFF_A, STAFF_B, 13, 14);
  const c2 = change('c2222222-0000-4000-8000-000000000000', c1.id, STAFF_B, STAFF_A, 16, 17);

  it('accepts an empty chain and an A→B→A chain with version gaps', () => {
    expect(verifyChain({
      submitActivityId: SUBMIT, submittedVersion: 12, aGroup: group(STAFF_A), tipActivityId: SUBMIT, changes: [],
    })).toEqual([]);
    const chain = verifyChain({
      submitActivityId: SUBMIT, submittedVersion: 12, aGroup: group(STAFF_A), tipActivityId: c2.id, changes: [c2, c1],
    });
    expect(chain.map((link) => link.id)).toEqual([c1.id, c2.id]);
    expect(tipState(group(STAFF_A), chain)).toEqual(group(STAFF_A));
    expect(proposalChangeEvidenceProjection(chain)[0]).toMatchObject({
      activityId: c1.id, previousActivityId: SUBMIT, previousJobVersion: 13, resultingJobVersion: 14,
      source: 'STAFF_OFFBOARDING',
    });
  });

  it('rejects a change bound to the submission but not reachable from the tip (PG07d)', () => {
    const stray = change('c3333333-0000-4000-8000-000000000000', SUBMIT, STAFF_A, STAFF_B, 13, 14);
    expectCategory(() => verifyChain({
      submitActivityId: SUBMIT, submittedVersion: 12, aGroup: group(STAFF_A), tipActivityId: c2.id,
      changes: [c1, c2, stray],
    }), 'CHAIN_SET');
  });

  it('rejects a cycle, an unknown tip, a broken before/after link and a version regression', () => {
    const loopA = change('c4444444-0000-4000-8000-000000000000', 'c5555555-0000-4000-8000-000000000000', STAFF_A, STAFF_B, 13, 14);
    const loopB = change('c5555555-0000-4000-8000-000000000000', loopA.id, STAFF_B, STAFF_A, 15, 16);
    expectCategory(() => verifyChain({
      submitActivityId: SUBMIT, submittedVersion: 12, aGroup: group(STAFF_A), tipActivityId: loopB.id,
      changes: [loopA, loopB],
    }), 'CHAIN_SET');
    expectCategory(() => verifyChain({
      submitActivityId: SUBMIT, submittedVersion: 12, aGroup: group(STAFF_A),
      tipActivityId: 'c9999999-0000-4000-8000-000000000000', changes: [c1],
    }), 'CHAIN_SET');
    const broken = change('c6666666-0000-4000-8000-000000000000', c1.id, STAFF_A, STAFF_B, 16, 17);
    expectCategory(() => verifyChain({
      submitActivityId: SUBMIT, submittedVersion: 12, aGroup: group(STAFF_A), tipActivityId: broken.id,
      changes: [c1, broken],
    }), 'CHAIN_SET');
    const regressed = change('c7777777-0000-4000-8000-000000000000', SUBMIT, STAFF_A, STAFF_B, 11, 12);
    expectCategory(() => verifyChain({
      submitActivityId: SUBMIT, submittedVersion: 12, aGroup: group(STAFF_A), tipActivityId: regressed.id,
      changes: [regressed],
    }), 'CHAIN_SET');
    expectCategory(() => verifyChain({
      submitActivityId: SUBMIT, submittedVersion: 12, aGroup: null, tipActivityId: c1.id, changes: [c1],
    }), 'CHAIN_SET');
  });
});
