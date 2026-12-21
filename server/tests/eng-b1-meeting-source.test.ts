import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { classifyMeetingSource, type MeetingSourceEvidence } from '../src/modules/job-cards/meeting-source.js';

type Marked = Extract<MeetingSourceEvidence, { origin: 'MARKED' }>;
type Creation = Marked['creation'];
type Cycle = NonNullable<Marked['cycle']>;
const scope = { organizationId: randomUUID(), customerId: randomUUID() };
function start(): Creation {
  return { ...scope, version: 1, id: randomUUID(), type: 'SALES_MEETING', kind: 'ROUTINE_START',
    activityId: randomUUID(), engagementKind: 'CUSTOMER_VISIT', sourceJobCardId: null };
}
function classify(creation: Creation, cycle: Cycle | null = null) {
  return classifyMeetingSource({ ...creation, status: 'IN_PROGRESS' }, { origin: 'MARKED', creation, cycleId: cycle?.id ?? null, cycle });
}
function chain(replacement = false, independent = false) {
  const root = start();
  if (independent) root.engagementKind = 'FOLLOW_UP';
  const child: Creation = { ...start(), engagementKind: 'FOLLOW_UP',
    kind: replacement ? 'REPLACEMENT' : 'APPROVAL_CHILD', sourceJobCardId: replacement ? root.sourceJobCardId : root.id };
  const id = randomUUID();
  const cycle: Cycle = { ...scope, id, rootId: root.id, version: 1, state: 'ACTIVE',
    currentId: child.id, currentStatus: 'IN_PROGRESS', endActivityId: null, members: [
      { cycleId: id, creation: root, previousId: null, transition: null },
      { cycleId: id, creation: child, previousId: root.id,
        transition: { kind: replacement ? 'CANCEL' : 'APPROVE', activityId: randomUUID(), from: root.id, to: child.id } },
    ] };
  return { cycle, child, root };
}

describe('ENG-B.1 server continuity evidence', () => {
  it('distinguishes an independent root, a side job and unmarked legacy with the same purpose', () => {
    const card = start();
    card.engagementKind = 'FOLLOW_UP';
    expect(classify(card)).toBe('ROUTINE_ROOT');
    expect(classify({ ...card, kind: 'NON_ROUTINE', sourceJobCardId: randomUUID() })).toBe('NON_ROUTINE');
    expect(classifyMeetingSource({ ...card, status: 'ACCEPTED', sourceJobCardId: randomUUID() },
      { origin: 'UNMARKED', creation: null, cycleId: null, cycle: null })).toBe('UNKNOWN_LEGACY');
  });

  it('keeps separate cycles for one customer and rejects an unrelated manual follow-up', () => {
    const a = chain();
    const b = chain();
    expect(classify(a.child, a.cycle)).toBe('ACTIVE_MEMBER');
    expect(classify(b.child, b.cycle)).toBe('ACTIVE_MEMBER');
    expect(() => classify(a.child, b.cycle)).toThrow();
    const manual = { ...a.child, id: randomUUID(), kind: 'NON_ROUTINE' as const };
    expect(classify(manual)).toBe('NON_ROUTINE');
    expect(() => classify(manual, a.cycle)).toThrow();
  });

  it('tracks predecessor separately from the nullable operational source', () => {
    const independent = chain(true, true);
    expect(classify(independent.child, independent.cycle)).toBe('ACTIVE_MEMBER');
    const { root, child, cycle } = chain();
    const replacement: Creation = { ...child, activityId: randomUUID(), id: randomUUID(), kind: 'REPLACEMENT' };
    const moved: Cycle = { ...cycle, version: 2, currentId: replacement.id,
      members: [...cycle.members, { creation: replacement, cycleId: cycle.id, previousId: child.id,
        transition: { activityId: randomUUID(), kind: 'CANCEL', from: child.id, to: replacement.id } }] };
    expect(replacement.sourceJobCardId).toBe(root.id);
    expect(classify(replacement, moved)).toBe('ACTIVE_MEMBER');
    expect(classify(child, moved)).toBe('HISTORICAL_MEMBER');
    expect(classify(root, moved)).toBe('HISTORICAL_MEMBER');
    expect(classify(replacement, { ...moved, state: 'ENDED', currentId: null, currentStatus: null,
      endActivityId: randomUUID() })).toBe('HISTORICAL_MEMBER');
  });

  it.each(['CANCELLED', 'COMPLETED', 'INVALIDATED'] as const)(
    'rejects an ACTIVE cycle with a %s tip from both ends', currentStatus => {
      const { root, child, cycle } = chain();
      for (const card of [root, child]) {
        const status = card === root ? 'COMPLETED' : currentStatus;
        expect(() => classifyMeetingSource({ ...card, status }, {
          origin: 'MARKED', creation: card, cycleId: cycle.id, cycle: { ...cycle, currentStatus },
        })).toThrow(expect.objectContaining({ code: 'MEETING_SOURCE_INTEGRITY_VIOLATION' }));
      }
    });

  it('checks the current card against the same snapshot used for history', () => {
    const { child, cycle } = chain();
    expect(() => classify(child, { ...cycle, currentStatus: 'WAITING_APPROVAL' })).toThrow();
    expect(() => classify(child, { ...cycle, currentStatus: undefined } as unknown as Cycle)).toThrow();
  });

  it('rejects terminal current cards and missing or unsupported creation evidence', () => {
    const { child, cycle } = chain();
    expect(() => classify(child)).toThrow();
    const root = start();
    expect(() => classifyMeetingSource({ ...root, status: 'COMPLETED' },
      { origin: 'MARKED', creation: root, cycleId: cycle.id, cycle: null })).toThrow();
    expect(() => classifyMeetingSource({ ...child, status: 'CANCELLED' },
      { origin: 'MARKED', creation: child, cycleId: cycle.id, cycle })).toThrow();
    expect(() => classify({ ...start(), engagementKind: 'TRAINING' })).toThrow();
    expect(() => classify({ ...start(), sourceJobCardId: randomUUID() })).toThrow();
    expect(() => classify({ ...start(), type: 'SALE' })).toThrow();
    expect(() => classify({ ...start(), version: 2 } as unknown as Creation)).toThrow();
  });

  it.each(['organizationId', 'customerId', 'id', 'engagementKind', 'sourceJobCardId'] as const)(
    'binds the original %s even before first membership', field => {
      const creation = start();
      const job = { ...creation, status: 'ACCEPTED' as const, [field]: randomUUID() };
      expect(() => classifyMeetingSource(job, { origin: 'MARKED', creation, cycleId: null, cycle: null }))
        .toThrow(expect.objectContaining({ code: 'MEETING_SOURCE_INTEGRITY_VIOLATION' }));
    });

  it('fails closed on detached, cross-cycle, duplicate, cyclic or ambiguous links', () => {
    const { cycle, child } = chain();
    const [root, tip] = cycle.members;
    const other = randomUUID();
    for (const members of [[tip], [root, tip, tip], [root, { ...tip, cycleId: other }],
      [root, { ...tip, previousId: child.id }], [root, { ...tip, transition: null }],
      [root, { ...tip, transition: { ...tip.transition!, to: other } }],
      [{ ...root, creation: { ...root.creation, customerId: other } }, tip]]) {
      expect(() => classify(child, { ...cycle, members })).toThrow();
    }
    expect(() => classify(child, { ...cycle, currentId: other })).toThrow();
    expect(() => classify(child, { ...cycle, version: 0 })).toThrow();
  });
});
