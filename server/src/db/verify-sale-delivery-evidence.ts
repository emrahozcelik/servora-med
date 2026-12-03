import { closeDatabase, createDatabase } from './index.js';
import { deriveDeliveryEvidenceFromHistory } from '../modules/job-cards/delivery-evidence.js';
import {
  loadLinkedDeliveryEvidence,
  PostgresJobCardRepository,
  type LinkedDeliveryEvidenceRow,
} from '../modules/job-cards/repository.js';

/**
 * SALE-003.1A §2.3: re-runnable legacy delivery evidence verification job.
 *
 * The 078 migration is additive and never backfills. This job derives the
 * write-once marker from each sale-linked PRODUCT_DELIVERY card's own history
 * and fills ONLY null markers, so a second run changes nothing. Code deployed
 * without the marker writers, and a rollback window, are closed by running it
 * again.
 *
 * Unlinked legacy deliveries are intentionally NOT filled: a null marker there
 * means "not evaluated", never "no evidence" (SALE-003.1 §2.3, decision 2).
 *
 * Usage:
 *   npm run sale-delivery-evidence:verify           # dry run, writes nothing
 *   npm run sale-delivery-evidence:verify -- --apply
 */

const MULTIPLE_LINKED_DELIVERIES = 'SALE_DELIVERY_EVIDENCE_MULTIPLE_LINKED_DELIVERIES';
const WRITE_SKIPPED = 'SALE_DELIVERY_EVIDENCE_WRITE_SKIPPED';

type Mode = 'dry-run' | 'apply';

type PlannedWrite = {
  readonly row: LinkedDeliveryEvidenceRow;
  readonly evidence: 'DECLARED' | 'UNVERIFIABLE';
  readonly source: 'LEGACY_DERIVED' | 'LEGACY_UNVERIFIABLE';
  readonly occurredAt: Date | null;
};

type Summary = {
  readonly mode: Mode;
  readonly inspected: number;
  readonly derived: number;
  readonly unverifiable: number;
  readonly untouched: number;
  readonly alreadyMarked: number;
  readonly preflightErrors: number;
  readonly ranAt: string;
  readonly releaseSha: string;
};

function parseArguments(argv: readonly string[]): { apply: boolean } {
  let apply = false;
  for (const entry of argv) {
    if (entry === '--apply') {
      apply = true;
      continue;
    }
    throw new Error(`Unsupported argument: ${entry}`);
  }
  return { apply };
}

function releaseSha(): string {
  const value = process.env.SERVORA_RELEASE_SHA?.trim();
  return value && value.length > 0 ? value : 'dev';
}

function saleKey(row: LinkedDeliveryEvidenceRow): string {
  return `${row.organizationId}:${row.deliverySourceSaleId}`;
}

/** §2.3 pre-flight: at most one linked delivery card per sale, ever. */
function preflightErrors(rows: readonly LinkedDeliveryEvidenceRow[]) {
  const bySale = new Map<string, string[]>();
  for (const row of rows) {
    const key = saleKey(row);
    const ids = bySale.get(key) ?? [];
    ids.push(row.id);
    bySale.set(key, ids);
  }
  return [...bySale.entries()]
    .filter(([, ids]) => ids.length > 1)
    .map(([key, ids]) => {
      const separator = key.indexOf(':');
      return {
        organizationId: key.slice(0, separator),
        saleId: key.slice(separator + 1),
        deliveryIds: ids,
      };
    });
}

const args = parseArguments(process.argv.slice(2));
const mode: Mode = args.apply ? 'apply' : 'dry-run';
const databaseUrl = process.env.DATABASE_URL?.trim();
if (!databaseUrl) throw new Error('DATABASE_URL is required');

const ranAt = new Date();
const database = createDatabase(databaseUrl, { max: 1, applicationName: 'sale-delivery-evidence-verify' });
let exitCode = 0;
try {
  const rows = await loadLinkedDeliveryEvidence(database.pool);
  const conflicts = preflightErrors(rows);
  let derived = 0;
  let unverifiable = 0;
  let untouched = 0;
  if (conflicts.length > 0) {
    // Fail closed: a sale with two linked delivery cards is a chain the job
    // cannot classify. Report, write nothing, exit non-zero.
    process.stderr.write(`${MULTIPLE_LINKED_DELIVERIES} ${JSON.stringify(conflicts)}\n`);
    exitCode = 1;
  } else {
    const candidates = rows.filter((row) => row.deliveryEvidence === null);
    const planned: PlannedWrite[] = [];
    for (const row of candidates) {
      const derivation = deriveDeliveryEvidenceFromHistory({
        status: row.status,
        staffCompletedAt: row.staffCompletedAt,
        items: row.items,
        activities: row.activities,
      });
      if (derivation === null) {
        untouched += 1;
        continue;
      }
      planned.push({
        row,
        evidence: derivation.evidence,
        source: derivation.evidence === 'DECLARED' ? 'LEGACY_DERIVED' : 'LEGACY_UNVERIFIABLE',
        // Explicit: never the run time when the source event time is unknown.
        occurredAt: derivation.evidence === 'DECLARED' ? derivation.occurredAt : null,
      });
    }
    if (mode === 'apply' && planned.length > 0) {
      const repository = new PostgresJobCardRepository(database.pool);
      await repository.executeTransaction(async (tx) => {
        for (const write of planned) {
          const written = await tx.markDeliveryEvidence({
            organizationId: write.row.organizationId,
            jobCardId: write.row.id,
            evidence: write.evidence,
            source: write.source,
            occurredAt: write.occurredAt,
            recordedAt: ranAt,
          });
          // A null marker can only be written once; a skipped write means the
          // row changed under this run, so fail closed and roll everything back.
          if (!written) throw new Error(`${WRITE_SKIPPED} ${write.row.id}`);
        }
      });
    }
    derived = planned.filter((write) => write.evidence === 'DECLARED').length;
    unverifiable = planned.filter((write) => write.evidence === 'UNVERIFIABLE').length;
  }
  const summary: Summary = {
    mode,
    inspected: rows.length,
    derived,
    unverifiable,
    untouched,
    alreadyMarked: rows.filter((row) => row.deliveryEvidence !== null).length,
    preflightErrors: conflicts.length,
    ranAt: ranAt.toISOString(),
    releaseSha: releaseSha(),
  };
  process.stdout.write(`${JSON.stringify(summary)}\n`);
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`SALE_DELIVERY_EVIDENCE_VERIFY_FAILED ${message}\n`);
  exitCode = 1;
} finally {
  await closeDatabase(database);
}
if (exitCode !== 0) process.exitCode = exitCode;
