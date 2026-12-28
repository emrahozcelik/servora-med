import { describe, expect, it } from 'vitest';
import { parseRoutineStart, routineStartHash } from '../src/modules/job-cards/routine-start-command.js';

const customer = '33333333-3333-4333-8333-333333333333';
const shared = {
  clientActionId: '11111111-1111-4111-8111-111111111111',
  purpose: 'New visit',
  assignedTo: '22222222-2222-4222-8222-222222222222',
  scheduledAt: '2099-01-12T10:00:00.000Z',
  reviewId: 'a'.repeat(64),
};
const legacy = { ...shared, reason: 'Distinct need', confirmIndependent: true };
const current = { ...shared, commandVersion: 2 };

describe('independent routine command identity', () => {
  it('retains the unversioned receipt and request digest recorded on c7b57909', () => {
    const command = parseRoutineStart(legacy);
    expect(command).toStrictEqual(legacy);
    expect(routineStartHash(customer, command)).toBe('27ed44b6857fb6e749a860213bd50809f0d2a114ec75eccb7a5a9bbecbf8ff43');
  });

  it('normalizes a V2 request without adding an attestation or reason', () => {
    const command = parseRoutineStart({ ...current, purpose: ' New   visit ' });
    expect(command).toStrictEqual(current);
    expect(routineStartHash(customer, command)).not.toBe(routineStartHash(customer, parseRoutineStart(legacy)));
  });

  it.each([shared, { ...legacy, commandVersion: 2 }, { ...current, reason: '' },
    { ...current, confirmIndependent: false }, { ...current, commandVersion: '2' },
    { ...current, commandVersion: 3 }, { ...current, reviewId: null },
    { ...current, assignedTo: null }, { ...current, scheduledAt: null }])(
    'rejects mixed, unsupported or incomplete requests %#', body => {
      expect(() => parseRoutineStart(body)).toThrow();
    });
});
