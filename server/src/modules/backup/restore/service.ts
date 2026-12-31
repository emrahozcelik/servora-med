import { createHash, randomUUID } from 'node:crypto';
import { copyFile, link, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { Pool } from 'pg';
import { readPlatformRoles, verifyPlatformAccess } from '../../../db/platform-access.js';
import { loadInstalledRecoveryCatalog } from '../../../db/recovery-catalog.js';

import type { AccessProfile } from '../../../db/eng-profile.js';
import type { ArchiveProfile } from '../../../db/eng-gates.js';
import { hashFile, type BackupManifest } from '../engine.js';
import {
  PostgresBackupRepository,
  type BackupRepository,
  type CreateRestoreRunInput,
  type UpdateRestoreRunInput,
} from '../repository.js';
import {
  extractPackageMember,
  inspectPackageArchive,
  parseChecksumSidecar,
} from './archive.js';
import { decryptAgeArchive, resolveOperatorIdentity } from './decrypt.js';
import { withTargetRestoreAdvisoryLock } from './locking.js';
import { parseRestoreManifest } from './manifest.js';
import {
  assertPlatformRestoreAdmin,
  inspectPgDumpArchive,
  maintenanceDatabaseUrl,
  cleanFailedRestoreTarget, restoreDumpIntoNewDatabase,
  sealRestoredPlatformAccess,
  type NewTargetRestoreResult,
  validateRestoredDatabase, withBoundRestoreTarget, targetDatabaseUrl, RestorePostgresError,
  validateDumpMigrationHistory,
} from './postgres.js';
import {
  downloadAndVerifyRemote,
  isBackupId,
  resolveRemoteBackup,
  type RemoteBackupDescriptor,
  type RestoreRemoteStore,
} from './remote.js';
import { reconcilePeople } from './people.js';
import { resetOperatorAccessInRestoredDatabase } from './operator-reset.js';
import { createRestoreWorkspace, removeRestoreWorkspace, type RestoreWorkspace } from './workspace.js';
import type { RestoreMode } from '../types.js';
import { restoreFullDataArchive } from './files.js';

const SHA256 = /^[0-9a-f]{64}$/;
const MAX_RESTORE_COMPONENT_BYTES = 5_363_466_240;

export class RestoreOperationError extends Error {
  constructor(
    message: string,
    readonly code:
      | 'RESTORE_MANIFEST_INVALID'
      | 'RESTORE_FORMAT_UNSUPPORTED'
      | 'RESTORE_CHECKSUM_FAILED'
      | 'RESTORE_DATABASE_CREATE_FAILED'
      | 'RESTORE_PG_RESTORE_FAILED'
      | 'RESTORE_INTEGRITY_FAILED' = 'RESTORE_INTEGRITY_FAILED',
  ) {
    super(message);
    this.name = 'RestoreOperationError';
  }
}

export type RestoreServiceOptions = {
  releaseSha?: string;
  storage?: RestoreRemoteStore;
  instanceId?: string;
  targetAdminDatabaseUrl?: string;
  platformAccessAdminDatabaseUrl?: string;
  controlDatabaseUrl?: string;
  peopleLedgerPath?: string;
  peopleCheckpoint?: string;
  peopleArchive?: () => Promise<{ data: string; expected: string }>;
  productionDatabaseUrl?: string | null;
  identityPath?: string;
  workspaceRoot?: string;
  filesRoot?: string | null;
  evidenceDirectory?: string;
  initiatedBy?: string;
  signal?: AbortSignal;
};

type PreparedPackage = {
  workspace: RestoreWorkspace;
  descriptor: RemoteBackupDescriptor | null;
  manifest: BackupManifest;
  componentEvidence: {
    database: { bytes: number; sha256: string };
    files: { bytes: number; sha256: string } | null;
  };
  ciphertextBytes: number | null;
  ciphertextSha256: string | null;
};

type SafeRestoreEvidence = {
  releaseSha: string;
  releaseArtifactSha256: string;
  backupId: string;
  remoteKey: string | null;
  scope: BackupManifest['backupScope'];
  schemaVersion: string;
  pgRestoreVersion: string;
  databaseBytes: number;
  filesBytes: number | null;
  users: number;
  jobCards: number;
  orphanJobCards: number;
  nonTerminalBackupRuns: number;
  activeRestoreRuns: number;
  workerStateRows: number;
  fullDataRestored: boolean;
  platformAccess?: 'VERIFIED';
  runtimeAccess?: 'FENCED';
  pendingProfile?: {
    status: 'pending';
    invocationId: string;
    databaseIdentity: string;
    sourceProfile: ArchiveProfile;
    fencedAclDigest: string;
    rolsuper: true;
  };
  targetIdentity: string;
};

export class RestoreCancelledError extends Error {
  constructor() {
    super('restore cancelled');
    this.name = 'RestoreCancelledError';
  }
}

function checkSignal(signal?: AbortSignal): void {
  if (signal?.aborted) throw new RestoreCancelledError();
}

function mapRestoreError(error: unknown): RestoreOperationError {
  if (error instanceof RestoreOperationError) return error;
  const code = (error as { code?: unknown } | null)?.code;
  if (code === 'RESTORE_FORMAT_UNSUPPORTED') return new RestoreOperationError('restore format is unsupported', code);
  if (code === 'RESTORE_CHECKSUM_FAILED' || code === 'REMOTE_CHECKSUM_MISMATCH') {
    return new RestoreOperationError('restore checksum verification failed', 'RESTORE_CHECKSUM_FAILED');
  }
  if (code === 'RESTORE_DATABASE_CREATE_FAILED') return new RestoreOperationError('target database could not be created', code);
  if (code === 'RESTORE_PG_RESTORE_FAILED') return new RestoreOperationError('pg_restore failed', code);
  if (code === 'RESTORE_INTEGRITY_FAILED') return new RestoreOperationError('restored database integrity validation failed', code);
  return new RestoreOperationError('restore operation failed');
}

function persistedFailureCode(error: unknown): UpdateRestoreRunInput['failureCode'] {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === 'RESTORE_FORMAT_UNSUPPORTED') return 'RESTORE_FORMAT_UNSUPPORTED';
  if (code === 'RESTORE_CHECKSUM_FAILED' || code === 'REMOTE_CHECKSUM_MISMATCH') return 'RESTORE_CHECKSUM_FAILED';
  if (code === 'RESTORE_DATABASE_CREATE_FAILED') return 'RESTORE_DATABASE_CREATE_FAILED';
  if (code === 'RESTORE_PG_RESTORE_FAILED') return 'RESTORE_PG_RESTORE_FAILED';
  if (code === 'RESTORE_MANIFEST_INVALID') return 'RESTORE_MANIFEST_INVALID';
  return 'RESTORE_INTEGRITY_FAILED';
}

