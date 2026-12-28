import { readFile } from 'node:fs/promises';

import { compareMigrationState, loadMigrationCatalog } from './migration-catalog.js';

export interface MigrationStore {
  initialize(): Promise<void>;
  getAppliedVersions(): Promise<string[]>;
  applyMigration(version: string, sql: string): Promise<void>;
}

export type MigrationLogger = {
  info(message: string): void;
  error(message: string): void;
};

type RunMigrationsOptions = {
  migrationsDirectory: string;
  store: MigrationStore | { withMigrationLock<T>(fn: (store: MigrationStore) => Promise<T>): Promise<T> };
  logger?: MigrationLogger;
  requireOrderedPrefix?: boolean;
};

async function applyPending(
  migrationsDirectory: string,
  store: MigrationStore,
  logger: MigrationLogger,
  requireOrderedPrefix: boolean,
): Promise<{ appliedVersions: string[] }> {
  const catalog = await loadMigrationCatalog(migrationsDirectory);
  await store.initialize();

  const history = await store.getAppliedVersions();
  if (requireOrderedPrefix) {
    const state = compareMigrationState(catalog, history);
    if (state.status !== 'EMPTY' && state.status !== 'COMPATIBLE' && state.status !== 'BEHIND') {
      throw new Error(`MIGRATION_HISTORY_${state.status}`);
    }
  }
  const appliedVersions = new Set(history);
  const newlyApplied: string[] = [];

  for (const entry of catalog.entries) {
    if (appliedVersions.has(entry.version)) {
      continue;
    }

    const sql = await readFile(entry.path, 'utf8');
    try {
      await store.applyMigration(entry.version, sql);
      newlyApplied.push(entry.version);
      logger.info(`Migration applied: ${entry.filename}`);
    } catch (error) {
      logger.error(`Migration failed: ${entry.filename}`);
      throw error;
    }
  }

  return { appliedVersions: newlyApplied };
}

export async function runMigrations({
  migrationsDirectory,
  store,
  logger = console,
  requireOrderedPrefix = false,
}: RunMigrationsOptions): Promise<{ appliedVersions: string[] }> {
  if ('withMigrationLock' in store) {
    return store.withMigrationLock((session) => applyPending(migrationsDirectory, session, logger, requireOrderedPrefix));
  }
  return applyPending(migrationsDirectory, store, logger, requireOrderedPrefix);
}
