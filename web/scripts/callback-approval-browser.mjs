import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium, webkit } from 'playwright';
import { preview } from 'vite';
const dir = process.env.OUTCOME_BROWSER_DIR;
await mkdir(dir, { recursive: true, mode: 0o700 });
let input = '';
for await (const chunk of process.stdin) input += chunk;
const { api, cases } = JSON.parse(input);
assert.match(api, /^http:\/\/127\.0\.0\.1:\d+$/);
const server = await preview({
  configFile: false,
  logLevel: 'error',
  preview: {
    host: '127.0.0.1',
    port: 0,
    proxy: { '/api': { target: api } },
  },
});
const url = 'http://127.0.0.1:' + server.httpServer.address().port;
const checks = [];
async function run(browser, { k, engine, id, manager, saleId, saleVersion }) {
  const visit = k === 'visit';
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', locale: 'tr-TR', timezoneId: 'Europe/Istanbul',
  });
  await context.route('**/*', route => new URL(route.request().url()).origin === url ? route.continue() : route.abort());
  await context.addCookies([{ name: 'servora_session', value: manager, httpOnly: true, url }]);
  const page = await context.newPage();
  function gate() {
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    const timeout = setTimeout(() => resolve(undefined), 10000);
    return { promise: promise.then(value => {
      clearTimeout(timeout);
      assert(value !== undefined, 'Timed out waiting for a controlled response');
      return value;
    }), resolve };
  }
  const errors = [];
  page.on('pageerror', error => errors.push(error.name));
  page.setDefaultTimeout(6500);
  const dialog = page.locator('.reason-dialog');
  const open = () => page.getByRole('button', { name: 'Kontrolü tamamla ve işi kapat', exact: true }).click();
  const close = () => dialog.getByRole('button', { name: 'Vazgeç', exact: true }).click();
  const photo = async name => {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: dir + '/' + engine + '-' + k + '-' + name + '.png' });
  };
  const add = dialog.locator('#callback-add');
  const contact = dialog.locator('#callback-contact');
  const approve = dialog.getByRole('button', { name: /^İşi onayla/ });
  const crmPath = '**/api/customers/*/contacts';
  const crmWrites = [];
  page.on('request', req => {
    if (req.method() === 'POST' && new URL(req.url()).pathname.endsWith('/contacts')) crmWrites.push(req);
  });
  async function prepareContact(phone) {
    await add.click();
    await dialog.locator('#callback-name').fill('İkinci irtibat');
    await dialog.locator('#callback-phone').fill(phone);
  }
  async function check(name) {
    const metrics = await dialog.evaluate(el => {
      const targets = [...el.querySelectorAll('button, select, input, textarea, summary')].filter(node =>
        !node.matches('.wheel-field-proxy[aria-hidden=true]') && node.getClientRects().length && !node.closest('[hidden]') &&
        (node.tagName === 'SUMMARY' || !node.closest('details:not([open])'))).map(node => {
          const { width, height } = (node.type === 'checkbox' ? node.closest('label') ?? node.labels[0] : node).getBoundingClientRect();
          return { control: node.id || node.tagName, width, height };
        });
      const undersized = targets.filter(box => box.width < 44 || box.height < 44);
      const r = el.getBoundingClientRect();
      const b = el.querySelector('#callback-add')?.getBoundingClientRect();
      return { width: innerWidth, height: innerHeight, targets: targets.length, undersized, overflow: Math.max(0, el.scrollWidth - el.clientWidth,
        document.documentElement.scrollWidth - innerWidth), addVisible: !!b && b.bottom <= r.bottom && b.top >= r.top };
    });
    checks.push({ engine, k, name, ...metrics });
    await photo(name);
    assert.equal(metrics.undersized.length, 0, JSON.stringify(metrics));
    assert(metrics.overflow <= 1, JSON.stringify(metrics));
    if (name === '390' || name === '320') assert(metrics.addVisible, 'Action below fold');
  }
  try {
    const posts = [];
    page.on('request', req => {
      if (req.method() === 'POST' && new URL(req.url()).pathname.endsWith('/approve')) posts.push(req.postData());
    });
    if (k === 'paired') {
      await page.route('**/job-cards/' + saleId + '/sale-details*', route =>
        route.fulfill({ status: 503, json: { message: 'Unavailable' } }), { times: 1 });
    }
    await page.goto(url + '/jobs/' + id);
    if (k === 'card-recheck') {
      const action = page.getByRole('button', { name: 'Kontrolü tamamla ve işi kapat', exact: true });
      await action.waitFor();
      const title = await page.locator('h1').first().innerText();
      const waiting = gate();
      const release = gate();
      await page.route('**/field-verification?*', route =>
        route.fulfill({ status: 404, json: { code: 'JOB_CARD_NOT_FOUND' } }), { times: 1 });
      await page.route('**/api/job-cards/' + id + '?*', async route => {
        waiting.resolve(true);
        await release.promise;
        if (engine === 'webkit') await route.abort();
        else await route.fulfill({ status: 503, json: {} });
      }, { times: 1 });
      await open();
      await waiting.promise;
      await dialog.waitFor({ state: 'hidden' });
      assert.equal(await action.count(), 0);
      assert(!(await page.locator('body').innerText()).includes(title));
      release.resolve(true);
      const retry = page.getByRole('button', { name: 'Erişimi tekrar kontrol et' });
      await retry.waitFor();
      assert(!(await page.locator('body').innerText()).includes(title));
      await photo('blocked');
      await retry.press('Enter');
      await action.waitFor();
      assert.equal(await page.locator('h1').first().innerText(), title);
      assert.equal(await dialog.count(), 0);
      assert.equal(posts.length + crmWrites.length, 0);
      assert.deepEqual(errors, []);
      console.log('screen:', engine, k, 'passed');
      return;
    }
    if (k === 'items-recheck') {
      await open();
      const qty = dialog.locator('[data-delivery-quantity]').first();
      await qty.waitFor();
      assert.equal(await qty.inputValue(), '1');
      // Simulate a coherent later sale snapshot without changing the pending fixture.
      await page.route('**/api/job-cards/' + saleId + '?*', async route => {
        const response = await route.fetch();
        await route.fulfill({ response, json: { ...await response.json(), version: saleVersion + 1 } });
      });
      await page.route('**/api/job-cards/' + saleId + '/sale-details*', async route => {
        const response = await route.fetch();
        const data = await response.json();
        data.items[0].quantity = '6';
        await route.fulfill({ response, json: { ...data, jobCardVersion: saleVersion + 1 } });
      });
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      const review = dialog.getByLabel('Teslim ürünlerini ve miktarlarını kontrol ettim');
      await review.waitFor();
      assert.equal(await qty.inputValue(), '6');
      assert(!(await review.isChecked()));
      await page.setViewportSize({ width: 320, height: 568 });
      await review.scrollIntoViewIfNeeded();
      await check('review-320');
      await review.press('Space');
      assert(await review.isChecked());
      assert(await review.evaluate(el => el === document.activeElement));
      assert.equal(posts.length + crmWrites.length, 0);
      assert.deepEqual(errors, []);
      console.log('screen:', engine, k, 'passed');
      return;
    }
    if (k === 'editor-error') {
      await open();
      const release = gate();
      await page.route('**/assets/CallbackContactForm-*.js', async route => {
        await release.promise;
        await route.abort();
      }, { times: 1 });
      await add.press('Enter');
      await dialog.getByText('İrtibat formu yükleniyor…').waitFor();
      const cancel = dialog.getByRole('button', { name: 'Vazgeç', exact: true });
      await cancel.focus();
      release.resolve(true);
      await dialog.getByText(/İrtibat formu yüklenemedi/).waitFor();
      assert(await cancel.evaluate(el => document.activeElement === el));
      assert.equal(await dialog.locator('[data-field-verification]').getAttribute('tabindex'), null);
      assert.equal(crmWrites.length + posts.length, 0);
      assert.deepEqual(errors, []);
      console.log('screen:', engine, k, 'passed');
      return;
    }
    if (k === 'session' || k === 'lost-card' || k === 'denied-card') {
      await open();
      if (k === 'session' || k === 'lost-card') {
        const chunk = gate();
        const release = gate();
        await page.route('**/assets/CallbackContactForm-*.js', async route => {
          chunk.resolve(true);
          await release.promise;
          await route.continue();
        }, { times: 1 });
        await add.press('Enter');
        await chunk.promise;
        await dialog.getByText('İrtibat formu yükleniyor…').waitFor();
        assert(await dialog.locator('[data-field-verification]').evaluate(el => document.activeElement === el));
        const cancel = dialog.getByRole('button', { name: 'Vazgeç', exact: true });
        if (k === 'session') await cancel.focus();
        release.resolve(true);
        const name = dialog.locator('#callback-name');
        await name.waitFor();
        assert(await (k === 'session' ? cancel : name).evaluate(el => document.activeElement === el),
          'A slow editor must respect the current keyboard focus');
        await name.fill('İkinci irtibat');
        await dialog.locator('#callback-phone').fill('02120000008');
      } else await prepareContact('02120000008');
      const save = dialog.locator('#callback-save');
      const title = await page.locator('h1').first().innerText();
      if (k === 'denied-card') {
        await page.route(crmPath, route => route.fulfill({ status: 403, json: {} }), { times: 1 });
        await page.route('**/api/job-cards/' + id + '?*', route =>
          route.fulfill({ status: 403, json: {} }), { times: 1 });
      } else {
        // Use the real server with no session or a separate synthetic tenant.
        await context.clearCookies();
        if (k === 'lost-card') {
          const other = cases.find(row => row.engine === engine && row.k === 'normal');
          await context.addCookies([{ name: 'servora_session', value: other.manager, httpOnly: true, url }]);
        }
      }
      const write = page.waitForResponse(res => res.request().method() === 'POST' &&
        new URL(res.url()).pathname.endsWith('/contacts'));
      const canonical = k !== 'session' && page.waitForResponse(res =>
        new URL(res.url()).pathname === '/api/job-cards/' + id);
      await save.click();
      const status = (await write).status();
      if (k === 'session') assert.equal(status, 401);
      else assert([403, 404].includes(status));
      if (canonical) {
        assert([403, 404].includes((await canonical).status()));
        await page.getByText('İşin güncel kaydına artık erişilemiyor.').waitFor();
      }
      await dialog.waitFor({ state: 'hidden' });
      await page.getByText(title, { exact: true }).first().waitFor({ state: 'hidden' });
      if (k === 'session') await page.getByText('Hesabınıza giriş yapın').waitFor();
      assert.equal(await page.locator('#callback-name, #callback-contact, .approval-plan').count(), 0);
      assert.equal(crmWrites.length, 1);
      assert.equal(posts.length, 0);
      assert.deepEqual(errors, []);
      await photo('cleared');
      console.log('screen:', engine, k, 'passed');
      return;
    }
    if (k === 'paired') {
      await open();
      const retry = dialog.getByRole('button', { name: 'Bağlı satış bilgisini yeniden dene' });
      await retry.waitFor();
      assert.match(await dialog.innerText(), /hangi kayıtları kapsayacağı henüz belli değil/);
      assert.doesNotMatch(await dialog.innerText(), /İş kapanacak|Gönderim,/);
      await dialog.locator('h2').first().scrollIntoViewIfNeeded();
      await photo('scope');
      await contact.selectOption({ index: 1 });
      await dialog.locator('#callback-in-person').check();
      await dialog.locator('#field-verification-time').click();
      await page.locator('.wheel-sheet-actions .primary-button').click();
      const findings = dialog.locator('#callback-findings');
      await findings.fill('Klinik görüşmeyi ve ürünleri doğruladı.');
      const plan = dialog.locator('.approval-plan');
      await plan.locator('summary').click();
      await plan.locator('textarea').fill('Klinik tanıtımını planlayın.');
      await plan.locator('summary').click();
      await dialog.getByRole('button', { name: 'Onay notu ekle' }).click();
      const note = dialog.getByLabel('Onay notu', { exact: true });
      await note.fill('Satışı kontrol ettim.');
      assert(await approve.isDisabled());
      assert(await dialog.getByRole('button', { name: 'Vazgeç', exact: true }).isEnabled());
      await approve.evaluate(button => button.click());
      await approve.evaluate(button => button.form.requestSubmit());
      // Keyboard activation of the recovery button must only re-read the pair.
      // requestSubmit above exercises the form guard independently of button state.
      assert.equal(posts.length, 0);
      await retry.scrollIntoViewIfNeeded();
      await check('error');
      await page.setViewportSize({ width: 320, height: 568 });
      await check('pair-error-320');
      await page.setViewportSize({ width: 390, height: 844 });
      await retry.press('Enter');
      await dialog.getByText(/Bu onay bağlı satış kaydını da tamamlar/).waitFor();
      assert(await dialog.evaluate(el => el.contains(document.activeElement)));
      assert(await dialog.locator('a[href="/jobs/' + saleId + '"]').isVisible());
      assert.equal(await plan.locator('textarea').inputValue(), 'Klinik tanıtımını planlayın.');
      assert.equal(await note.inputValue(), 'Satışı kontrol ettim.');
      assert.equal(await findings.inputValue(), 'Klinik görüşmeyi ve ürünleri doğruladı.');
      const delivery = dialog.getByLabel('Teslim işi aç', { exact: true });
      await delivery.check();
      await dialog.getByRole('button', { name: 'İşi onayla, takip ve teslim işlerini aç' }).waitFor();
      await dialog.locator('[data-sale-pair="approve"]').evaluate(el => el.scrollIntoView({ block: 'start' }));
      await check('recovered');
      assert.equal(posts.length, 0);
      await approve.click();
      await page.locator('[data-field-verification-audit="true"]').waitFor();
      assert.equal(posts.length, 1);
      const body = JSON.parse(posts[0]);
      assert.equal(body.expectedSaleVersion, saleVersion);
      assert(body.delivery && body.followUp);
      await page.route('**/field-verification?*', route =>
        route.fulfill({ status: 503, json: { message: 'Unavailable' } }), { times: 2 });
      await page.reload();
      const history = page.getByRole('region', { name: 'Müşteri teyidi geçmişi' });
      await history.getByRole('alert').waitFor();
      const reload = history.getByRole('button', { name: 'Teyit geçmişini yeniden yükle' });
      assert.equal(await history.getByRole('button').count(), 1);
      assert.equal(await page.locator('#callback-add, #callback-contact, [data-field-verification-audit]').count(), 0);
      await reload.scrollIntoViewIfNeeded();
      assert((await reload.boundingBox()).height >= 44);
      await photo('history-error');
      const failedAgain = page.waitForResponse(response =>
        response.url().includes('/field-verification?') && response.status() === 503);
      await reload.press('Enter');
      await failedAgain;
      await history.getByRole('alert').waitFor();
      assert(await reload.evaluate(button => button === document.activeElement));
      await page.keyboard.press('Enter');
      const recovered = page.locator('[data-field-verification-audit="true"]');
      await recovered.waitFor();
      assert(await recovered.evaluate(el => el === document.activeElement));
      assert.match(await recovered.innerText(), /Klinik görüşmeyi ve ürünleri doğruladı/);
      assert.equal(await history.count(), 0);
      assert.equal(posts.length, 1);
      await recovered.scrollIntoViewIfNeeded();
      await photo('history-restored');
      assert.deepEqual(errors, []);
      console.log('screen:', engine, k, 'passed');
      return;
    }
    if (k.startsWith('race-')) {
      // Hold one old verification GET past dismissal. The second dialog
      // approves a real normal visit. Control the order of the two replies.
      await page.evaluate(() => {
        const read = window.fetch.bind(window);
        window.fetch = (input, init) => {
          if (!String(input).includes('/field-verification?')) return read(input, init);
          window.fetch = read;
          return new Promise(resolve => {
            window.releaseOldVerification = () => resolve(Response.json({}, { status: 403 }));
          });
        };
      });
      await open();
      await page.waitForFunction(() => Boolean(window.releaseOldVerification));
      await close();
      await open();
      await approve.waitFor();
      const pending = gate();
      const releaseReceipt = gate();
      await page.route('**/approve*', async route => {
        const response = await route.fetch();
        pending.resolve(response.ok());
        await releaseReceipt.promise;
        await route.fulfill({ response });
      }, { times: 1 });
      await approve.click();
      assert(await pending.promise);
      const card = '**/api/job-cards/' + id + '?*';
      const terminal = page.getByText('İşin güncel kaydına artık erişilemiyor.', { exact: true });
      if (k === 'race-receipt') {
        await page.route(card, next => next.fulfill({ status: 403, json: {} }));
        await page.evaluate(() => window.releaseOldVerification());
        await terminal.waitFor();
        const delivered = page.waitForResponse(res => res.request().method() === 'POST' &&
          new URL(res.url()).pathname.endsWith('/approve'));
        releaseReceipt.resolve(true);
        await (await delivered).finished();
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        assert(await terminal.isVisible());
      } else {
        releaseReceipt.resolve(true);
        await dialog.waitFor({ state: 'hidden' });
        const checked = gate();
        let reads = 0;
        await page.route(card, async next => {
          reads++;
          if (reads === 1) return next.fulfill({ status: 403, json: {} });
          if (k === 'race-denied') await next.fulfill({ status: 404, json: {} });
          else {
            const current = await next.fetch();
            assert.equal(current.status(), 200);
            await next.fulfill({ response: current });
          }
          checked.resolve(true);
        });
        await page.evaluate(() => window.releaseOldVerification());
        await checked.promise;
        if (k === 'race-denied') await terminal.waitFor();
        else {
          await page.getByText('Tamamlandı', { exact: true }).first().waitFor();
          assert.equal(await terminal.count(), 0);
        }
        assert.equal(reads, 2);
      }
      assert.equal(posts.length, 1);
      assert.equal(await dialog.count(), 0);
      await photo('settled');
      assert.deepEqual(errors, []);
      console.log('screen:', engine, k, 'passed');
      return;
    }
    if (k === 'normal') {
      await open();
      await approve.waitFor();
      await page.waitForFunction(() => !document.querySelector('.reason-dialog button[type=submit]')?.disabled);
      assert.equal(await dialog.locator('#callback-add, #callback-contact, .approval-plan').count(), 0);
      await photo('ready');
      // The approval receipt advances the rendered version. A denied history
      // read and denied canonical card must clear this new snapshot too.
      await page.route('**/field-verification?*', async route => {
        await page.route('**/api/job-cards/' + id + '?*', next =>
          next.fulfill({ status: 404, json: {} }), { times: 1 });
        await route.fulfill({ status: 403, json: {} });
      }, { times: 1 });
      await approve.click();
      await dialog.waitFor({ state: 'hidden' });
      await page.getByText('İşin güncel kaydına artık erişilemiyor.').waitFor();
      assert.equal(posts.length, 1);
      await photo('access-lost');
      assert.deepEqual(errors, []);
      console.log('screen:', engine, k, 'passed');
      return;
    }
    if (visit) {
      await page.route('**/field-verification?*', route => route.fulfill({ status: 503, json: { message: 'Unavailable' } }), { times: 1 });
      await open();
      const retry = dialog.getByRole('button', { name: 'Yeniden yükle' });
      await retry.waitFor();
      assert.equal(await add.count(), 0);
      await retry.press('Enter');
      await page.waitForFunction(() => document.activeElement?.id === 'callback-add');
      await close();
      // Keep must not appear until the current field verification has been read.
      const delayedHold = gate();
      const readingHold = gate();
      await page.route('**/field-verification?*', async route => {
        const result = await route.fetch();
        const body = await result.json();
        readingHold.resolve(true);
        await delayedHold.promise;
        body.review.plan = { generation: 1, kind: 'FOLLOW_UP_HOLD', state: 'EXPIRED', startsAt: body.review.actual };
        await route.fulfill({ response: result, json: body });
      }, { times: 1 });
      await open();
      await readingHold.promise;
      assert.equal(await dialog.getByRole('button', { name: 'Ayrılan saati koru' }).count(), 0);
      delayedHold.resolve(true);
      await dialog.getByText(/Ayrılan takip randevusunun süresi doldu/).waitFor();
      assert.equal(await dialog.getByRole('button', { name: 'Ayrılan saati koru' }).count(), 0);
      await dialog.getByRole('button', { name: 'Süresi dolan saati bırak' }).click();
      assert(await dialog.getByLabel(/Ayrılan saati bırakma gerekçesi/).evaluate(el => el.required));
      await photo('expired');
      await close();
      await page.waitForFunction(() => document.activeElement?.textContent === 'Kontrolü tamamla ve işi kapat');
      await open();
      await add.waitFor();
      await dialog.locator('.approval-plan').waitFor();
      for (const [width, height] of [[390,844],[320,800],[320,568],[768,1024],[1024,768],[1440,900],[1440,960]]) {
        await page.setViewportSize({ width, height });
        await check(width === 320 && height === 568 || height === 960 ? width + 'x' + height : String(width));
      }
      await dialog.getByRole('button', { name: 'Vazgeç' }).scrollIntoViewIfNeeded();
      await dialog.getByText(/İşi onaylamak için önce/).waitFor();
      await photo('incomplete-footer');
      await page.setViewportSize({ width: 390, height: 844 });
      const scale = await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
      await check('text-200');
      await scale.evaluate(el => el.remove());
      const plan = dialog.locator('.approval-plan');
      await plan.locator('summary').press('Enter');
      await page.setViewportSize({ width: 320, height: 568 });
      await plan.locator('textarea').fill('Uzun takip talimatı. '.repeat(30));
      await check('long-plan');
      await page.setViewportSize({ width: 390, height: 844 });
      await plan.locator('textarea').fill('Tanıtım için kliniği arayın.');
      await plan.locator('summary').click();
      await add.press('Enter');
      await page.waitForFunction(() => document.activeElement?.id === 'callback-name');
      await dialog.locator('#callback-name').fill('Selin Akın');
      await page.setViewportSize({ width: 390, height: 430 });
      await dialog.locator('#callback-phone').fill('02120000006');
      await page.waitForFunction(() => {
        const el = document.activeElement;
        if (el?.id !== 'callback-phone') return false;
        const box = el.getBoundingClientRect();
        const dialogBox = el.closest('[role=dialog]').getBoundingClientRect();
        return box.top >= dialogBox.top && box.bottom <= dialogBox.bottom;
      });
      await check('short');
      await page.setViewportSize({ width: 390, height: 844 });
      await check('add');
      await dialog.locator('#callback-save').click();
      await dialog.locator('[data-callback-message]').waitFor();
      await check('receipt');
      assert(await dialog.locator('#callback-kind').evaluate(el => el === document.activeElement));
      const tree = await dialog.ariaSnapshot();
      assert(tree.includes('İş onayı') && tree.includes('Telefon numarasını nereden doğruladınız?'));
      await contact.waitFor();
      assert(await contact.inputValue());
      assert.equal(await dialog.locator('#callback-kind').inputValue(), '');
      assert.equal(await dialog.locator('#callback-in-person').isChecked(), false);
      assert.equal(await dialog.locator('#callback-findings').inputValue(), '');
      assert.equal(await plan.locator('textarea').inputValue(), 'Tanıtım için kliniği arayın.');
      const shortcut = dialog.getByRole('button', { name: 'Numaranın kaynağını seç' });
      await shortcut.scrollIntoViewIfNeeded();
      await photo('shortcut');
      await shortcut.click();
      await page.waitForFunction(() => document.activeElement?.id === 'callback-kind');
      assert.equal(await dialog.locator('#callback-kind').getAttribute('aria-invalid'), 'true');
      await dialog.locator('#callback-findings').focus();
      assert(await dialog.locator('#callback-error').isVisible());
      await dialog.locator('#callback-kind').selectOption('SWITCHBOARD');
      await dialog.locator('#callback-description').fill('Klinik santralinden dahili numarayı doğruladım.');
      await dialog.locator('#callback-in-person').check();
      assert(await dialog.locator('[data-field-verification]').evaluate(el => el !== document.activeElement));
      await check('source');
    } else {
      await open();
      await contact.selectOption({ index: 1 });
      assert.equal(await dialog.locator('#callback-kind, #callback-in-person').count(), 0);
      await photo('selected');
    }
    await dialog.locator('#field-verification-time').click();
    await page.locator('.wheel-sheet-actions .primary-button').click();
    await dialog.locator('#callback-findings').fill('Müşteri zamanı ve iş kapsamını telefonla doğruladı.');
    await approve.waitFor();
    await approve.scrollIntoViewIfNeeded();
    await check('ready');
    if (visit) {
      // Send an old-tab payload to the real API. A rejection must preserve the plan and note.
      await dialog.getByRole('button', { name: 'Onay notu ekle' }).click();
      await dialog.getByLabel('Onay notu').fill('Planı kontrol ettim.');
      // A is fully confirmed. No attempted write of B may silently re-arm A.
      const original = await contact.inputValue();
      for (const reason of ['duplicate', 'lost', 'denied']) {
        const before = crmWrites.length;
        await prepareContact(reason === 'duplicate' ? '02120000006' : '02120000008');
        if (reason === 'lost') await page.route(crmPath, route => route.abort(), { times: 1 });
        if (reason === 'denied') {
          await page.route(crmPath, route => route.fulfill({ status: 403, json: {} }), { times: 1 });
          await page.route('**/field-verification?*', route =>
            route.fulfill({ status: 503, json: {} }), { times: 1 });
        }
        const canonical = reason === 'denied' && page.waitForResponse(res =>
          new URL(res.url()).pathname === '/api/job-cards/' + id);
        await dialog.locator('#callback-save').click();
        if (canonical) {
          assert.equal((await canonical).status(), 200);
          const retry = dialog.getByRole('button', { name: 'Yeniden yükle' });
          await retry.waitFor();
          assert(await retry.evaluate(el => document.activeElement === el));
          await page.keyboard.press('Enter');
        }
        await contact.waitFor();
        const message = await dialog.locator('[data-callback-message]').innerText();
        assert.match(message, reason === 'duplicate' ? /kayıtlı/ : reason === 'lost' ? /doğrulanamadı/ : /eklenemedi/);
        assert.equal(crmWrites.length, before + 1);
        assert.equal(await contact.inputValue(), '');
        assert.equal(await dialog.locator('#callback-findings').inputValue(), '');
        assert.equal(await dialog.getByLabel('Onay notu').inputValue(), 'Planı kontrol ettim.');
        assert.equal(await dialog.locator('.approval-plan textarea').inputValue(), 'Tanıtım için kliniği arayın.');
        await dialog.locator('form').evaluate(form => form.requestSubmit());
        assert.equal(await approve.count(), 0);
        assert.equal(posts.length, 0);
        await contact.scrollIntoViewIfNeeded();
        await photo('reselect-' + reason);
        await contact.selectOption(original);
        assert.equal(await dialog.locator('#callback-kind').inputValue(), 'SWITCHBOARD');
        assert.equal(await dialog.locator('#callback-findings').inputValue(), 'Müşteri zamanı ve iş kapsamını telefonla doğruladı.');
        assert(await approve.isEnabled());
      }
      let rejection;
      await page.route('**/approve*', async route => {
        const postData = route.request().postDataJSON();
        delete postData.fieldVerification.source;
        const response = await route.fetch({ postData });
        rejection = response.status();
        await route.fulfill({ response });
      }, { times: 1 });
      await approve.click();
      await dialog.getByText(/Onay kaydedilmedi/).waitFor();
      assert.equal(rejection, 409);
      assert.equal(await contact.inputValue(), '');
      assert.equal(await dialog.getByLabel('Onay notu').inputValue(), 'Planı kontrol ettim.');
      assert.equal(await dialog.locator('.approval-plan textarea').inputValue(), 'Tanıtım için kliniği arayın.');
      await contact.selectOption({ index: 1 });
      assert.equal(await dialog.locator('#callback-kind').inputValue(), 'SWITCHBOARD');
      assert(await dialog.locator('#callback-in-person').isChecked());
      assert.equal(await dialog.locator('#callback-findings').inputValue(), 'Müşteri zamanı ve iş kapsamını telefonla doğruladı.');
      await approve.click();
    } else {
      // Response lost after commit. Only an explicit retry may replay this exact body.
      await page.route('**/approve*', async route => {
        const committed = await route.fetch();
        assert(committed.ok());
        await route.abort();
      }, { times: 1 });
      await approve.click();
      const retry = dialog.getByRole('button', { name: 'Özgün isteği tekrar dene' });
      await retry.waitFor();
      assert(await contact.isDisabled());
      assert.equal(posts.length, 1);
      const saved = await page.request.get(url + '/api/job-cards/' + id + '?includeSaleCapability=true');
      assert(saved.ok());
      assert.equal((await saved.json()).status, 'COMPLETED');
      assert.equal(posts.length, 1);
      await retry.click();
    }
    const audit = page.locator('[data-field-verification-audit="true"]');
    await audit.waitFor();
    assert.equal(posts.length, 2);
    if (!visit) assert(posts[0] === posts[1], 'Original request was not preserved');
    assert.equal((await audit.innerText()).includes('Kurum santrali'), visit);
    await audit.scrollIntoViewIfNeeded();
    await photo('audit');
    assert.deepEqual(errors, []);
    console.log('screen:', engine, k, 'passed');
  } catch (error) {
    await photo('failure');
    console.error('screen:', engine, k, 'failed');
    throw error;
  } finally { await context.close(); }
}
try {
  for (const [name, type] of Object.entries({ chromium, webkit })) {
    const browser = await type.launch();
    try {
      for (const sample of cases.filter(row => row.engine === name)) {
        if (sample.k === 'paired') {
          for (const k of ['card-recheck', 'items-recheck', 'editor-error', 'session', 'lost-card', 'denied-card']) await run(browser, { ...sample, k });
        }
        await run(browser, sample);
      }
    } finally { await browser.close(); }
  }
  await writeFile(dir + '/checks.json', JSON.stringify(checks, null, 2));
} finally { await server.close(); }
