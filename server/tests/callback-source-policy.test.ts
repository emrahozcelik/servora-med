import { describe, expect, it } from 'vitest';
import {
  callbackRequirement, validateCallbackSource, type CallbackFacts,
} from '../src/modules/job-cards/callback-source-policy.js';
import type { JobCardActor } from '../src/modules/job-cards/types.js';

const manager: JobCardActor = { id: 'approver', organizationId: 'org', role: 'MANAGER' };
const creation = { actorId: manager.id, staffEnrichment: false, afterRecording: true };
const late: CallbackFacts = {
  status: 'WAITING_APPROVAL', organizationId: 'org', declarantId: 'staff',
  contactActive: true, phone: '0212 000 00 00', version: 1,
  createdAfterRecording: true, updatedAfterRecording: true, creation,
};
const source = { kind: 'SWITCHBOARD', description: '  Institution directory  ' };

describe('JOB-019 historical callback source', () => {
  it.each(['MANAGER', 'ADMIN'] as const)('requires provenance for a late contact added by the approving %s', role => {
    const requirement = callbackRequirement({ ...manager, role }, late);
    expect(requirement).toBe('SOURCE_REQUIRED');
    expect(validateCallbackSource(requirement, source)).toEqual({ ...source, description: 'Institution directory' });
  });

  it('preserves standard evidence for unchanged contacts at the cutoff and later contacts from another manager', () => {
    const earlier = { ...late, createdAfterRecording: false, updatedAfterRecording: false,
      version: 2, creation: { ...creation, afterRecording: false } };
    expect(callbackRequirement(manager, earlier)).toBe('STANDARD');
    expect(callbackRequirement(manager, { ...earlier, updatedAfterRecording: true })).toBe('INELIGIBLE');
    expect(callbackRequirement(manager, { ...late, creation: { ...creation, actorId: 'admin' } })).toBe('STANDARD');
    expect(validateCallbackSource('STANDARD', undefined)).toBeUndefined();
    expect(() => validateCallbackSource('STANDARD', source)).toThrow();
  });

  it('cannot change approval authority or bypass contact provenance', () => {
    for (const actor of [{ ...manager, role: 'STAFF' as const }, { ...manager, organizationId: 'other' },
      { ...manager, id: late.declarantId }]) {
      expect(callbackRequirement(actor, late)).toBe('INELIGIBLE');
    }
    const excluded: Partial<CallbackFacts>[] = [
      { creation: null }, { creation: { ...creation, actorId: late.declarantId } },
      { creation: { ...creation, staffEnrichment: true } }, { creation: { ...creation, afterRecording: false } },
      { version: 2 }, { contactActive: false }, { phone: null }, { phone: '12345' },
      { status: 'COMPLETED' }, { status: 'CANCELLED' }, { status: 'INVALIDATED' },
      { status: 'REVISION_REQUESTED' }, { status: 'IN_PROGRESS' },
    ];
    for (const patch of excluded) {
      expect(callbackRequirement(manager, { ...late, ...patch }), JSON.stringify(patch)).toBe('INELIGIBLE');
    }
    expect(() => validateCallbackSource('INELIGIBLE', source)).toThrow();
  });

  it.each(['OFFICIAL_WEBSITE', 'SWITCHBOARD', 'ORGANIZATION_DOCUMENT', 'OTHER_INDEPENDENT'])(
    'accepts a described %s source', kind => {
      const value = { kind, description: 'a'.repeat(200) };
      expect(validateCallbackSource('SOURCE_REQUIRED', value)).toEqual(value);
    },
  );

  it('rejects missing or untrusted source evidence', () => {
    for (const value of [undefined, null, [], {}, { ...source, kind: 'STAFF' }, { ...source, actorId: 'other' },
      { ...source, description: 'a\u0000' }, { ...source, description: '\uD800' },
      { ...source, description: '  ' }, { ...source, description: 'a'.repeat(201) }]) {
      expect(() => validateCallbackSource('SOURCE_REQUIRED', value)).toThrow();
    }
  });
});
