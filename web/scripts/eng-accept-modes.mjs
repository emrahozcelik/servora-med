import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { isChrome } from './eng-accept-browser.mjs';

export const modes = [['small', 320, 800], ['phone', 390, 844], ['tablet', 768, 1024], ['text', 1280, 900],
  ['reflow', 320, 225], ['reduced', 390, 844], ['desktop', 1440, 900]];

async function choose(page, value) {
  const trigger = page.locator('#earlier-follow-up');
  if (await trigger.evaluate(el => el.tagName === 'INPUT')) {
    await trigger.fill(value);
    return;
  }
  await trigger.tap();
  const dialog = page.locator('[data-servora-wheel-sheet] [role=dialog]');
  await dialog.waitFor();
  const [date, time] = value.split('T');
  const [hour, minute] = time.split(':');
  const today = await page.evaluate(() => new Date().toLocaleDateString('sv-SE'));
  for (const [name, label] of [['Gün', 'Bugün'], ['Saat', hour], ['Dakika', minute]]) {
    const column = dialog.getByRole('spinbutton', { name, exact: true });
    const labels = await column.locator('.wheel-column-item').allTextContents();
    const index = labels.indexOf(label);
    assert(index >= 0, name + ' ' + label);
    const target = index + (name === 'Gün' ? (Date.parse(date) - Date.parse(today)) / 86400000 : 0);
    const diff = target - Number(await column.getAttribute('aria-valuenow'));
    for (let i = 0; i < Math.abs(diff); i++) await column.press(diff > 0 ? 'ArrowUp' : 'ArrowDown');
    assert.equal(Number(await column.getAttribute('aria-valuenow')), target);
  }
  await dialog.getByRole('button', { name: 'Tamam' }).tap();
  await dialog.waitFor({ state: 'hidden' });
}

// Use a disposable Chrome profile. The native setting must change layout
// and DPR together without pinch zoom or a DevTools scale override.
export async function nativeZoom(p, role, shot) {
  const metrics = () => p.evaluate(() => [innerWidth, innerHeight, devicePixelRatio, visualViewport.scale]);
  assert.deepEqual(await metrics(), [1280, 900, 1, 1]);
  const settings = await p.context().newPage();
  try {
    await settings.goto('chrome://settings/appearance');
    const zoom = settings.locator('select#zoomLevel');
    assert.equal(await zoom.inputValue(), '1');
    await zoom.selectOption({ label: '400%' });
    await p.waitForFunction(() => devicePixelRatio === 4);
    await settings.reload();
    await settings.locator('select#zoomLevel option:checked[value="4"]').waitFor({ state: 'attached' });
    await zoom.scrollIntoViewIfNeeded();
    await shot(settings, role + '-native400-setting');
  } finally { await settings.close(); }
  await p.bringToFront();
  assert.deepEqual(await metrics(), [320, 225, 4, 1]);
  console.log('Chrome 400%', role, '1280x900 DPR1 ->', await metrics());
}

const origins = [
  ['ROUTINE_ROOT', 'İlk ziyaret planlandı', 6],
  ['ACTIVE_MEMBER', 'Rutin ziyaret sürüyor', 5],
  ['NON_ROUTINE', 'Tek seferlik takip', 4],
  ['UNKNOWN_LEGACY', 'Eski kaydın rutin bağlantısı doğrulanamadı', 3],
];

export async function checkMoveModes(context) {
  for (const [source, label, date] of origins) {
    await checkOrigin(context, source, label, date);
  }
}