function safeManifestProjection(manifest: BackupManifest) {
  return {
    backupId: manifest.backupId,
    createdAt: manifest.createdAt,
    applicationVersion: manifest.application.applicationVersion,
    backupScope: manifest.backupScope,
    origin: manifest.origin,
    retentionClass: manifest.retentionClass,
    schemaVersion: manifest.database.schemaVersion,
    databaseServerVersion: manifest.database.serverVersion,
    dumpVersion: manifest.database.dumpVersion,
    dumpToolVersion: manifest.database.dumpToolVersion,
    databaseBytes: manifest.contents.database.bytes,
    filesBytes: manifest.contents.files?.bytes ?? null,
  };
}

export class RestoreService {
  constructor(private readonly options: RestoreServiceOptions) {}

  async listRemote(): Promise<{ items: RemoteBackupDescriptor[]; pages: number }> {
    if (!this.options.storage || !this.options.instanceId) throw new RestoreOperationError('R2 storage and instance id are required');
    const { listRemoteBackups } = await import('./remote.js');
    return listRemoteBackups(this.options.storage, this.options.instanceId);
  }

  async inspect(input: { archiveOrId: string; remote?: boolean; expectedSha256?: string }) {
    const prepared = await this.preparePackage(input);
    try {
      return {
        outcome: 'INSPECTED' as const,
        remoteKey: prepared.descriptor?.key ?? null,
        ciphertextBytes: prepared.ciphertextBytes,
        ciphertextSha256: prepared.ciphertextSha256,
        ...safeManifestProjection(prepared.manifest),
      };
    } finally {
      await removeRestoreWorkspace(prepared.workspace.root).catch(() => undefined);
    }
  }

