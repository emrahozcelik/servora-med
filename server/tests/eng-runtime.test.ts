import type { Pool } from 'pg';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { engProfileV2, engProfileV3 } from '../src/db/eng-acl-digest.js';
import { hostProfileDigest, sha256, type Release } from '../src/db/eng-gates.js';
import { PLATFORM_ACCESS_V12_HEAD, PLATFORM_ACCESS_V13_HEAD, verifyPlatformRuntime } from '../src/db/platform-access.js';
import { createJobCardRuntime } from '../src/eng-runtime.js';

vi.mock('../src/db/platform-access.js', async importOriginal => ({
  ...await importOriginal<typeof import('../src/db/platform-access.js')>(),
  verifyPlatformRuntime: vi.fn(),
}));

const env = { PLATFORM_DB_NAME: 'eng_fixture', DB_SCHEMA_OWNER_ROLE: 'eng_owner',
  DB_MIGRATION_ROLE: 'eng_migrator', DB_RUNTIME_ROLE: 'eng_runtime', DB_GUARD_ROLE: 'eng_guard' };
const head = PLATFORM_ACCESS_V13_HEAD;
const versions = [PLATFORM_ACCESS_V12_HEAD, head];
const record = {
  ...engProfileV3, releaseSha: 'a'.repeat(40), artifactSha256: 'b'.repeat(64), databaseIdentity: '1:2',
  ledgerHead: head, ledgerDigest: sha256(JSON.stringify(versions)), hostProfileDigest: hostProfileDigest(env),
  status: 'active' as const, invocationId: '69ba7b0f-e766-412a-8750-3037e6576c30',
  createdAt: '2027-01-01T00:00:00.000Z', updatedAt: '2027-01-01T00:00:00.000Z',
};
const release: Release = { kind: 'v5b', head, record };
const query = vi.fn();
const pool = { query } as unknown as Pool;
const start = (target: Release, mode?: string, entries = versions) =>
  createJobCardRuntime(target, pool, { ...env, ENG_RUNTIME_MODE: mode }, entries);

describe('ENG runtime admission', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    query.mockResolvedValue({ rowCount: 0 });
  });

  it('keeps the default preparation build on the original repository with no ledger access', async () => {
    const runtime = await createJobCardRuntime({ kind: 'legacy' }, pool, {}, versions);
    expect(runtime.engRoutes).toBeUndefined();
    expect(runtime.jobCards.meetingSource).toBeUndefined();
    expect(runtime.jobCards.draftWritesEnabled).toBeFalsy();
    expect(query).not.toHaveBeenCalled();
  });

  it.each(['', 'paused', 'active', 'off'])('rejects process overrides %j', async mode => {
    await expect(start(release, mode)).rejects.toThrow('ENG_RUNTIME_ENV_UNSUPPORTED');
  });

  it('requires the verified V13 profile and defaults to paused', async () => {
    const prior = versions.slice(0, 1);
    expect((await start({ kind: 'v5b', head: prior[0], record: { ...record, ...engProfileV2,
      ledgerHead: prior[0], ledgerDigest: sha256(JSON.stringify(prior)) } }, undefined, prior)).engRoutes).toBeUndefined();
    await expect(start({ ...release, record: { ...record, status: 'pending' } }))
      .rejects.toThrow('ENG_HOST_RECORD_MISMATCH');
    await expect(start(release, undefined, prior)).rejects.toThrow('ENG_CATALOG_MISMATCH');
    vi.mocked(verifyPlatformRuntime).mockRejectedValueOnce(new Error('PLATFORM_ACCESS_ACL_MISMATCH'));
    await expect(start(release)).rejects.toThrow('PLATFORM_ACCESS_ACL_MISMATCH');
    const { jobCards, engRoutes } = await start(release);
    expect(jobCards.draftWritesEnabled).toBe(false);
    expect(engRoutes?.visitHistory).toBeTypeOf('function');
    expect(engRoutes?.followUpPlans).toBeTypeOf('function');
    query.mockResolvedValue({ rows: [{ version: null, history: null }] });
    await engRoutes!.admission.run(async () => expect(jobCards.draftWritesEnabled).toBe(false));
    query.mockResolvedValue({ rows: [{ version: 1, history: null }] });
    await expect(engRoutes!.admission.run(async () => {})).rejects.toMatchObject({ statusCode: 503 });
  });
});
