// A fresh synthetic visit/sale for each mode: neither the already approved pair nor its delivery is reused.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { isChrome } from './eng-accept-browser.mjs';
import { modes, nativeZoom } from './eng-accept-modes.mjs';
import { focusedSpeech } from './eng-accept-orca.mjs';

export async function checkPairUi({sessions, org, staff, rows, fingerprint, shot}, modeName, orca) {
  const browserModes = isChrome ? [...modes, ['native400', 1280, 900]] : modes;
  const selected = browserModes.find(([name]) => name === modeName);
  assert(selected && (!orca || modeName === 'desktop'), 'Unsupported paired-sale mode');
  const [mode, width, height] = selected;
  const native = mode === 'native400';
  const worker = sessions.STAFF.request;
  const manager = sessions.MANAGER.request;
  const customer = randomUUID();
  const contact = randomUUID();
  const title = 'Klinik malzeme görüşmesi';
  const saleTitle = 'Klinik implant seti';
  const start = new Date(Math.floor(Date.now() / 60000) * 60000 + 600000).toISOString();
  await rows(`INSERT INTO customers(id,organization_id,name,customer_type,status,assigned_staff_user_id)
    VALUES ($1,$2,'Satış ve takip kliniği','clinic','active',$3)`, [customer, org, staff]);
  await rows(`INSERT INTO contacts(id,organization_id,customer_id,name,title)
    VALUES ($1,$2,$3,'Klinik yetkilisi','Dr.')`, [contact, org, customer]);
  const created = await worker.post('/api/job-cards/', { data: { clientActionId: randomUUID(),
    type: 'SALES_MEETING', title, assignedTo: staff, customerId: customer, contactId: contact,
    engagementKind: 'CUSTOMER_VISIT', scheduledAt: start } });
  assert.equal(created.status(), 201, await created.text());
  const { id: visit, version } = await created.json();
  const [{ id: productId }] = await rows("SELECT id FROM products WHERE organization_id=$1 AND sku='F4-001'", [org]);
  const items = [{ productId, quantity: 2 }];
  const job = id => '/api/job-cards/' + id;
  const saleData = () => rows(`SELECT
    (SELECT jsonb_agg(d ORDER BY d.job_card_id) FROM job_card_sale_details d) AS details,
    (SELECT jsonb_agg(i ORDER BY i.id) FROM job_card_sale_items i) AS items`);
  const effects = async () => [await fingerprint(), await saleData()];
  async function command(actor, action, input, expected = 200, method = 'post') {
    const data = { clientActionId: randomUUID(), ...input };
    const send = () => actor[method](job(visit) + '/' + action + '?includeSaleCapability=true', { data });
    const before = expected >= 400 ? await effects() : null;
    const response = await send();
    const result = await response.json();
    assert.equal(response.status(), expected, action + ' ' + result.code + ' ' + result.error);
    if (before) {
      assert.deepEqual(await effects(), before);
    } else {
      const saved = await effects();
      const retry = await send();
      assert.equal(retry.status(), expected);
      assert.deepEqual(await retry.json(), result);
      assert.deepEqual(await effects(), saved);
    }
    return result;
  }
  const started = await command(worker, 'start', { expectedVersion: version });
  const met = await command(worker, 'meeting-details', { expectedVersion: started.version, metContactId: contact }, 200, 'patch');
  const at = new Date().toISOString();
  const sale = await command(worker, 'sales', { expectedSourceVersion: met.jobCardVersion,
    title: saleTitle, soldAt: at, saleContactId: contact, items }, 201);
  const linked = sale.jobCardId;
  assert(linked && linked !== visit);
  assert.equal((await worker.get(job(linked))).status(), 404);
  assert.equal((await worker.get(job(visit) + '/meeting-details/follow-up-time?expectedVersion=2')).status(), 404);
  const details = await command(worker, 'meeting-details', { expectedVersion: met.jobCardVersion, meetingAt: at,
    outcome: 'FOLLOW_UP_REQUIRED', unsuccessfulReason: 'REQUESTED_LATER',
    meetingSummary: 'Klinik ile ürün kullanımı için takip planlandı.', nextFollowUpAt: null }, 200, 'patch');
  let versions = { expectedVersion: details.jobCardVersion, expectedSaleVersion: sale.version };
  const state = async (status, saleStatus = status) => {
    const cards = await rows(`SELECT id,status,version,sale_source_visit_id FROM job_cards
      WHERE id=$1 OR sale_source_visit_id=$1 ORDER BY sale_source_visit_id NULLS FIRST`, [visit]);
    assert.deepEqual(cards, [
      { id: visit, status, version: versions.expectedVersion, sale_source_visit_id: null },
      { id: linked, status: saleStatus, version: versions.expectedSaleVersion, sale_source_visit_id: visit },
    ]);
  };
  await state('IN_PROGRESS','ACCEPTED');
  for (const [role,kind,button,confirm,action,status] of [
    ['STAFF','submit','Kontrole gönder','Kontrole gönder','submit-for-approval','WAITING_APPROVAL'],
    ['MANAGER','approve','Kontrolü tamamla ve işi kapat','İşi onayla, takip ve teslim işlerini aç','approve','COMPLETED']
  ]) {
    const context=sessions[role].page.context();
    const baseURL=new URL(sessions[role].page.url()).origin;
    const isolated=native ? await chromium.launchPersistentContext('',{
      executablePath:process.env.JCID_BROWSER_EXECUTABLE,headless:true,baseURL,viewport:{width,height},
      locale:'tr-TR',timezoneId:'Europe/Istanbul',hasTouch:true,serviceWorkers:'block'
    }) : null;
    if(isolated)await isolated.addCookies(await context.cookies(baseURL));
    const page = await (isolated??context).newPage();
    await page.setViewportSize({width,height});
    if(isChrome && mode==='reflow')await (await page.context().newCDPSession(page)).send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:4,mobile:false});
    await page.emulateMedia({reducedMotion:mode==='reduced'?'reduce':'no-preference'});
    const activate=button=>width<=768?button.tap():button.press('Enter');
    let planned;

    const managerRole=role==='MANAGER';
    page.setDefaultTimeout(15000);
    try {
      const read = page.waitForResponse(r => r.url().endsWith('/api/notifications/read-by-entity')
        && r.request().postDataJSON().entityId === visit);
      await page.goto('/jobs/'+visit);
      assert.equal((await read).status(),204);
      if(native)await nativeZoom(page,role,shot);
      if(mode==='text')await page.addStyleTag({content:'html{font-size:200%!important}'});
      const before=await effects();
      const open = page.getByRole('button',{name:button,exact:true});
      if (orca) {
        await page.bringToFront();
        await page.waitForTimeout(1800);
        await focusedSpeech(page, role, 'open', open, [managerRole ? 'sale-open-manager' : 'sale-open-staff']);
      }
      await activate(open);
      const modal=page.getByRole('dialog').filter({has:page.locator('[data-sale-pair="'+kind+'"]')});
      await modal.locator('a.sale-pair-link[href="/jobs/'+linked+'"]').waitFor();
      assert.equal(await modal.locator('a.sale-pair-link').innerText(),saleTitle);
      if (orca) {
        await page.waitForTimeout(1200);
        await focusedSpeech(page, role, 'link', modal.locator('a.sale-pair-link'), ['sale-title']);
      }
      if(managerRole) {
        const delivery=modal.getByLabel('Teslim işi aç',{exact:true});
        assert(await delivery.isChecked());
        if (orca) await focusedSpeech(page, role, 'delivery', delivery, ['sale-delivery']);
        const assignee=modal.getByLabel('Teslim sorumlusu',{exact:true});
        await assignee.locator('option[value="'+staff+'"]').waitFor({state:'attached'});
        assert.equal(await assignee.inputValue(),staff);
        const input=modal.locator('.sale-delivery-body input[type=datetime-local]');
        const value=await input.inputValue();
        planned=await page.evaluate(s=>new Date(s).toISOString(),value);
      } else {
        await modal.getByLabel(/Tamamlanma sonucu/).fill('Klinik malzemeleri ve ziyaret kontrol için hazır.');
      }
      assert.deepEqual(await effects(),before);
      const save=modal.getByRole('button',{name:confirm,exact:true});
      if (orca) await focusedSpeech(page, role, 'confirm', save, [managerRole ? 'sale-confirm' : 'sale-open-staff']);
      await save.scrollIntoViewIfNeeded();
      const box=await save.boundingBox();
      assert(box.width>=44&&box.height>=44);
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await shot(page,role+'-decision',native);
      const pending=page.waitForResponse(r=>new URL(r.url()).pathname===job(visit)+'/'+action&&r.request().method()==='POST');
      await activate(save);
      const response=await pending;
      const data=response.request().postDataJSON();
      assert.equal(data.expectedVersion,versions.expectedVersion);
      assert.equal(data.expectedSaleVersion,versions.expectedSaleVersion);
      assert(!('meetingDecision' in data || 'meetingSubmissionId' in data));
      assert.notEqual(new URL(response.url()).searchParams.get('meetingContractVersion'),'2');
      const result=await response.json();
      assert.equal(response.status(),200,action+' '+result.code);
      assert.equal(result.linkedSaleJobCardId,linked);
      assert.equal(result.status,status);
      versions={expectedVersion:versions.expectedVersion+1,expectedSaleVersion:versions.expectedSaleVersion+1};
      await state(status);
      await modal.waitFor({state:'hidden'});
      await page.reload();
      await page.locator('.related-sales a[href="/jobs/'+linked+'"]').waitFor();
      const savedStatus = page.locator('[data-job-detail-section="heading"] [data-status="'+status+'"]');
      await savedStatus.waitFor({state:'visible'});
      assert.equal((await savedStatus.innerText()).trim(), managerRole ? 'Tamamlandı' : 'Yönetici kontrolünde');
      assert.equal(await page.getByRole('button',{name:button,exact:true}).count(),0);
      await shot(page,role+'-saved',native);
      const saved=await effects();
      const retry=await sessions[role].request.post(response.url(),{data});
      assert.equal(retry.status(),200);
      assert.deepEqual(await retry.json(),result);
      assert.deepEqual(await effects(),saved);
      if(managerRole) {
        assert.equal(data.delivery.scheduledAt,planned);
        assert.equal(data.delivery.assignedTo,staff);
        assert.deepEqual(data.delivery.items,items);
        assert(result.deliveryJobCardId && result.followUpJobCardId);
        assert.notEqual(result.deliveryJobCardId,result.followUpJobCardId);
        assert.deepEqual(await rows(`SELECT id,type FROM job_cards WHERE source_job_card_id=$1 OR delivery_source_sale_id=$2 ORDER BY type`,[visit,linked]),
          [{id:result.deliveryJobCardId,type:'PRODUCT_DELIVERY'},{id:result.followUpJobCardId,type:'SALES_MEETING'}]);
      } else {
        assert.equal((await rows('SELECT id FROM job_cards WHERE source_job_card_id=$1 OR delivery_source_sale_id=$2',[visit,linked])).length,0);
      }
      console.log('BROWSER PAIR',mode,role,action,status,'real V1 POST, reload and exact repeat passed');
    } catch(e) {
      await shot(page,role+'-failed');
      throw e;
    } finally { if(isolated)await isolated.close();else await page.close(); }
  }
}
