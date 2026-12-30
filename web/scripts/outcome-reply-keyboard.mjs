// From web/ run node scripts/outcome-reply-keyboard.mjs with Playwright browsers installed.
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import { createServer } from 'vite';

async function check(browser, origin, scenario) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(15000);
  const writes = [];
  const errors = [];
  let reads = 0;
  let triggered = false;
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/**', async route => {
    const req = route.request();
    if (req.method() !== 'GET') {
      writes.push(req.method());
      return route.fulfill({ json: { phase: 'AWAITING_MANAGER' } });
    }
    assert.equal(new URL(req.url()).pathname, '/api/job-cards/job/outcome-review');
    if (triggered && ++reads === 1) {
      if (scenario === 'retry') return route.fulfill({ status: 503, json: {} });
      await pending;
      if (scenario === 'radio-failure') return route.fulfill({ status: 503, json: {} });
    }
    const removed = reads === 1 && ['radio-removed', 'cancel-pending'].includes(scenario);
    return route.fulfill({ json: {
      jobVersion: 3, reviewId: removed ? null : 'open', reviewVersion: removed ? 0 : 1,
      phase: removed ? null : 'AWAITING_STAFF', proof: 'a'.repeat(64), kind: 'DELIVERY',
      actions: removed ? [] : ['REPORT_NOT_DELIVERED'], reason: null, items: [],
    } });
  });
  await page.route(origin + '/', route => route.fulfill({
    contentType: 'text/html', body: '<div id="root"></div><script type="module" src="/scripts/outcome-reply-keyboard.tsx"></script>',
  }));
  const focused = locator => locator.evaluate(node => node === document.activeElement);
  const radio = page.locator('[data-outcome-choice]');
  const send = page.locator('[data-outcome-submit]');
  const retry = page.getByRole('button', { name: 'Tekrar dene' });
  try {
    await page.goto(origin);
    await radio.check();
    await page.locator('textarea').fill('Teslim edilmedi.');
    await (scenario.startsWith('radio') ? radio : send).focus();
    triggered = true;
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.locator('[data-outcome-submit][aria-disabled=true]').waitFor();
    if (scenario === 'cancel-pending') {
      await page.getByRole('button', { name: 'Vazgeç' }).press('Enter');
    }
    if (scenario.startsWith('radio') || scenario === 'cancel-pending') {
      release();
      if (scenario === 'radio-failure') {
        await retry.waitFor();
        assert(await focused(retry), 'focus should reach retry when choices become disabled');
      } else {
        await radio.waitFor({ state: 'detached' });
        assert(await focused(page.getByRole('status')), 'focus should reach the closure notice');
      }
      assert.deepEqual(writes, []);
      return;
    }

    if (scenario === 'retry') await retry.focus();
    else assert(await focused(send));
    const key = scenario.startsWith('space') ? 'Space' : 'Enter';
    await page.keyboard.down(key);
    release();
    await page.locator('[data-outcome-submit]:not([aria-disabled])').waitFor();
    // Repeat without keyup after a successful read. Native button activation
    // must wait for a fresh press, even when submit already owned focus.
    if (scenario !== 'space') await page.keyboard.down(key);
    await page.keyboard.up(key);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.deepEqual(writes, []);
    assert.equal(reads, scenario === 'retry' ? 2 : 1);
    if (scenario === 'retry') {
      assert(await focused(page.locator('[data-outcome-fields] h3')));
      await send.focus();
    }
    assert(await focused(send));
    await Promise.all([page.waitForResponse(r => r.request().method() === 'POST'), page.keyboard.press(key)]);
    assert.deepEqual(writes, ['POST']);
  } finally {
    release();
    await page.close();
    assert.deepEqual(errors, []);
  }
}

const server = await createServer({
  configFile: false, logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false },
});
try {
  await server.listen();
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      for (const scenario of ['submit', 'space', 'space-repeat', 'retry', 'radio-removed', 'radio-failure', 'cancel-pending']) {
        try {
          await check(browser, origin, scenario);
          console.log(engine.name(), scenario, 'passed');
        } catch (error) {
          console.error(engine.name(), scenario, error);
          process.exitCode = 1;
        }
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  await server.close();
}