  async verify(input: { archiveOrId: string; remote?: boolean; expectedSha256?: string }) {
    const prepared = await this.preparePackage(input);
    try {
      checkSignal(this.options.signal);
      const pgRestoreVersion = await inspectPgDumpArchive({
        dumpPath: prepared.workspace.databaseDumpPath,
        sourceServerVersion: prepared.manifest.database.serverVersion,
        databaseUrlForEnv: this.options.targetAdminDatabaseUrl,
        signal: this.options.signal,
      });
      return {
        outcome: 'VERIFIED' as const,
        pgRestoreVersion: pgRestoreVersion.raw,
        ...safeManifestProjection(prepared.manifest),
        remoteKey: prepared.descriptor?.key ?? null,
        ciphertextBytes: prepared.ciphertextBytes,
        ciphertextSha256: prepared.ciphertextSha256,
      };
    } finally {
      await removeRestoreWorkspace(prepared.workspace.root).catch(() => undefined);
    }
  }

  async restore(input: {
    archiveOrId: string;
    remote?: boolean;
    mode: RestoreMode;
    targetDatabase: string;
    acknowledgeDestructiveRestore: boolean;
    expectedSha256?: string;
    targetFilesRoot?: string;
    keepFailedTarget?: boolean;
  }) {
    if (!input.acknowledgeDestructiveRestore) throw new RestoreOperationError('destructive restore acknowledgement is required');
    if (!this.options.targetAdminDatabaseUrl) throw new RestoreOperationError('RESTORE_TARGET_DATABASE_URL is required');
    if (input.mode === 'REHEARSAL' && !this.options.controlDatabaseUrl) {
      throw new RestoreOperationError('REHEARSAL requires RESTORE_CONTROL_DATABASE_URL');
    }
    if (input.mode === 'REHEARSAL') {
      // The advisory lock pins one client while the journal uses another.
      const controlPool = new Pool({ connectionString: this.options.controlDatabaseUrl!, max: 2, connectionTimeoutMillis: 5_000 });
      try {
        const repository = new PostgresBackupRepository(controlPool);
        const locked = await repository.tryWithBackupExclusionLock(
          () => this.executeRestore(input, repository),
        );
        if (locked === null) throw new RestoreOperationError('another backup or restore already owns the shared lock');
        return locked;
      } finally {
        await controlPool.end();
      }
    }
    const targetPool = new Pool({ connectionString: maintenanceDatabaseUrl(this.options.targetAdminDatabaseUrl), max: 1, connectionTimeoutMillis: 5_000 });
    try {
      const locked = await withTargetRestoreAdvisoryLock(targetPool, () => this.executeRestore(input, null));
      if (!locked.acquired) throw new RestoreOperationError('another backup or restore already owns the shared lock');
      return locked.value;
    } finally {
      await targetPool.end();
    }
  }

