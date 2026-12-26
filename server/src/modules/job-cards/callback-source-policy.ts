import { isManagementRole } from '../auth/types.js';
import { normalizeTurkishPhone } from '../crm/types.js';
import type { JobCardActor, JobCardStatus } from './types.js';
import { boundedTrimmedString, validation } from './validation.js';

// JOB-019. Internal approval facts only. Compare timestamps in PostgreSQL
// against the original PM recording / V3 application, preserving microseconds.
// The reader must join the contact and its CONTACT_CREATED audit by tenant,
// contact and customer. An absent or untrusted creation event yields null.
export type CallbackFacts = {
  status: JobCardStatus;
  organizationId: string;
  declarantId: string;
  contactActive: boolean;
  phone: string | null;
  version: number;
  createdAfterRecording: boolean;
  updatedAfterRecording: boolean;
  creation: { actorId: string; staffEnrichment: boolean; afterRecording: boolean } | null;
};

export type CallbackRequirement = 'INELIGIBLE' | 'STANDARD' | 'SOURCE_REQUIRED';

// This classifies a contact, never grants APPROVE. The caller must authenticate
// an active actor and establish historical verification and job access first.
export function callbackRequirement(actor: JobCardActor, facts: CallbackFacts): CallbackRequirement {
  const { creation } = facts;
  if (facts.status !== 'WAITING_APPROVAL' || actor.organizationId !== facts.organizationId
    || !isManagementRole(actor.role) || !facts.declarantId || actor.id === facts.declarantId
    || facts.contactActive !== true || !normalizeTurkishPhone(facts.phone)
    || !creation?.actorId || creation.staffEnrichment !== false || creation.actorId === facts.declarantId) {
    return 'INELIGIBLE';
  }
  if (facts.createdAfterRecording === false) {
    return facts.updatedAfterRecording === false && creation.afterRecording === false ? 'STANDARD' : 'INELIGIBLE';
  }
  if (facts.createdAfterRecording !== true || facts.version !== 1) return 'INELIGIBLE';
  if (creation.actorId !== actor.id) return 'STANDARD';
  return creation.afterRecording === true ? 'SOURCE_REQUIRED' : 'INELIGIBLE';
}

export const CALLBACK_SOURCE_KINDS = [
  'OFFICIAL_WEBSITE', 'SWITCHBOARD', 'ORGANIZATION_DOCUMENT', 'OTHER_INDEPENDENT',
] as const;

// Keep standard evidence byte-compatible. No client-supplied attribution,
// policy flag or contact version can turn a rejected contact into a source.
export function validateCallbackSource(requirement: CallbackRequirement, value: unknown) {
  const field = 'fieldVerification.source';
  if (requirement === 'STANDARD' && value === undefined) return undefined;
  if (requirement !== 'SOURCE_REQUIRED' || !value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).length !== 2 || !Object.hasOwn(value, 'kind') || !Object.hasOwn(value, 'description')) {
    throw validation(field);
  }
  const input = value as Record<string, unknown>;
  const kind = CALLBACK_SOURCE_KINDS.find(candidate => candidate === input.kind);
  if (!kind) throw validation(field + '.kind');
  const description = boundedTrimmedString(input.description, field + '.description', 1, 200);
  // PostgreSQL jsonb cannot represent NUL or unpaired UTF-16 surrogates.
  if (/[\u0000\uD800-\uDFFF]/u.test(description)) throw validation(field + '.description');
  return { kind, description };
}
