import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { BASE, USERS, password, createRecoveryTask } from '../ui-010-auto-refresh/setup.mjs';

assert.equal(new URL(BASE).origin, 'http://127.0.0.1:5173', 'Use the isolated Slice 1 local stack');
assert.ok(process.env.OUT, 'Set OUT to an evidence output directory');
const out = resolve(process.env.OUT);
const { chromium } = createRequire(resolve(process.cwd(), 'package.json'))('playwright');
const mobile = { width: 390, height: 844 };
const visual = process.argv.includes('--visual');
const viewports = visual
  ? [{ width: 320, height: 800 }, mobile, { width: 768, height: 1024 }, { width: 1440, height: 900 }, { ...mobile, textScale: 2 }]
  : [mobile];

const deferred = '[data-job-detail-realtime-stale="deferred"]';
const failed = '[data-job-detail-realtime-stale="failed"]';
const refreshed = '[data-job-detail-realtime-refreshed="true"]';
const adopted = '[data-recovery-adopted="true"]';
const form = '[data-manager-recovery-form="true"]';
const stale = '[data-recovery-submit-error="true"]';
const conflicts = '[data-recovery-adopt-conflicts="true"]';
const removed = '[data-recovery-adopted-decision-removed="true"]';
const reload = 'En güncel bilgileri yükle';
const note = 'Planlanan saat uygundur. Ziyaret yapılacak.';

mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const evidence = { browser: browser.version(), locale: 'tr-TR', timezone: 'Europe/Istanbul', runs: [] };

async function login(user, viewport) {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    locale: evidence.locale,
    timezoneId: evidence.timezone,
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.goto(BASE);
  await page.locator('input[name="email"]').fill(user);
  await page.locator('input[name="password"]').fill(password());
  const response = page.waitForResponse((r) => r.url().endsWith('/api/auth/login') && r.request().method() === 'POST');
  await page.locator('input[name="password"]').press('Enter');
  assert.ok((await response).ok());
  return { context, page, errors };
}

async function openJob(page, id) {
  const stream = page.waitForResponse((r) => r.url().endsWith('/api/realtime/events') && r.ok());
  await page.goto(`${BASE}/jobs/${id}`);
  await page.locator('[data-job-detail="true"]').waitFor();
  await stream;
}

async function update(page, id, values) {
  const result = await page.evaluate(async ({ id: jobId, values: fields }) => {
    const path = `/api/job-cards/${jobId}`;
    const initial = await fetch(path);
    if (!initial.ok) return { status: initial.status };
    const current = await initial.json();
    const result = await fetch(path, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ expectedVersion: current.version, ...fields }),
    });
    return { status: result.status, before: current.version, after: (await result.json()).version };
  }, { id, values });
  assert.equal(result.status, 200);
  assert.equal(result.after, result.before + 1);
  return result;
}

async function resolveRequest(page, id) {
  const status = await page.evaluate(async (jobId) => {
    const path = `/api/job-cards/${jobId}`;
    const current = await (await fetch(path)).json();
    const response = await fetch(`${path}/change-requests/${current.changeRequest.id}/resolve`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        clientActionId: crypto.randomUUID(),
        resolution: 'ACKNOWLEDGED_ONLY',
        note: 'Talep bağımsız yönetici oturumunda kayda alındı.',
      }),
    });
    return response.status;
  }, id);
  assert.equal(status, 200);
}

async function screenshot(page, target, directory, name) {
  await target.waitFor();
  await target.scrollIntoViewIfNeeded();
  await page.evaluate(async () => { await document.fonts.ready; });
  const measures = await target.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const root = document.documentElement;
    return {
      left: Math.round(rect.left),
      right: Math.round(rect.right),
      documentOverflowX: Math.max(0, root.scrollWidth - root.clientWidth),
      textSize: getComputedStyle(root).fontSize,
    };
  });
  assert.equal(measures.documentOverflowX, 0, name);
  await page.screenshot({ path: resolve(directory, `${name}.png`), animations: 'disabled' });
  return measures;
}

async function state(page, directory, report, name, selector) {
  report.geometry[name] = await screenshot(page, page.locator(selector), directory, name);
}