  private async preparePackage(input: { archiveOrId: string; remote?: boolean; expectedSha256?: string }): Promise<PreparedPackage> {
    checkSignal(this.options.signal);
    const isRemote = input.remote ?? isBackupId(input.archiveOrId);
    const workspace = await createRestoreWorkspace({
      root: this.options.workspaceRoot,
      forbiddenRoots: [process.cwd(), ...(this.options.filesRoot ? [this.options.filesRoot] : [])],
    });
    try {
      let descriptor: RemoteBackupDescriptor | null = null;
      let ciphertextBytes: number | null = null;
      let ciphertextSha256: string | null = null;
      if (isRemote) {
        if (!this.options.storage || !this.options.instanceId) throw new RestoreOperationError('R2 storage and instance id are required');
        descriptor = await resolveRemoteBackup(this.options.storage, this.options.instanceId, input.archiveOrId);
        const remote = await downloadAndVerifyRemote(
          this.options.storage,
          descriptor,
          workspace.ciphertextPath,
          this.options.signal,
        );
        // The operator's independent pin supplements the remote metadata check.
        if (input.expectedSha256 !== undefined && input.expectedSha256 !== remote.sha256) {
          throw new RestoreOperationError('remote ciphertext does not match --expected-sha256', 'RESTORE_CHECKSUM_FAILED');
        }
        ciphertextBytes = remote.contentLength;
        ciphertextSha256 = remote.sha256;
        await decryptAgeArchive({
          ciphertextPath: workspace.ciphertextPath,
          plaintextPath: workspace.plaintextPath,
          identityPath: resolveOperatorIdentity({ identityPath: this.options.identityPath }),
          signal: this.options.signal,
        });
      } else {
        const source = await stat(input.archiveOrId).catch(() => null);
        if (!source?.isFile()) throw new RestoreOperationError('local archive path is unavailable', 'RESTORE_CHECKSUM_FAILED');
        if (input.archiveOrId.endsWith('.tar')) {
          await copyFile(input.archiveOrId, workspace.plaintextPath);
        } else {
          await copyFile(input.archiveOrId, workspace.ciphertextPath);
          ciphertextBytes = (await stat(workspace.ciphertextPath)).size;
          ciphertextSha256 = await hashFile(workspace.ciphertextPath);
          if (!input.expectedSha256 || input.expectedSha256 !== ciphertextSha256) {
            throw new RestoreOperationError('local ciphertext requires a matching --expected-sha256', 'RESTORE_CHECKSUM_FAILED');
          }
          await decryptAgeArchive({
            ciphertextPath: workspace.ciphertextPath,
            plaintextPath: workspace.plaintextPath,
            identityPath: resolveOperatorIdentity({ identityPath: this.options.identityPath }),
            signal: this.options.signal,
          });
        }
      }

      const archive = await inspectPackageArchive(workspace.plaintextPath, undefined, this.options.signal);
      // Materialize metadata first. Component extraction happens only after
      // the manifest has fixed the allowlist and size/checksum expectations.
      await extractPackageMember(workspace.plaintextPath, 'manifest.json', workspace.manifestPath, undefined, this.options.signal);
      const manifestBytes = await readFile(workspace.manifestPath);
      const manifestRaw = JSON.parse(manifestBytes.toString('utf8')) as unknown;
      const manifest = parseRestoreManifest(manifestRaw);
      if (descriptor && manifest.backupId !== descriptor.backupId) {
        throw new RestoreOperationError('manifest backup id does not match the remote object', 'RESTORE_MANIFEST_INVALID');
      }
      const filesExpected = manifest.contents.files !== null;
      if (archive.members.includes('files.tar.zst') !== filesExpected) {
        throw new RestoreOperationError('files archive presence does not match the manifest', 'RESTORE_MANIFEST_INVALID');
      }
      await extractPackageMember(workspace.plaintextPath, 'checksums.sha256', workspace.checksumPath, undefined, this.options.signal);
      const sidecar = parseChecksumSidecar(
        await readFile(workspace.checksumPath, 'utf8'), filesExpected, manifest.formatVersion,
      );
      if (manifest.formatVersion === 2
        && createHash('sha256').update(manifestBytes).digest('hex') !== sidecar['manifest.json']) {
        throw new RestoreOperationError('manifest checksum mismatch', 'RESTORE_CHECKSUM_FAILED');
      }
      await extractPackageMember(
        workspace.plaintextPath,
        'database.dump',
        workspace.databaseDumpPath,
        undefined,
        this.options.signal,
        manifest.contents.database.bytes,
      );
      if (filesExpected) {
        await extractPackageMember(
          workspace.plaintextPath,
          'files.tar.zst',
          workspace.filesArchivePath,
          undefined,
          this.options.signal,
          manifest.contents.files!.bytes,
        );
      }
      const componentEvidence = {
        database: await verifyComponent(workspace.databaseDumpPath, manifest.contents.database, sidecar['database.dump']!),
        files: manifest.contents.files
          ? await verifyComponent(workspace.filesArchivePath, manifest.contents.files, sidecar['files.tar.zst']!)
          : null,
      };
      return { workspace, descriptor, manifest, componentEvidence, ciphertextBytes, ciphertextSha256 };
    } catch (error) {
      await removeRestoreWorkspace(workspace.root).catch(() => undefined);
      if (this.options.signal?.aborted) throw new RestoreCancelledError();
      throw mapRestoreError(error);
    }
  }

