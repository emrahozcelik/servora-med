import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { loadMigrationCatalog } from '../src/db/migration-catalog.js';
import {
  PLATFORM_ACCESS_V1, PLATFORM_ACCESS_V2, PLATFORM_ACCESS_V3, PLATFORM_ACCESS_V4, PLATFORM_ACCESS_V5, PLATFORM_ACCESS_V6,
  PLATFORM_ACCESS_V7, PLATFORM_ACCESS_V8, PLATFORM_ACCESS_V9, PLATFORM_ACCESS_V10, PLATFORM_ACCESS_V11, PLATFORM_ACCESS_V12,
  platformContractHead, platformContractMarker,
} from '../src/db/platform-access.js';

const migrations = fileURLToPath(new URL('../src/db/migrations/', import.meta.url));

// Fast, database-free guard. The PostgreSQL platform job proves the contract;
// this fails in the ordinary server run when a migration lands without one.
describe('platform access catalog coverage', () => {
  it('has a reviewed platform contract for the migration catalog head', async () => {
    const head = (await loadMigrationCatalog(migrations)).head?.version;
    expect(
      platformContractMarker(head),
      `Migration head ${head} has no reviewed platform access contract. Add the next marker, `
        + 'head and object delta to server/src/db/platform-access.ts and extend the platform acceptance '
        + 'suite. See docs/operations/platform-db-access.md (Adding a numbered migration).',
    ).toBeDefined();
  });

  it('binds every reviewed contract to a version in the catalog', async () => {
    const versions = new Set((await loadMigrationCatalog(migrations)).entries.map(({ version }) => version));
    for (const marker of [
      PLATFORM_ACCESS_V1, PLATFORM_ACCESS_V2, PLATFORM_ACCESS_V3, PLATFORM_ACCESS_V4, PLATFORM_ACCESS_V5, PLATFORM_ACCESS_V6,
  PLATFORM_ACCESS_V7, PLATFORM_ACCESS_V8, PLATFORM_ACCESS_V9, PLATFORM_ACCESS_V10, PLATFORM_ACCESS_V11, PLATFORM_ACCESS_V12,
    ]) {
      const head = platformContractHead(marker);
      expect(head && versions.has(head), `${marker} -> ${head}`).toBe(true);
      expect(platformContractMarker(head)).toBe(marker);
    }
  });
});

it('binds the V10, V11, V12 and V13 guards to distinct migration heads', async () => {
  expect(platformContractHead(PLATFORM_ACCESS_V10)).toBe('087_eng_meeting_history');
  expect((await loadMigrationCatalog(migrations)).head?.version).toBe('090_eng_visit_ledger');
  expect(platformContractMarker('090_eng_visit_ledger')).toBe('servora-platform-db-access-v13');
  expect(platformContractHead('servora-platform-db-access-v13')).toBe('090_eng_visit_ledger');
  expect(platformContractMarker('089_callback_source_evidence')).toBe(PLATFORM_ACCESS_V12);
  expect(platformContractMarker('088_eng_declaration_guard')).toBe('servora-platform-db-access-v11');
});
