import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { Pool } from 'pg';
import { engProfileV1, engProfileV2, engProfileV3, engProfiles, engProfileForHead, type ProfileVersion } from './eng-acl-digest.js';
import {
  PLATFORM_ACCESS_V10, PLATFORM_ACCESS_V10_HEAD, PLATFORM_ACCESS_V11, PLATFORM_ACCESS_V11_HEAD,
  PLATFORM_ACCESS_V13, PLATFORM_ACCESS_V13_HEAD, PLATFORM_ACCESS_V12, PLATFORM_ACCESS_V12_HEAD, readPlatformRoles, verifyPlatformRuntime,
} from './platform-access.js';

export const PROFILE_FILE = 'platform-db-access-profile.json';
const sha = /^[a-f0-9]{40}$/;
const digest = /^[a-f0-9]{64}$/;
const target = /^[0-9]{1,20}:[0-9]{1,10}$/;
const uuid = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const timestamp = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;
const fields = {
  profileName: /^servora-eng-guard-profile$/, releaseSha: sha, artifactSha256: digest,
  databaseIdentity: target, ledgerDigest: digest, ledgerHead: /^\d{3}_[A-Za-z0-9_]+$/,
  hostProfileDigest: digest, activeAclDigest: digest, status: /^(pending|active)$/,
  invocationId: uuid, createdAt: timestamp, updatedAt: timestamp,
};
export type HostRecord = Record<keyof typeof fields, string> & { profileVersion: ProfileVersion; status: 'pending' | 'active' };
export type Release = { kind: 'legacy' } | { kind: 'v5a'; head: string } | { kind: 'v5b'; head: string; record: HostRecord };

