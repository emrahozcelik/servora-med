import { readdir, readFile } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { expect, it } from 'vitest';

// P-06.5. All nine legacy fields use ListSearch. No raw input exceptions remain.
it('routes new search inputs through ListSearch', async () => {
  const inventory: Record<string, number> = {};
  for (const path of await readdir('src', { recursive: true })) {
    const file = path.split(sep).join('/');
    if (!file.endsWith('.tsx') || file === 'ui/ListFilters.tsx') continue;
    const code = await readFile(join('src', path), 'utf8');
    const count = code.match(/<input\b[^>]*?\btype\s*=\s*\{?\s*['"]search['"]/g)?.length ?? 0;
    if (count) inventory[file] = count;
  }
  expect(inventory).toEqual({});
});