  private async executeRestore(
    input: {
      archiveOrId: string;
      remote?: boolean;
      mode: RestoreMode;
      targetDatabase: string;
      acknowledgeDestructiveRestore: boolean;
      expectedSha256?: string;
      targetFilesRoot?: string;
      keepFailedTarget?: boolean;
    },
    repository: BackupRepository | null,
  ) {
    const runId = randomUUID();
    let prepared: PreparedPackage | null = null;
    let target: NewTargetRestoreResult | null = null;
    let verifiedSource: UpdateRestoreRunInput['verifiedSource'];
    let restoreRunCreated = false;
    let platformAccessAdmin: string | undefined;
    try {
      if (repository) {
        const createInput: CreateRestoreRunInput = {
          id: runId,
          // A requested UUID or key is not yet a verified backup.
          backupId: null,
          mode: input.mode,
          initiatedBy: this.options.initiatedBy ?? 'operator-cli',
          targetDatabase: input.targetDatabase,
          preRestoreBackupId: null,
        };
        await repository.createRestoreRun(createInput);
        restoreRunCreated = true;
      }
      prepared = await this.preparePackage(input);
      if (prepared.descriptor && prepared.ciphertextSha256 && prepared.ciphertextBytes !== null) {
        verifiedSource = {
          backupId: prepared.manifest.backupId,
          key: prepared.descriptor.key,
          sha256: prepared.ciphertextSha256,
          bytes: prepared.ciphertextBytes,
        };
      }
      checkSignal(this.options.signal);
      // The caller selects an already installed, verified release. Read-only
      // inspect/verify remain usable for older backups without enabling restore.
      const release = await loadInstalledRecoveryCatalog(this.options.releaseSha ?? '');
      if (Boolean(release.profile) !== (prepared.manifest.formatVersion === 2)
        || (prepared.manifest.formatVersion === 2
          && prepared.manifest.platformProfile.profileVersion !== release.profile?.profileVersion)) {
        throw new RestoreOperationError('backup format does not match the selected release', 'RESTORE_FORMAT_UNSUPPORTED');
      }
      const profile: AccessProfile = release.profile
        ? { kind: 'v5b', guard: process.env.DB_GUARD_ROLE ?? '', profileVersion: release.profile.profileVersion }
        : { kind: 'v5a' };
      if (release.catalog.head?.version !== prepared.manifest.database.schemaVersion
        || (prepared.manifest.application.gitCommit !== null
          && prepared.manifest.application.gitCommit !== release.releaseSha)) {
        throw new RestoreOperationError('backup does not match the verified recovery release');
      }
      const platformRoles = release.platformAccess ? readPlatformRoles(process.env) : null;
      if (platformRoles) {
        platformAccessAdmin = this.options.platformAccessAdminDatabaseUrl;
        assertPlatformRestoreAdmin(this.options.targetAdminDatabaseUrl!, platformAccessAdmin, platformRoles);
      }
      const pgRestoreVersion = await inspectPgDumpArchive({
        dumpPath: prepared.workspace.databaseDumpPath,
        sourceServerVersion: prepared.manifest.database.serverVersion,
        databaseUrlForEnv: this.options.targetAdminDatabaseUrl,
        signal: this.options.signal,
      });
      await validateDumpMigrationHistory({ dumpPath: prepared.workspace.databaseDumpPath,
        databaseUrlForEnv: this.options.targetAdminDatabaseUrl!, catalog: release.catalog,
        expectedHead: prepared.manifest.database.schemaVersion, signal: this.options.signal });
      target = await restoreDumpIntoNewDatabase({
        adminDatabaseUrl: this.options.targetAdminDatabaseUrl!,
        targetDatabase: input.targetDatabase,
        dumpPath: prepared.workspace.databaseDumpPath,
        sourceServerVersion: prepared.manifest.database.serverVersion,
        productionDatabaseUrl: this.options.productionDatabaseUrl,
        keepFailedTarget: input.keepFailedTarget,
        platformRoles: platformRoles ?? undefined, profile,
        accessAdminDatabaseUrl: platformAccessAdmin,
        invocationId: runId,
        signal: this.options.signal,
      });
      checkSignal(this.options.signal);
      const databaseEvidence = await validateRestoredDatabase(target.targetDatabaseUrl, prepared.manifest, release.catalog, target.binding);
      // MOD-002 §9: restored operator accounts/sessions must never carry over
      // to the cutover; reset them before this target can receive traffic.
      await resetOperatorAccessInRestoredDatabase(target.targetDatabaseUrl, target.binding);
      await withBoundRestoreTarget(target.targetDatabaseUrl, target.binding,
        client => reconcilePeople(client, this.options.peopleLedgerPath, this.options.peopleCheckpoint, this.options.peopleArchive));
      const fullDataRestored = prepared.manifest.contents.files !== null;
      if (fullDataRestored) {
        if (!input.targetFilesRoot) throw new RestoreOperationError('FULL_DATA restore requires a new --target-files-root', 'RESTORE_INTEGRITY_FAILED');
        await restoreFullDataArchive(
          prepared.workspace.filesArchivePath,
          input.targetFilesRoot,
          prepared.workspace.root,
          this.options.signal,
          this.options.filesRoot ? [this.options.filesRoot] : [],
        );
      }
      checkSignal(this.options.signal);
      if (platformRoles) {
        const { binding, targetDatabase } = target;
        await sealRestoredPlatformAccess(target, platformAccessAdmin!, platformRoles, release.catalog, profile);
        checkSignal(this.options.signal);
        await withBoundRestoreTarget(targetDatabaseUrl(platformAccessAdmin!, targetDatabase), binding,
          (client) => verifyPlatformAccess(client, targetDatabase, platformRoles, 'restore-fenced', profile));
      }
      const evidence: SafeRestoreEvidence = {
        releaseSha: release.releaseSha,
        releaseArtifactSha256: release.artifactSha256,
        backupId: prepared.manifest.backupId,
        remoteKey: prepared.descriptor?.key ?? null,
        scope: prepared.manifest.backupScope,
        schemaVersion: prepared.manifest.database.schemaVersion,
        targetIdentity: target.binding.identity,
        pgRestoreVersion: pgRestoreVersion.raw,
        databaseBytes: prepared.componentEvidence.database.bytes,
        filesBytes: prepared.componentEvidence.files?.bytes ?? null,
        users: databaseEvidence.users,
        jobCards: databaseEvidence.jobCards,
        orphanJobCards: databaseEvidence.orphanJobCards,
        nonTerminalBackupRuns: databaseEvidence.nonTerminalBackupRuns,
        activeRestoreRuns: databaseEvidence.activeRestoreRuns,
        workerStateRows: databaseEvidence.workerStateRows,
        fullDataRestored,
        // Both the seal and the final bound verification checked the fenced
        // digest. The descriptor belongs to BR7 evidence, never the live host.
        ...(release.profile && prepared.manifest.formatVersion === 2 ? {
          pendingProfile: {
            status: 'pending' as const, invocationId: runId, databaseIdentity: target.binding.identity,
            sourceProfile: prepared.manifest.platformProfile,
            fencedAclDigest: release.profile.fencedAclDigest, rolsuper: true as const,
          },
        } : {}),
        ...(platformRoles ? { platformAccess: 'VERIFIED' as const, runtimeAccess: 'FENCED' as const } : {}),
      };
      checkSignal(this.options.signal);
      if (repository && restoreRunCreated && repository.updateRestoreRun) {
        const ready = await repository.updateRestoreRun(runId, {
          status: 'READY_FOR_CUTOVER',
          completedAt: null,
          verifiedSource,
          verificationResult: evidence,
          failureCode: null,
        });
        if (ready?.status !== 'READY_FOR_CUTOVER') {
          throw new RestoreOperationError('restore readiness could not be recorded');
        }
      } else if (platformRoles) {
        await persistEvidenceFile(target.targetDatabase, runId, evidence, this.options.evidenceDirectory, this.options.signal);
      } else {
        await persistDisasterRecoveryEvidence(target, runId, evidence, this.options.evidenceDirectory, this.options.signal);
      }
      return {
        outcome: 'READY_FOR_CUTOVER' as const,
        restoreRunId: runId,
        targetDatabase: input.targetDatabase,
        evidence,
      };
    } catch (error) {
      if (this.options.signal?.aborted) error = new RestoreCancelledError();
      if (target && !input.keepFailedTarget) {
        await cleanFailedRestoreTarget(this.options.targetAdminDatabaseUrl!, target.binding).catch(() => undefined);
      }
      if (restoreRunCreated && repository?.updateRestoreRun) {
        const sourceEvidence = verifiedSource
          ? { verifiedSource, verificationResult: { backupId: verifiedSource.backupId } }
          : {};
        if (error instanceof RestoreCancelledError) {
          await repository.updateRestoreRun(runId, {
            ...sourceEvidence, status: 'CANCELLED', completedAt: new Date(), failureCode: null,
          });
        } else {
          const mapped = mapRestoreError(error);
          await repository.updateRestoreRun(runId, {
            ...sourceEvidence,
            status: 'FAILED',
            completedAt: new Date(),
            failureCode: persistedFailureCode(mapped),
          });
        }
      }
      if (error instanceof RestoreCancelledError) throw error;
      throw mapRestoreError(error);
    } finally {
      if (prepared) await removeRestoreWorkspace(prepared.workspace.root).catch(() => undefined);
    }
  }
}

