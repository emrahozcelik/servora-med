// The historical card is disclosed as read-only; the current member alone is actionable.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { isChrome } from './eng-accept-browser.mjs';
import { modes, nativeZoom } from './eng-accept-modes.mjs';

export async function checkHistoryModes({sessions, rows, org, staff, fixture, day, path, baseURL, fingerprint, shot}) {
  const browserModes = isChrome ? [...modes, ['native400', 1280, 900]] : modes;
  const client = randomUUID();
  await rows(`INSERT INTO customers(id,organization_id,name,customer_type,status,assigned_staff_user_id)
    VALUES ($1,$2,'Geçmiş takip kliniği','clinic','active',$3)`, [client, org, staff]);
  const prior = await fixture('Kontrol ziyareti', 40, staff, client, true);
  const res = await sessions.MANAGER.request.post('/api/job-cards/' + prior + '/cancel', { data: {
    clientActionId: randomUUID(), expectedVersion: 1, cancelReason: 'Klinik tarih değişikliği istedi',
    followUpContinuity: { decision: 'RESCHEDULE', scheduledAt: day(7) },
  } });
  assert.equal(res.status(), 200);
  const active = (await res.json()).followUpJobCardId;
  assert(active && active !== prior);
  const baseline = await fingerprint();
  for (const [role, session] of Object.entries(sessions)) {
    const data = await (await session.request.get(path(client)+'visit-history')).json();
    assert.equal(data.total,2);
    assert.equal(data.items.find(i=>i.id===prior).source,'HISTORICAL_MEMBER');
    assert.equal(data.items.find(i=>i.id===active).source,'ACTIVE_MEMBER');
    for (const [mode,width,height] of browserModes) {
      const native = mode==='native400';
      const isolated=native ? await chromium.launchPersistentContext('',{
        executablePath: process.env.JCID_BROWSER_EXECUTABLE, headless:true, baseURL, viewport:{width,height},
        locale:'tr-TR',timezoneId:'Europe/Istanbul',hasTouch:true,serviceWorkers:'block'
      }) : null;
      const p=await (isolated ?? session.page.context()).newPage();
      try {
        if (isolated) await isolated.addCookies(await session.page.context().cookies(baseURL));
        p.setDefaultTimeout(12000);
        await p.setViewportSize({width,height});
        if(isChrome && mode==='reflow') await (await p.context().newCDPSession(p)).send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:4,mobile:false});
        await p.emulateMedia({reducedMotion:mode==='reduced'?'reduce':'no-preference'});
        const requests=[];
        p.on('request',req=>{if(req.method()!=='GET' && req.url().includes('/api/job-cards/')) requests.push(req.method())});
        await p.goto('/customers/'+client);
        if (native) await nativeZoom(p,role,shot);
        if(mode==='text')await p.addStyleTag({content:'html{font-size:200%!important}'});
        const panel=p.locator('.meeting-follow-ups');
        await panel.locator('a[href="/jobs/'+active+'"]').waitFor();
        assert.equal(await panel.locator('li').count(),1);
        assert.equal(await panel.locator('a[href="/jobs/'+prior+'"]').count(),0);
        assert.equal(await p.getByRole('button',{name:/^Bu takibi öne al/}).count(),1);
        const history=p.locator('.visit-history');
        const expand=history.locator('summary');
        await expand.waitFor();
        if(width<=768) await expand.tap();
        else await expand.press('Enter');
        const old=history.locator('a[href="/jobs/'+prior+'"]');
        await old.waitFor();
        await history.locator('a[href="/jobs/'+active+'"]').waitFor();
        assert((await old.locator('..').innerText()).includes('Geçmiş ziyaret'));
        assert.equal(await history.getByRole('button',{name:/öne al/}).count(),0);
        await old.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
        assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        await shot(p,role+'-'+mode+'-read-only',native);
        assert.deepEqual(requests,[]);
        assert.deepEqual(await fingerprint(),baseline);
        console.log('HISTORY verified',role,mode,'current only, previous disclosed, no writes');
      } finally { if(isolated)await isolated.close();else await p.close(); }
    }
  }
}
