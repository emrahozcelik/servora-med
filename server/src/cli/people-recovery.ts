import { archivePeople, openPeopleArchive, pinPeopleArchive } from '../modules/backup/restore/people-archive.js';
import { writeFile } from 'node:fs/promises';
import { Pool } from 'pg';
import { capturePeopleLedger, checkpoint } from '../modules/backup/restore/people.js';

// Read from an explicitly selected frozen recovery source, never from the
// restored target or an implicitly inherited application connection.
async function main() {
  const [mode, output, ...extra] = process.argv.slice(2);
  if (process.argv.length === 3) {
    if (mode === 'archive') return archivePeople();
    if (mode === 'pin') return process.stdout.write(await pinPeopleArchive() + '\n');
    if (mode === 'verify') {
      await openPeopleArchive();
      return;
    }
  }
  const connectionString = process.env.PEOPLE_RECOVERY_SOURCE_URL;
  if (!connectionString || extra.length ||
      !(mode === 'export' && output || mode === 'checkpoint' && output === undefined)) {
    throw new Error('invalid arguments');
  }
  const pool = new Pool({ connectionString, max: 1, connectionTimeoutMillis: 5000 });
  try {
    const client = await pool.connect();
    try {
      const data = await capturePeopleLedger(client);
      if (mode === 'checkpoint') process.stdout.write(checkpoint(data) + '\n');
      else await writeFile(output!, data, { mode: 0o600, flag: 'wx' });
    } finally { client.release(); }
  } finally { await pool.end(); }
}

main().catch(() => {
  process.stderr.write('People recovery failed. Check source, witness, archive permissions and arguments.\n');
  process.exitCode = 1;
});
