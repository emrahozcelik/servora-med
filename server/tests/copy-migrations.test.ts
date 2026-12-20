import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { copyMigrations } from '../scripts/copy-migrations.mjs';

let root: string;
let source: string;
let destination: string;
beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'servora-copy-migrations-'));
  source = path.join(root, 'src'); destination = path.join(root, 'dist');
  await mkdir(source);
  await writeFile(path.join(source, '001_initial.sql'), 'SELECT 1;\n');
  await writeFile(path.join(source, '002_next.sql'), 'SELECT 2;\n');
});
afterEach(async () => { await rm(root, { recursive: true, force: true }); });

describe('copy-migrations release inventory', () => {
  it('copies exactly the canonical SQL files with identical bytes', async () => {
    await expect(copyMigrations(source, destination)).resolves.toEqual(['001_initial.sql', '002_next.sql']);
    expect((await readdir(destination)).sort()).toEqual(['001_initial.sql', '002_next.sql']);
    expect(await readFile(path.join(destination, '002_next.sql'), 'utf8')).toBe('SELECT 2;\n');
  });

  it('does not keep stale or extra files from a reused dist', async () => {
    await mkdir(destination);
    await writeFile(path.join(destination, '000_removed.sql'), 'SELECT 0;\n');
    await writeFile(path.join(destination, '.gitkeep'), '\n');
    await writeFile(path.join(destination, '002_next.sql'), 'SELECT 99;\n');
    await copyMigrations(source, destination);
    expect((await readdir(destination)).sort()).toEqual(['001_initial.sql', '002_next.sql']);
    expect(await readFile(path.join(destination, '002_next.sql'), 'utf8')).toBe('SELECT 2;\n');
  });

  it('refuses a source with a placeholder, a non-canonical name, a directory or a symlink', async () => {
    for (const make of [
      () => writeFile(path.join(source, '.gitkeep'), '\n'),
      () => writeFile(path.join(source, 'README.md'), 'x'),
      () => writeFile(path.join(source, '3_short.sql'), 'SELECT 3;'),
      () => mkdir(path.join(source, '004_dir.sql')),
      () => symlink(path.join(source, '001_initial.sql'), path.join(source, '005_link.sql')),
    ]) {
      const before = new Set(await readdir(source));
      await make();
      await expect(copyMigrations(source, destination)).rejects.toThrow('MIGRATION_SOURCE_INVALID');
      for (const name of await readdir(source)) {
        if (!before.has(name)) await rm(path.join(source, name), { recursive: true, force: true });
      }
    }
  });

  it('keeps the repository migration source canonical (no placeholder or stray file)', async () => {
    const repoSource = fileURLToPath(new URL('../src/db/migrations', import.meta.url));
    const names = await readdir(repoSource);
    expect(names.filter((name) => !/^\d{3}_[A-Za-z0-9_]+\.sql$/.test(name))).toEqual([]);
    await expect(copyMigrations(repoSource, destination)).resolves.toHaveLength(names.length);
  });
});
