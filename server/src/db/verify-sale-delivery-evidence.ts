import { closeDatabase, createDatabase } from './index.js';
import {
  deriveDeliveryEvidenceFromHistory,
  validateDeliveryChains,
} from '../modules/job-cards/delivery-evidence.js';
import {
  loadLinkedDeliveryEvidence,
  PostgresJobCardTransaction,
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
 * It is also the activation gate (§7): it reports the chain integrity of the
 * linked deliveries and compares every already-stored marker with the
 * derivation. A conflict, a chain error or the slice-A preflight blocks the
 * whole run and writes nothing, even with `--apply`. From SALE-003.1C a valid
 * predecessor chain is accepted; only a broken one blocks.
 *
 * Unlinked legacy deliveries are intentionally NOT filled: a null marker there
 * means "not evaluated", never "no evidence" (SALE-003.1 §2.3, decision 2).
 *
 * Usage:
 *   npm run sale-delivery-evidence:verify           # dry run, writes nothing
 *   npm run sale-delivery-evidence:verify -- --apply
 */

const MULTIPLE_LINKED_DELIVERIES = 'SALE_DELIVERY_EVIDENCE_MULTIPLE_LINKED_DELIVERIES';
const CHAIN_INVALID = 'SALE_DELIVERY_EVIDENCE_CHAIN_INVALID';
const CONFLICT = 'SALE_DELIVERY_EVIDENCE_CONFLICT';
const WRITE_SKIPPED = 'SALE_DELIVERY_EVIDENCE_WRITE_SKIPPED';
const VERIFY_FAILED = 'SALE_DELIVERY_EVIDENCE_VERIFY_FAILED';

type Mode = 'dry-run' | 'apply';

type PlannedWrite = {
  readonly row: LinkedDeliveryEvidenceRow;
  readonly evidence: 'DECLARED' | 'UNVERIFIABLE';
  readonly source: 'LEGACY_DERIVED' | 'LEGACY_UNVERIFIABLE';
  readonly occurredAt: Date | null;
};

type ReportedChainError = {
  readonly code: string;
  readonly saleId: string;
  readonly deliveryIds: readonly string[];
};

type PreflightError = {
  readonly organizationId: string;
  readonly saleId: string;
  readonly deliveryIds: readonly string[];
};

type Analysis = {
  readonly preflight: readonly PreflightError[];
  readonly chainErrors: readonly ReportedChainError[];
  readonly conflictIds: readonly string[];
  readonly consistent: number;
  readonly strengthened: number;
  readonly pending: number;
  readonly untouched: number;
  readonly planned: readonly PlannedWrite[];
};

type Summary = {
  readonly mode: Mode;
  readonly inspected: number;
  readonly alreadyMarked: number;
  readonly consistent: number;
  readonly conflicts: number;
  readonly strengthened: number;
  readonly pending: number;
  readonly derived: number;
  readonly unverifiable: number;
  readonly untouched: number;
  readonly preflightErrors: number;
  readonly chainErrors: number;
  readonly activationReady: boolean;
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

/**
 * §2.3 pre-flight, aligned with migration 079's partial index: a sale may have
 * more than one linked delivery only when every extra row is terminal
 * (CANCELLED/INVALIDATED). A valid attempt chain is NOT a preflight error —
 * root/fork/cycle/terminal-link problems are reported by
 * `validateDeliveryChains` with their own codes.
 */
function preflightErrors(rows: readonly LinkedDeliveryEvidenceRow[]): PreflightError[] {
  const bySale = new Map<string, string[]>();
  for (const row of rows) {
    if (row.status === 'CANCELLED' || row.status === 'INVALIDATED') continue;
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

/**
 * Pure analysis of one consistent snapshot. It never writes; the caller
 * decides whether the plan may be applied.
 */
function analyze(rows: readonly LinkedDeliveryEvidenceRow[]): Analysis {
  const preflight = preflightErrors(rows);
  // SALE-003.1C: a valid attempt chain is allowed from slice C on, so the
  // slice-A "any predecessor link is ahead of its writer" rule is gone. Every
  // other chain rule (same sale, terminal and replaceable predecessor, one
  // root, no fork, no cycle) still blocks the run.
  const chainErrors: ReportedChainError[] = validateDeliveryChains(rows.map((row) => ({
    id: row.id,
    organizationId: row.organizationId,
    deliverySourceSaleId: row.deliverySourceSaleId,
    status: row.status,
    deliveryPredecessorId: row.deliveryPredecessorId,
  })));

  const conflictIds: string[] = [];
  const planned: PlannedWrite[] = [];
  let consistent = 0;
  let strengthened = 0;
  let pending = 0;
  let untouched = 0;

  for (const row of rows) {
    const derivation = deriveDeliveryEvidenceFromHistory({
      status: row.status,
      staffCompletedAt: row.staffCompletedAt,
      items: row.items,
      activities: row.activities,
    });

    if (row.deliveryEvidence === null) {
      if (derivation === null) {
        untouched += 1;
        continue;
      }
      pending += 1;
      planned.push({
        row,
        evidence: derivation.evidence,
        source: derivation.evidence === 'DECLARED' ? 'LEGACY_DERIVED' : 'LEGACY_UNVERIFIABLE',
        // Explicit: never the run time when the source event time is unknown.
        occurredAt: derivation.evidence === 'DECLARED' ? derivation.occurredAt : null,
      });
      continue;
    }

    // An existing marker is never rewritten; it is only compared.
    if (row.deliveryEvidence === 'DECLARED') {
      if (derivation?.evidence === 'DECLARED') consistent += 1;
      else conflictIds.push(row.id);
      continue;
    }
    // Stored UNVERIFIABLE: a DECLARED derivation only strengthens it. Both
    // classes block a new attempt, so this is reported, never blocking.
    if (derivation?.evidence === 'DECLARED') strengthened += 1;
    else consistent += 1;
  }

  return {
    preflight,
    chainErrors,
    conflictIds,
    consistent,
    strengthened,
    pending,
    untouched,
    planned,
  };
}

async function main(): Promise<void> {
  const args = parseArguments(process.argv.slice(2));
  const mode: Mode = args.apply ? 'apply' : 'dry-run';
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) throw new Error('DATABASE_URL is required');

  const ranAt = new Date();
  const database = createDatabase(databaseUrl, {
    max: 1,
    applicationName: 'sale-delivery-evidence-verify',
  });
  let exitCode = 0;
  try {
    const client = await database.pool.connect();
    try {
      if (mode === 'dry-run') {
        // One snapshot for the cards, their items and their activities.
        await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      } else {
        // Lock every linked delivery card in id order before any history is
        // read. Every item/submission writer locks its card FOR UPDATE first,
        // so the history read under these locks cannot change before the write.
        await client.query('BEGIN');
        await client.query(
          `SELECT id FROM job_cards
            WHERE type = 'PRODUCT_DELIVERY' AND delivery_source_sale_id IS NOT NULL
            ORDER BY id
              FOR UPDATE`,
        );
      }

      const rows = await loadLinkedDeliveryEvidence(client);
      const analysis = analyze(rows);
      const blocked = analysis.preflight.length > 0
        || analysis.chainErrors.length > 0
        || analysis.conflictIds.length > 0;

      let derived = 0;
      let unverifiable = 0;
      if (mode === 'apply' && !blocked && analysis.planned.length > 0) {
        // The same single write point the live commands use, on the client
        // that holds the card locks.
        const tx = new PostgresJobCardTransaction(client);
        for (const write of analysis.planned) {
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
      }
      if (mode === 'dry-run' || !blocked) {
        // In dry run these are the counts the plan would write; in apply they
        // are the counts actually written.
        derived = analysis.planned.filter((write) => write.evidence === 'DECLARED').length;
        unverifiable = analysis.planned.filter((write) => write.evidence === 'UNVERIFIABLE').length;
      }

      if (blocked) {
        exitCode = 1;
        if (analysis.preflight.length > 0) {
          process.stderr.write(`${MULTIPLE_LINKED_DELIVERIES} ${JSON.stringify(analysis.preflight)}\n`);
        }
        if (analysis.chainErrors.length > 0) {
          process.stderr.write(`${CHAIN_INVALID} ${JSON.stringify(analysis.chainErrors)}\n`);
        }
        if (analysis.conflictIds.length > 0) {
          process.stderr.write(`${CONFLICT} ${JSON.stringify(analysis.conflictIds)}\n`);
        }
      }

      if (mode === 'dry-run' || blocked) {
        await client.query('ROLLBACK');
      } else {
        await client.query('COMMIT');
      }

      const summary: Summary = {
        mode,
        inspected: rows.length,
        alreadyMarked: rows.filter((row) => row.deliveryEvidence !== null).length,
        consistent: analysis.consistent,
        conflicts: analysis.conflictIds.length,
        strengthened: analysis.strengthened,
        pending: analysis.pending,
        derived,
        unverifiable,
        untouched: analysis.untouched,
        preflightErrors: analysis.preflight.length,
        chainErrors: analysis.chainErrors.length,
        activationReady: !blocked && analysis.pending === 0,
        ranAt: ranAt.toISOString(),
        releaseSha: releaseSha(),
      };
      process.stdout.write(`${JSON.stringify(summary)}\n`);
    } catch (error) {
      // Never leave a transaction open on a released client.
      try {
        await client.query('ROLLBACK');
      } catch {
        // The original failure stays authoritative.
      }
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${VERIFY_FAILED} ${message}\n`);
    exitCode = 1;
  } finally {
    await closeDatabase(database);
  }
  if (exitCode !== 0) process.exitCode = exitCode;
}

await main();