async function reachableAction(page, button, directory, name) {
  await button.focus();
  await button.evaluate((element) => element.scrollIntoView({ block: 'center' }));
  const geometry = await button.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return {
      completelyInViewport: box.top >= 0 && box.bottom <= window.innerHeight
        && box.left >= 0 && box.right <= window.innerWidth,
      pointerHitsAction: element.contains(hit),
      focused: document.activeElement === element,
      height: Math.round(box.height),
    };
  });
  assert.ok(geometry.completelyInViewport && geometry.pointerHitsAction && geometry.focused, name);
  if (visual) await page.screenshot({ path: resolve(directory, `${name}.png`), animations: 'disabled' });
  return geometry;
}

async function openRecovery(page) {
  await page.locator('[data-manager-recovery-trigger="true"]').click();
  await page.locator(form).waitFor();
  await page.waitForFunction(() => [...document.querySelectorAll('[data-manager-recovery-form] input[type=radio]')]
    .some((radio) => !radio.matches(':disabled')));
}

function decision(page, id) {
  return page.locator(`${form} [data-recovery-decision="${id}"]`);
}

async function focusInside(page) {
  return page.locator(form).evaluate((element) =>
    element.closest('[role="dialog"]')?.contains(document.activeElement) === true);
}

async function drawerScenario(A, B, id, directory, report) {
  const page = A.page;
  const sends = [];
  page.on('request', (request) => {
    if (request.url().includes(`/api/job-cards/${id}/change-requests/`) && request.method() === 'POST') {
      sends.push(request.postDataJSON());
    }
  });
  await openRecovery(page);
  await decision(page, 'REJECT_CHANGE_REQUEST').click();
  await page.locator(`${form} textarea[name="rejectNote"]`).fill(note);
  report.change = await update(B.page, id, { description: 'İkinci oturum açıklamayı güncelledi.' });
  await state(page, directory, report, 'g-d-stale-locked', `${form} ${stale}`);
  assert.match(await page.locator(`${form} ${stale}`).innerText(), /Seçimleriniz korunuyor/);
  assert.ok(await page.locator(`${form} textarea[name="rejectNote"]`).isDisabled());
  assert.equal(await page.locator(`${form} textarea[name="rejectNote"]`).inputValue(), note);
  const reloadButton = page.locator(form).getByRole('button', { name: reload });
  assert.equal(await page.locator(`${form} [data-recovery-preview]`).count(), 0);
  report.reloadAction = await reachableAction(page, reloadButton, directory, 'g-d-stale-action');
  await reloadButton.press('Enter');
  await page.locator(adopted).waitFor();
  await page.waitForFunction(() => document.activeElement?.matches('[data-recovery-submit="true"]'));
  assert.equal(await page.locator(`${form} input:checked`).inputValue(), 'REJECT_CHANGE_REQUEST');
  assert.equal(await page.locator(`${form} textarea[name="rejectNote"]`).inputValue(), note);
  assert.equal(sends.length, 0);
  await state(page, directory, report, 'g-d-adopted', adopted);

  if (!visual) {
    const submit = page.locator('[data-recovery-submit="true"]');
    const response = page.waitForResponse((r) => r.url().endsWith('/resolve') && r.request().method() === 'POST');
    await submit.click();
    assert.ok((await response).ok());
    await page.locator(form).waitFor({ state: 'hidden' });
    assert.equal(sends.length, 1);
    assert.equal(sends[0].note, note);
    assert.equal(sends[0].resolution, 'REJECTED');
    report.explicitWrites = sends.length;
    return;
  }

  await page.keyboard.press('Tab');
  assert.equal(await focusInside(page), true);
  await page.keyboard.press('Shift+Tab');
  assert.equal(await focusInside(page), true);
  report.keyboard = { enterReload: true, tabStaysInside: true, shiftTabStaysInside: true };

  await decision(page, 'CORRECT').click();
  await page.locator(`${form} input[name="title"]`).fill('Yöneticinin korunan başlık taslağı');
  await update(B.page, id, { title: 'İkinci oturumun güncel başlığı' });
  await page.locator(`${form} ${stale}`).waitFor();
  await reloadButton.click();
  await page.locator(conflicts).waitFor();
  assert.equal(await page.locator(`${form} input[name="title"]`).inputValue(), 'Yöneticinin korunan başlık taslağı');
  assert.deepEqual(await page.locator(`${conflicts} li`).allTextContents(), ['Başlık']);
  await state(page, directory, report, 'g-d-adopted-conflict', conflicts);

  await decision(page, 'REJECT_CHANGE_REQUEST').click();
  await resolveRequest(B.page, id);
  await page.locator(`${form} ${stale}`).waitFor();
  await reloadButton.click();
  await page.locator(removed).waitFor();
  assert.equal(await page.locator(`${form} input[type="radio"]:checked`).count(), 0);
  assert.equal(sends.length, 0);
  assert.ok(await page.locator('[data-recovery-submit="true"]').isDisabled());
  await state(page, directory, report, 'g-d-adopted-decision-removed', removed);
  await decision(page, 'RESCHEDULE').click();
  const replacementSubmit = page.locator('[data-recovery-submit="true"]');
  assert.ok(await replacementSubmit.isEnabled());
  report.replacementAction = await reachableAction(page, replacementSubmit, directory, 'g-d-replacement-action');
  assert.equal(sends.length, 0);
}