function parseObject(raw: string): Record<string, unknown> {
  try {
    const obj = JSON.parse(raw);
    // Both documents are flat, with ASCII keys and scalar values. Reject duplicate keys.
    if (obj && typeof obj === 'object' && !Array.isArray(obj)
      && (raw.match(/"\s*:/g)?.length ?? 0) === Object.keys(obj).length) return obj;
  } catch { /* Never echo JSON or parser diagnostics. */ }
  throw new Error('ENG_PROFILE_INVALID');
}

export function parseProfileDefinition(raw: string) {
  const data = parseObject(raw);
  const profile = engProfiles.find(item => isDeepStrictEqual(data, item));
  if (!profile) throw new Error('ENG_PROFILE_REQUIRED');
  return profile;
}

export function matchesProfileHead(version: ProfileVersion, head?: string) {
  const profile = engProfileForHead(head);
  return profile !== undefined && version === profile.profileVersion;
}

function matchesRecordHead(record: HostRecord, head: string) {
  const contract = engProfileForHead(head);
  if (!contract || contract.profileName !== record.profileName || contract.activeAclDigest !== record.activeAclDigest) return false;
  if (record.ledgerHead === head) return true;
  return record.status === 'pending'
    && (record.profileVersion !== 3 || record.ledgerHead === PLATFORM_ACCESS_V12_HEAD);
}

export function parseHostRecord(raw: string): HostRecord {
  const data = parseObject(raw);
  const profile = engProfiles.find(item => item.profileVersion === data.profileVersion);
  if (Object.keys(data).length !== Object.keys(fields).length + 1
    || !profile || data.profileName !== profile.profileName
    || data.activeAclDigest !== profile.activeAclDigest
    || Object.entries(fields).some(([key, pattern]) => typeof data[key] !== 'string' || !pattern.test(data[key]))
    || [data.createdAt, data.updatedAt].some(value => !Number.isFinite(Date.parse(String(value)))
      || new Date(String(value)).toISOString() !== value)
    || String(data.createdAt) > String(data.updatedAt)) throw new Error('ENG_HOST_RECORD_INVALID');
  return data as HostRecord;
}

type ReleaseFiles = { marker?: string; definition?: string; installedSha?: string; releaseSha?: string; host?: string };
export function resolveRelease(files: ReleaseFiles, purpose: 'runtime' | 'migration' = 'runtime'): Release {
  const { marker, definition, host, installedSha, releaseSha } = files;
  if (marker === undefined && definition === undefined && host === undefined) return { kind: 'legacy' };
  const head = marker === PLATFORM_ACCESS_V13 + '\n' ? PLATFORM_ACCESS_V13_HEAD
    : marker === PLATFORM_ACCESS_V12 + '\n' ? PLATFORM_ACCESS_V12_HEAD
    : marker === PLATFORM_ACCESS_V11 + '\n' ? PLATFORM_ACCESS_V11_HEAD
    : marker === PLATFORM_ACCESS_V10 + '\n' ? PLATFORM_ACCESS_V10_HEAD : undefined;
  if (!head || !installedSha || !sha.test(installedSha)
    || (releaseSha !== undefined && releaseSha !== installedSha)) throw new Error('ENG_RELEASE_INVALID');
  if (definition === undefined && host === undefined) return { kind: 'v5a', head };
  if (!definition || !host) throw new Error('ENG_PROFILE_REQUIRED');
  const profile = parseProfileDefinition(definition);
  const record = parseHostRecord(host);
  if (!matchesProfileHead(profile.profileVersion, head) || record.profileVersion !== profile.profileVersion
    || !matchesRecordHead(record, head)
    || record.releaseSha !== installedSha || releaseSha !== installedSha
    || record.status !== (purpose === 'migration' ? 'pending' : 'active')) throw new Error('ENG_HOST_RECORD_MISMATCH');
  return { kind: 'v5b', head, record };
}

export function migrationIdentity(release: Release, env: NodeJS.ProcessEnv, user: string) {
  const { MIGRATION_DATABASE_URL: url, MIGRATION_EXPECTED_DATABASE: database, MIGRATION_EXPECTED_LOGIN: login,
    MIGRATION_OWNER_ROLE: owner, MIGRATION_EXPECTED_IDENTITY: identity, MIGRATION_EXPECTED_INVOCATION_ID: invocation,
    SERVORA_CONTROLLED_MIGRATION: flag } = env;
  const marked = release.kind !== 'legacy';
  if (!marked && (flag === undefined || flag === '0') && [url, database, login, owner, identity, invocation].every(v => v === undefined)) {
    return undefined;
  }
  if (!url?.trim() || !database?.trim() || !login?.trim() || !owner?.trim() || login === owner
    || !identity || !target.test(identity) || (flag !== undefined && flag !== '1')
    || (marked && (flag !== '1' || user !== 'servora-med-migrate' || env.DATABASE_URL !== undefined))
    || (release.kind === 'v5b'
      ? release.record.status !== 'pending' || invocation !== release.record.invocationId || identity !== release.record.databaseIdentity
      : invocation !== undefined)) throw new Error('MIGRATION_IDENTITY_CONFIGURATION_INCOMPLETE');
  return { database, login, owner, target: identity };
}

export function sha256(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

export function hostProfileDigest(env: NodeJS.ProcessEnv) {
  const roles = readPlatformRoles(env);
  return sha256([env.PLATFORM_DB_NAME, roles.owner, roles.migrator, roles.runtime, env.DB_GUARD_ROLE].join(':'));
}

export function assertReleaseCatalog(release: Release, versions: string[]) {
  if (release.kind === 'legacy') return;
  if (versions.at(-1) !== release.head) throw new Error('ENG_CATALOG_MISMATCH');
  if (release.kind === 'v5b') {
    const { ledgerHead, ledgerDigest } = release.record;
    const count = versions.indexOf(ledgerHead) + 1;
    if (!matchesProfileHead(release.record.profileVersion, release.head) || !matchesRecordHead(release.record, release.head)
      || !count || ledgerDigest !== sha256(JSON.stringify(versions.slice(0, count)))) {
      throw new Error('ENG_HOST_RECORD_MISMATCH');
    }
  }
}

export async function verifyStartup(release: Release, pool: Pool, env: NodeJS.ProcessEnv, versions: string[]) {
  if (release.kind === 'legacy') return;
  assertReleaseCatalog(release, versions);
  if (release.kind === 'v5a') return verifyPlatformRuntime(pool, env, versions);
  const { record } = release;
  if (record.status !== 'active' || record.ledgerHead !== versions.at(-1)
    || record.hostProfileDigest !== hostProfileDigest(env)) {
    throw new Error('ENG_HOST_RECORD_MISMATCH');
  }
  await verifyPlatformRuntime(pool, env, versions, { guard: env.DB_GUARD_ROLE ?? '', identity: record.databaseIdentity, profileVersion: record.profileVersion });
}

// Only the rebind probe can verify a pending record. Its ledger may be a
// prefix from before migration, but the live ledger must equal the full catalog.
export async function verifyRebind(release: Release, pool: Pool, env: NodeJS.ProcessEnv,
  versions: string[], invocationId?: string, heldGuard = false) {
  if (release.kind !== 'v5b' || versions.at(-1) !== release.head
    || !matchesProfileHead(release.record.profileVersion, release.head) || !matchesRecordHead(release.record, release.head)) {
    throw new Error('PLATFORM_ACCESS_REBIND_MISMATCH');
  }
  const { record } = release;
  const count = versions.indexOf(record.ledgerHead) + 1;
  const preflight = invocationId === undefined;
  if (!count || (!preflight && !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(invocationId))
    || record.hostProfileDigest !== hostProfileDigest(env)
    || record.ledgerDigest !== sha256(JSON.stringify(versions.slice(0, count)))
    || (preflight ? record.status !== 'active' || count !== versions.length
      : record.status !== 'pending' || record.invocationId !== invocationId)) {
    throw new Error('PLATFORM_ACCESS_REBIND_MISMATCH');
  }
  await verifyPlatformRuntime(pool, env, versions, {
    guard: env.DB_GUARD_ROLE ?? '', identity: record.databaseIdentity, profileVersion: record.profileVersion, requireIdle: true, heldGuard,
  });
  return {
    databaseIdentity: record.databaseIdentity, ledgerHead: versions.at(-1),
    ledgerDigest: sha256(JSON.stringify(versions)), migrationsApplied: versions.length - count,
    releaseSha: record.releaseSha, invocationId: record.invocationId,
  };
}

// Only these three public fields travel with the archive. Never serialize
// the live host record, role identities or target-specific proof.
export const archiveProfileV1 = Object.freeze({
  profileName: engProfileV1.profileName,
  profileVersion: engProfileV1.profileVersion,
  activeAclDigest: engProfileV1.activeAclDigest,
});

export const archiveProfileV2 = Object.freeze({
  profileName: engProfileV2.profileName,
  profileVersion: engProfileV2.profileVersion,
  activeAclDigest: engProfileV2.activeAclDigest,
});

export const archiveProfileV3 = Object.freeze({
  profileName: engProfileV3.profileName,
  profileVersion: engProfileV3.profileVersion,
  activeAclDigest: engProfileV3.activeAclDigest,
});

export const archiveProfiles = [archiveProfileV1, archiveProfileV2, archiveProfileV3] as const;
export type ArchiveProfile = typeof archiveProfiles[number];

export function backupFormat(release: Release) {
  if (release.kind !== 'v5b') return { formatVersion: 1 } as const;
  const record = parseHostRecord(JSON.stringify(release.record));
  const platformProfile = archiveProfiles.find(p => p.profileVersion === record.profileVersion);
  if (!platformProfile || record.status !== 'active' || record.ledgerHead !== release.head
    || !matchesProfileHead(record.profileVersion, release.head)) throw new Error('ENG_HOST_RECORD_MISMATCH');
  return { formatVersion: 2, platformProfile,
    gitCommit: record.releaseSha } as const;
}
