import { describe, expect, it } from 'vitest';

import { parseDuplicatePage } from '../src/services/duplicate-customers-api';
import { ApiError } from '../src/services/api';

const page = {
  scope: { includesInactive: true, anchorCustomerId: 'a' },
  asOf: '2026-10-19T10:00:00.000Z',
  matchingRuleVersion: 'crm-duplicate-v1',
  coverage: 'COMPLETE_SOURCE',
  rawPairCount: '0',
  largestNameGroupSize: 0,
  largestPhoneGroupSize: 0,
  items: [],
  page: { nextCursor: null, exhausted: true, evaluatedPairs: 0, returnedItems: 0 },
};

describe('duplicate candidate parser', () => {
  it('accepts a scope without a data class and keeps the other scope fields', () => {
    expect(parseDuplicatePage(page).scope).toEqual({ includesInactive: true, anchorCustomerId: 'a' });
  });

  it.each([
    ['includesInactive', { ...page, scope: { ...page.scope, includesInactive: false } }],
    ['coverage', { ...page, coverage: 'PARTIAL' }],
    ['rawPairCount', { ...page, rawPairCount: '1.5' }],
    ['returnedItems', { ...page, page: { ...page.page, returnedItems: 1 } }],
  ])('still rejects an invalid %s', (_field, value) => {
    expect(() => parseDuplicatePage(value)).toThrow(ApiError);
  });
});
