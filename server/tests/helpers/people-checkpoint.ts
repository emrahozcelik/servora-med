import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Pool } from 'pg';
import { capturePeopleLedger, checkpoint } from '../../src/modules/backup/restore/people.js';

export async function peopleCheckpointFixture(pool: Pool, root: string) {
  const client = await pool.connect();
  try {
    const peopleLedgerPath = path.join(root, randomUUID() + '.ledger');
    await writeFile(peopleLedgerPath, await capturePeopleLedger(client), { mode: 0o600, flag: 'wx' });
    return { peopleLedgerPath, peopleCheckpoint: checkpoint(await capturePeopleLedger(client)) };
  } finally {
    client.release();
  }
}
