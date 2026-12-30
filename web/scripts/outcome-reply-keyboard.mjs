// From web/ run node scripts/outcome-reply-keyboard.mjs with Playwright browsers installed.
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import { createServer } from 'vite';

const server = await createServer({
  configFile: false, logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false },
});
try {
  await server.listen();
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
      page.setDefaultTimeout(5000);
      const writes = [];
      const errors = [];
      let reads = 0;
      page.on('pageerror', error => errors.push(error.message));
      await page.route('**/api/**', route => {
        const req = route.request();
        if (req.method() !== 'GET') {
          writes.push(req.method());
          return route.fulfill({ json: { phase: 'AWAITING_MANAGER' } });
        }
        assert.equal(new URL(req.url()).pathname, '/api/job-cards/job/outcome-review');
        if (++reads === 2) return route.fulfill({ status: 503, json: {} });
        return route.fulfill({ json: {
          jobVersion: 3, reviewId: 'open', reviewVersion: 1, phase: 'AWAITING_STAFF',
          actions: ['REPORT_NOT_DELIVERED'], proof: 'a'.repeat(64), kind: 'DELIVERY',
          reason: null, items: [],
        } });
      });
      await page.route(origin + '/', route => route.fulfill({
        contentType: 'text/html', body: '<div id="root"></div><script type="module" src="/scripts/outcome-reply-keyboard.tsx"></script>',
      }));
      await page.goto(origin);
      await page.locator('[data-outcome-choice]').check();
      await page.locator('textarea').fill('Teslim edilmedi.');
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      const retry = page.getByRole('button', { name: 'Tekrar dene' });
      await retry.focus();
      await page.keyboard.down('Enter');
      const send = page.locator('[data-outcome-submit]');
      await page.locator('[data-outcome-submit]:not([aria-disabled])').waitFor();
      // A second keydown before keyup has repeat=true and targets the new focus.
      await page.keyboard.down('Enter');
      await page.keyboard.up('Enter');
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.deepEqual(writes, []);
      assert.equal(reads, 3);
      assert(await page.locator('[data-outcome-fields] h3').evaluate(h => h === document.activeElement));
      await send.focus();
      await Promise.all([page.waitForRequest(r => r.method() === 'POST'), page.keyboard.press('Enter')]);
      assert.deepEqual(writes, ['POST']);
      assert.deepEqual(errors, []);
      console.log(engine.name(), 'passed');
    } finally {
      await browser.close();
    }
  }
} finally {
  await server.close();
}
