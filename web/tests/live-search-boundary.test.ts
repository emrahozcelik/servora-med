import { readdir, readFile } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { expect, it } from 'vitest';

// P-06.5. Existing specialist fields have separate workflows. Reduce this inventory
// when migrating one. A new raw search needs a documented exception in DESIGN.md.
const existingFields: Record<string, number> = {
  'StaffProfiles.tsx': 1,
  'content/DocumentationPage.tsx': 1,
  'content/HelpCenterPage.tsx': 1,
  'jobs/SaleContactSelect.tsx': 1,
  'messaging/MessagingPage.tsx': 2,
  'reports/CustomerReport.tsx': 1,
  'reports/StaffPerformanceReport.tsx': 1,
  'shell/CommandPalette.tsx': 1,
};

it('routes new search inputs through ListSearch', async () => {
  const inventory: Record<string, number> = {};
  for (const path of await readdir('src', { recursive: true })) {
    const file = path.split(sep).join('/');
    if (!file.endsWith('.tsx') || file === 'ui/ListFilters.tsx') continue;
    const code = await readFile(join('src', path), 'utf8');
    const count = code.match(/<input\b[^>]*?\btype\s*=\s*\{?\s*['"]search['"]/g)?.length ?? 0;
    if (count) inventory[file] = count;
  }
  expect(inventory).toEqual(existingFields);
});
