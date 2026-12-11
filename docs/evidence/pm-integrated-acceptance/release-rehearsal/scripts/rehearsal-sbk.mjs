// Builds a plaintext BR2 .sbk.tar from a database with the INSTALLED release's
// own backup engine (same pattern as server/tests/platform-db-access-postgres
// makePackage). Isolated rehearsal only; synthetic data.
// Usage: node rehearsal-sbk.mjs <releaseDir> <outDir>   (DATABASE_URL from env)
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';

const [releaseDir, outDir] = process.argv.slice(2);
const databaseUrl = process.env.DATABASE_URL;
if (!releaseDir || !outDir || !databaseUrl) throw new Error('usage: rehearsal-sbk.mjs <releaseDir> <outDir> with DATABASE_URL');
const sha = path.basename(releaseDir);
const dist = path.join(releaseDir, 'server/dist/modules/backup');
const require = createRequire(path.join(releaseDir, 'server/package.json'));
const { Pool } = require('pg');
const { LocalBackupEngine } = await import(path.join(dist, 'engine.js'));
const { PostgresBackupRepository } = await import(path.join(dist, 'repository.js'));
const { BackupService } = await import(path.join(dist, 'service.js'));

const runtime = new Pool({ connectionString: databaseUrl });
try {
  const admin = (await runtime.query(
    `SELECT id, organization_id, name, email FROM users WHERE role = 'ADMIN' ORDER BY created_at LIMIT 1`,
  )).rows[0];
  const repository = new PostgresBackupRepository(runtime);
  const backup = new BackupService(repository);
  const request = await backup.requestManualBackup({
    id: admin.id, organizationId: admin.organization_id, name: admin.name, email: admin.email,
    role: 'ADMIN', mustChangePassword: false, isActive: true, version: 1,
  }, { clientActionId: randomUUID(), scope: 'DATABASE' });
  const packaged = await new LocalBackupEngine({
    repository, service: backup, pool: runtime, databaseUrl,
    tempRoot: outDir, filesRoot: null,
    application: { applicationVersion: 'release-rehearsal', gitCommit: sha },
  }).buildLocalBackup(request.id);
  if (packaged.outcome !== 'packaged') throw new Error(`package failed: ${packaged.failureCode}`);
  // No R2 upload in an isolated rehearsal: close the run as the test fixture does.
  await backup.markFailed(request.id, 'R2_UPLOAD_FAILED', 'Isolated rehearsal package ends before remote upload');
  console.log(JSON.stringify({ step: 'sbk', release: sha, packagePath: packaged.packagePath }));
} finally {
  await runtime.end();
}