async function verifyComponent(
  filePath: string,
  expected: { bytes: number; sha256: string },
  sidecarSha256: string,
): Promise<{ bytes: number; sha256: string }> {
  if (!Number.isSafeInteger(expected.bytes) || expected.bytes < 0 || expected.bytes > MAX_RESTORE_COMPONENT_BYTES) {
    throw new RestoreOperationError('component size exceeds the supported restore bound', 'RESTORE_CHECKSUM_FAILED');
  }
  const file = await stat(filePath).catch(() => null);
  if (!file?.isFile() || file.size !== expected.bytes) throw new RestoreOperationError('component byte count does not match manifest', 'RESTORE_CHECKSUM_FAILED');
  const sha256 = await hashFile(filePath);
  if (!SHA256.test(sha256) || sha256 !== expected.sha256 || sha256 !== sidecarSha256) {
    throw new RestoreOperationError('component checksum does not match manifest and sidecar', 'RESTORE_CHECKSUM_FAILED');
  }
  return { bytes: file.size, sha256 };
}

async function persistDisasterRecoveryEvidence(
  target: NewTargetRestoreResult,
  runId: string,
  evidence: SafeRestoreEvidence,
  evidenceDirectory?: string,
  signal?: AbortSignal,
): Promise<void> {
  const { targetDatabase, targetDatabaseUrl, binding } = target;
  try {
    await withBoundRestoreTarget(targetDatabaseUrl, binding, (client) => client.query(
      `INSERT INTO restore_runs
        (id, backup_id, mode, status, initiated_by, target_database, verification_result)
       VALUES ($1, NULL, 'DISASTER_RECOVERY', 'READY_FOR_CUTOVER', 'operator-cli', $2, $3)`,
      [runId, targetDatabase, JSON.stringify(evidence)],
    ));
  } catch (error) {
    if (error instanceof RestorePostgresError) throw error;
    await persistEvidenceFile(targetDatabase, runId, evidence, evidenceDirectory, signal);
  }
}

async function persistEvidenceFile(targetDatabase: string, runId: string, evidence: SafeRestoreEvidence,
  evidenceDirectory?: string, signal?: AbortSignal): Promise<void> {
  const root = path.resolve(evidenceDirectory ?? process.env.RESTORE_EVIDENCE_DIR ?? path.join(os.tmpdir(), 'servora-med-restore-evidence'));
  await mkdir(root, { recursive: true, mode: 0o700 });
  const staging = await mkdtemp(path.join(root, '.br7-evidence-'));
  try {
    const pending = path.join(staging, 'ready.json');
    await writeFile(pending, JSON.stringify({
      restoreRunId: runId,
      status: 'READY_FOR_CUTOVER',
      targetDatabase,
      evidence,
    }), { mode: 0o600, flag: 'wx', signal });
    checkSignal(signal);
    // Publish only a complete record, without overwriting another invocation.
    await link(pending, path.join(root, `${runId}.json`));
  } finally {
    await rm(staging, { recursive: true, force: true }).catch(() => undefined);
  }
}