async function editorScenario(A, B, id, directory, report) {
  const page = A.page;
  await page.getByRole('button', { name: 'Görevi düzenle' }).click();
  const cancel = page.locator('[data-cancel-general-task-edit]');
  await cancel.waitFor();
  const description = 'İkinci oturumdan gelen yeni görev açıklaması.';
  report.change = await update(B.page, id, { description });
  await state(page, directory, report, 'g-a-deferred', deferred);
  await cancel.click();
  await page.locator(refreshed).waitFor();
  await page.getByText(description, { exact: true }).waitFor();
  assert.equal(await page.locator(deferred).count(), 0);
  assert.equal(await page.locator(refreshed).getAttribute('role'), 'status');
  await state(page, directory, report, 'g-a-refreshed', refreshed);
}

async function failureScenario(A, B, id, directory, report) {
  const page = A.page;
  let reads = 0;
  const match = (url) => url.pathname === `/api/job-cards/${id}`;
  const unavailable = async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    reads += 1;
    return route.fulfill({ status: 503, json: { error: 'Sentetik okuma hatası', code: 'SERVICE_UNAVAILABLE' } });
  };
  await page.route(match, unavailable);
  report.change = await update(B.page, id, { description: 'Yeniden deneme sonrası güncel açıklama.' });
  await page.locator(failed).waitFor();
  assert.equal(await page.locator(failed).innerText(), 'Güncel bilgiler yüklenemedi.\n\nTekrar dene');
  const retry = page.locator(failed).getByRole('button', { name: 'Tekrar dene' });
  await state(page, directory, report, 'g-b-failed', failed);
  report.failedReads = reads;
  assert.equal(reads, 1);
  report.retryAction = await reachableAction(page, retry, directory, 'g-b-retry-action');
  await page.unroute(match, unavailable);
  await retry.press('Enter');
  await page.locator(refreshed).waitFor();
  assert.equal(await page.locator(failed).count(), 0);
}

try {
  for (const viewport of viewports) {
    const directory = resolve(out, `${viewport.width}x${viewport.height}${viewport.textScale ? '-200text' : ''}`);
    mkdirSync(directory, { recursive: true });
    const run = { viewport, scenarios: {} };
    for (const [label, execute] of Object.entries({ gd: drawerScenario, ga: editorScenario, gb: failureScenario })) {
      const { jobId, resolvable } = await createRecoveryTask(label);
      assert.ok(resolvable);
      const A = await login(USERS.manager, viewport);
      const B = await login(USERS.admin, viewport);
      try {
        await openJob(A.page, jobId);
        await openJob(B.page, jobId);
        if (viewport.textScale) await A.page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
        const report = { geometry: {} };
        await execute(A, B, jobId, directory, report);
        assert.deepEqual([...A.errors, ...B.errors], []);
        run.scenarios[label] = report;
        console.log(`${viewport.width}x${viewport.height}${viewport.textScale ? ' 200% text' : ''} ${label} PASS`);
      } finally {
        await A.context.close();
        await B.context.close();
      }
    }
    evidence.runs.push(run);
  }
  writeFileSync(resolve(out, 'observations.json'), JSON.stringify(evidence, null, 2) + '\n');
} finally {
  await browser.close();
}