async function checkOrigin({ db, sessions, org, staff, day, local, fixture, other,
  path, move, fingerprint, snapshot, shot, target, manualSource }, source, label, date) {
  const client = randomUUID();
  await db.query(`INSERT INTO customers(id,organization_id,name,customer_type,status,assigned_staff_user_id)
    VALUES ($1,$2,'Ekran doğrulama kliniği','clinic','active',$3)`, [client, org, staff]);
  const title = 'Klinik ziyareti';
  const managerApi = sessions.MANAGER.request;
  let id;
  if (source === 'ACTIVE_MEMBER') {
    const root = await fixture(title, 37, staff, client, true);
    const cancelled = await managerApi.post('/api/job-cards/' + root + '/cancel', { data: {
      clientActionId: randomUUID(), expectedVersion: 1, cancelReason: 'Klinik tarih değişikliği istedi',
      followUpContinuity: { decision: 'RESCHEDULE', scheduledAt: day(7) },
    } });
    assert.equal(cancelled.status(), 200, await cancelled.text());
    id = (await cancelled.json()).followUpJobCardId;
    assert(id && id !== root);
    const before = await fingerprint();
    for (const { request } of Object.values(sessions)) {
      const history = await (await request.get(path(client) + 'visit-history')).json();
      assert.equal(history.items.find(item => item.id === root).source, 'HISTORICAL_MEMBER');
      const stale = await request.post(move(root), { data: { clientActionId: randomUUID(),
        customerId: client, expectedVersion: 2, expectedVisitCycle: null,
        type: 'SALES_MEETING', engagementKind: 'FOLLOW_UP', scheduledAt: day(date) } });
      assert.equal(stale.status(), 409);
    }
    assert.deepEqual(await fingerprint(), before);
    console.log('FP-16 HISTORICAL_MEMBER old root rejected for both roles without effects');
  } else if (source === 'NON_ROUTINE') {
    // A real V1 manual follow-up from a synthetic completed task. Its
    // JOB_FOLLOW_UP_CREATE receipt is required by the V13 origin verifier.
    await db.query(`INSERT INTO job_cards(id,organization_id,type,title,status,assigned_to,created_by,
      customer_id,started_at,staff_completed_at,staff_completed_by,manager_approved_at,manager_approved_by)
      VALUES ($1,$2,'GENERAL_TASK','Klinik hazırlığı','COMPLETED',$3,$3,$4,now(),now(),$3,now(),$5)`,
    [manualSource, org, staff, client, (await (await managerApi.get('/api/auth/me')).json()).user.id]);
    const response = await managerApi.post(target + '/api/job-cards/' + manualSource + '/follow-ups', { data: {
      clientActionId: randomUUID(), type: 'SALES_MEETING', engagementKind: 'FOLLOW_UP', assignedTo: staff,
      title, followUpInstructions: 'Ürün kullanımını gözden geçirin.', scheduledAt: day(7),
    } });
    assert.equal(response.status(), 201, await response.text());
    id = (await response.json()).id;
  } else {
    id = await fixture(title, 7, staff, client, source === 'ROUTINE_ROOT');
  }
  const initial = await (await managerApi.get(path(client) + 'follow-up-plans')).json();
  assert.equal(initial.total, 1);
  const [plan] = initial.items;
  assert.equal(plan.id, id);
  assert.equal(plan.source, source);
  const cycle = plan.visitCycle;
  assert.equal(Boolean(cycle), source === 'ACTIVE_MEMBER');
  if (cycle) assert.equal(cycle.version, 1);
  const prefix = source === 'ROUTINE_ROOT' ? '' : source + '-';
  const keys = new Set();
  const occupied = await fixture('Çakışan iş', date, staff, other);
  const selected = rows => rows.find(row => row.id === id);
  const others = rows => rows.filter(row => row.id !== id);
  let step = 0;
  const scenarios = isChrome ? [...modes, ['native400', 1280, 900]] : modes;
  for (const [role, { page, request }] of Object.entries(sessions)) {
    const manager = role === 'MANAGER';
    for (const [mode, width, height] of scenarios) {
      console.log('FP-16', source, role, mode);
      const card = selected(await snapshot());
      if (card.status === 'NEW') {
        const accepted = await sessions.STAFF.request.post('/api/job-cards/' + id + '/accept',
          { data: { clientActionId: randomUUID(), expectedVersion: card.version } });
        assert(accepted.ok(), await accepted.text());
      }
      const before = await snapshot();
      const prior = selected(before);
      assert.equal(prior.status, 'ACCEPTED');
      const native = mode === 'native400';
      const isolated = native ? await chromium.launchPersistentContext('', {
        executablePath: process.env.JCID_BROWSER_EXECUTABLE, headless: true,
        baseURL: new URL(page.url()).origin, viewport: { width, height },
        locale: 'tr-TR', timezoneId: 'Europe/Istanbul', hasTouch: true, serviceWorkers: 'block',
      }) : null;
      const p = await (isolated ?? page.context()).newPage();
      p.setDefaultTimeout(9000);
      try {
        if (isolated) {
          await isolated.addCookies(await page.context().cookies(page.url()));
          assert.equal((await (await isolated.request.get('/api/auth/me')).json()).user.role, role);
        }
        await p.setViewportSize({ width, height });
        if (isChrome && mode === 'reflow') {
          const cdp = await p.context().newCDPSession(p);
          await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 4, mobile: false });
        }
        await p.emulateMedia({ reducedMotion: mode === 'reduced' ? 'reduce' : 'no-preference' });
        await p.goto('/customers/' + client);
        if (native) await nativeZoom(p, prefix + role, shot);
        const action = p.getByRole('button', { name: /^Bu takibi öne al · Klinik ziyareti/ });
        const ready = async () => {
          if (mode === 'text') await p.addStyleTag({ content: 'html{font-size:200%!important}' });
          await action.waitFor();
          if (native) assert.deepEqual(await p.evaluate(() => [innerWidth, innerHeight, devicePixelRatio, visualViewport.scale]), [320, 225, 4, 1]);
          await p.evaluate(() => document.fonts.ready);
          assert.equal(await action.count(), 1);
          const panel = p.locator('.meeting-follow-ups');
          assert.equal(await panel.locator('li').count(), 1);
          assert.equal(await panel.locator('li a').getAttribute('href'), '/jobs/' + id);
          assert((await panel.innerText()).includes(label));
          assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
        };
        await ready();
        let commands = 0;
        p.on('request', r => { if (r.method() === 'POST' && r.url().endsWith(move(id))) commands++; });
        const activate = button => width <= 768 ? button.tap() : button.press('Enter');
        await activate(action);
        await p.locator('#move-heading:focus').waitFor();
        const form = p.locator('form[aria-labelledby="move-heading"]');
        const input = form.locator('input[type="datetime-local"]');
        const submit = form.locator('button[type=submit]');
        assert.equal(await form.locator('#acceptance-effect').count(), Number(manager));
        const send = async (value, scheduledAt, status) => {
          await choose(p, value);
          assert.equal(await input.inputValue(), value);
          const box = await submit.boundingBox();
          assert(box.width >= 44 && box.height >= 44);
          const [res] = await Promise.all([p.waitForResponse(r => r.url().endsWith(move(id))), activate(submit)]);
          const req = res.request();
          assert.equal(req.method(), 'POST');
          const data = req.postDataJSON();
          assert.match(data.clientActionId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
          assert(!keys.has(data.clientActionId));
          keys.add(data.clientActionId);
          assert.deepEqual(data, { customerId: client, clientActionId: data.clientActionId,
            type: 'SALES_MEETING', engagementKind: 'FOLLOW_UP', scheduledAt,
            expectedVersion: prior.version, expectedVisitCycle: cycle });
          assert.equal(res.status(), status, await res.text());
          return res.json();
        };
        const capture = async (focus, name) => {
          await focus.waitFor();
          await focus.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
          assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
          if (native) {
            await p.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
            assert(await focus.evaluate(el => {
              const box = el.getBoundingClientRect();
              return el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
            }), 'Zoomed content obscured: ' + name);
          }
          await shot(p, prefix + role + '-' + mode + '-' + name, native);
        };
        const baseline = await fingerprint();
        const failure = await send(local(date), day(date), 409);
        assert.equal(failure.code, 'CALENDAR_CONFLICT');
        if (manager) {
          const { conflicts } = failure.details;
          assert.equal(conflicts.length, 1);
          const [conflict] = conflicts;
          assert.equal(conflict.id, occupied);
          assert.equal(conflict.title, 'Çakışan iş');
          assert.equal(conflict.assignedUser.id, staff);
          assert.equal(conflict.startsAt, day(date));
          assert.equal(conflict.endsAt, new Date(Date.parse(day(date)) + 3600000).toISOString());
        } else {
          assert.deepEqual(failure.details, { conflicts: [] });
          assert(!JSON.stringify(failure).includes(occupied));
          assert(!JSON.stringify(failure).includes('Çakışan iş'));
        }
        await capture(p.locator('#move-error:focus'), 'conflict');
        assert.equal(await p.locator('#move-error').innerText(), 'Seçilen personelin bu zaman aralığında başka bir planı bulunuyor.');
        assert.equal(await input.inputValue(), local(date));
        assert.deepEqual(await fingerprint(), baseline);
        const minutes = 20 * 60 - step++ * 15;
        const iso = new Date(Date.parse(day(date)) + (minutes - 720) * 60000).toISOString();
        const receipt = await send(local(date).slice(0, 11) + new Date(minutes * 60000).toISOString().slice(11, 16), iso, 200);
        assert.equal(receipt.jobCardId, id);
        assert.equal(receipt.previousScheduledAt, prior.scheduled_at.toISOString());
        assert.equal(receipt.scheduledAt, iso);
        await capture(p.locator('h2:focus').filter({ hasText: 'Takip öne alındı' }), 'receipt');
        assert.equal(await p.getByText(/önceki kabulü kaldırıldı/).count(), Number(manager));
        const after = await snapshot();
        assert.deepEqual(others(after), others(before));
        const updated = selected(after);
        assert.equal(updated.version, prior.version + 1);
        assert.equal(Number(updated.revisions), Number(prior.revisions) + 1);
        assert.equal(updated.scheduled_at.toISOString(), iso);
        assert.equal(updated.status, manager ? 'NEW' : 'ACCEPTED');
        assert.deepEqual(updated.accepted_at, manager ? null : prior.accepted_at);
        await p.reload();
        await ready();
        assert.equal(await form.count(), 0);
        const displayed = new Date(iso).toLocaleString('tr-TR', {
          dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Istanbul',
        });
        const time = p.locator('.meeting-follow-ups li').filter({ has: action }).locator('p').first();
        assert(await time.isVisible());
        assert((await time.innerText()).startsWith(displayed + ' · '));
        assert((await action.getAttribute('aria-label')).includes(' · ' + displayed + ' · '));
        if (native) await capture(time, 'reload');
        const { items, total } = await (await request.get(path(client) + 'follow-up-plans')).json();
        assert.equal(total, 1);
        assert.equal(items[0].id, id);
        assert.equal(items[0].version, updated.version);
        assert.equal(items[0].scheduledAt, iso);
        assert.equal(items[0].source, source);
        assert.deepEqual(items[0].visitCycle, cycle);
        assert.equal(commands, 2);
        console.log('FP-16 verified', role, mode, source, updated.version, updated.status, iso);
      } finally { if (isolated) await isolated.close(); else await p.close(); }
    }
  }
}
