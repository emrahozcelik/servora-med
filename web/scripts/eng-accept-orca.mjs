// Orca's private collector emits only allowlisted IDs, never utterances or login/session data.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';

async function events() {
  return (await readFile(process.env.ENG_ORCA_MARKERS, 'utf8')).trimEnd().split('\n').filter(Boolean);
}
async function speech(page, role, key, action, tokens) {
  const start = (await events()).length;
  await action();
  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) {
    const fresh = (await events()).slice(start).flatMap(line => line.split(' '));
    if (tokens.every(token => fresh.includes(token))) {
      console.log('ORCA verified', role, key);
      await page.waitForTimeout(1200);
      return;
    }
    await page.waitForTimeout(150);
  }
  const fresh = (await events()).slice(start).map(line => line.split(' '));
  const count = token => fresh.filter(row => row.includes(token)).length;
  const [doc, hfocus, bfocus] = await page.evaluate(() => [
    Number(document.hasFocus()), Number(!!document.activeElement?.matches('h2#move-heading')),
    Number(!!document.activeElement?.matches('button')),
  ]);
  // Exactly thirteen fixed numeric fields. No URL, text, selector or entered
  // value is emitted. These are diagnostic only: the first attempt still fails.
  console.log('ORCA diagnostic', role, key, 'focus=' + count('diag-focus'), 'prefix=' + count('diag-prefix'),
    'parsed=' + count('ready'), 'label=' + count('diag-label'),
    'heading=' + count('diag-heading'), 'button=' + count('diag-button'),
    'sameheading=' + count('move-heading'), 'samebutton=' + count('move-submit'),
    'matched=' + tokens.filter(token => count(token) > 0).length, 'required=' + tokens.length,
    'doc=' + doc, 'hfocus=' + hfocus, 'bfocus=' + bfocus);
  throw Error('Missing generated Orca announcement: ' + role + '/' + key);
}
export async function focusedSpeech(page, role, key, element, tokens) {
  await element.waitFor();
  await element.scrollIntoViewIfNeeded();
  await speech(page, role, key, async () => {
    await element.focus();
    assert(await element.evaluate(el => el === document.activeElement));
  }, tokens);
}

export async function checkMoveSpeech({sessions, rows, org, staff, fixture, day, local, path, move, fingerprint, shot}) {
  const role = process.env.ENG_ORCA_ROLE;
  assert(['STAFF','MANAGER'].includes(role), 'An isolated first-attempt role is required');
  const session = sessions[role];
  const client = session.request;
  const p = session.page; // Keep the same authenticated foreground window across the whole first attempt.
  p.setDefaultTimeout(20000);
  const clinicId=randomUUID();
  const label=role==='STAFF'?'İmplant kontrolü':'Eğitim kontrolü';
  const slot=role==='STAFF'?13:14;
  await rows(`INSERT INTO customers(id,organization_id,name,customer_type,status,assigned_staff_user_id)
    VALUES ($1,$2,'Erişim kliniği','clinic','active',$3)`, [clinicId,org,staff]);
  const id=await fixture(label,slot+5,staff,clinicId,true);
  const accept=await sessions.STAFF.request.post('/api/job-cards/'+id+'/accept',{data:{expectedVersion:1,clientActionId:randomUUID()}});
  assert.equal(accept.status(),200);
  await p.goto('/customers/'+clinicId);
  const panel=p.locator('.meeting-follow-ups');
  const action=panel.getByRole('button',{name:/^Bu takibi öne al/});
  await action.waitFor();
  await p.bringToFront();
  assert(await p.evaluate(()=>document.hasFocus()));
  await p.waitForTimeout(2000);
  await panel.locator('a[href="/jobs/'+id+'"]').focus();
  await p.waitForTimeout(2100);
  const hear = (key, action, tokens) => speech(p, role, key, action, tokens);
  await hear('choice',async()=>{await p.keyboard.press('Tab');await panel.locator('button:focus').waitFor()},['move-choice', role === 'STAFF' ? 'implant' : 'training']);
  await hear('heading',async()=>{await p.keyboard.press('Enter');await p.locator('#move-heading:focus').waitFor()},['move-heading']);
  const input=p.locator('input#earlier-follow-up');
  await hear('field',async()=>{await p.keyboard.press('Tab');await p.locator('#earlier-follow-up:focus').waitFor()},['move-field']);
  const save=p.locator('form[aria-labelledby="move-heading"] button[type=submit]');
  await input.fill(local(10));
  const before=await fingerprint();
  await hear('submit',async()=>{
    for(let i=0;i<12&&!await save.evaluate(b=>b===document.activeElement);i++)await p.keyboard.press('Tab');
    assert(await save.evaluate(b=>b===document.activeElement));
  },role==='STAFF'?['move-submit']:['move-submit','reaccept']);
  const send=async status=>{
    const pending=p.waitForResponse(r=>r.url().endsWith(move(id))&&r.request().method()==='POST');
    await p.keyboard.press('Enter');
    const res=await pending;
    assert.equal(res.status(),status);
    return res.json();
  };
  await hear('conflict',async()=>{
    const result=await send(409);assert.equal(result.code,'CALENDAR_CONFLICT');
    await p.locator('#move-error:focus').waitFor();
    assert.equal(await input.inputValue(),local(10));
  },['conflict']);
  assert.deepEqual(await fingerprint(),before);
  await shot(p,role+'-orca-conflict');
  await input.fill(local(slot));
  await save.focus();
  await p.waitForTimeout(1800);
  await hear('receipt',async()=>{
    const receipt=await send(200);assert.equal(receipt.jobCardId,id);assert.equal(receipt.scheduledAt,day(slot));
    await p.locator('h2:focus').filter({hasText:'Takip öne alındı'}).waitFor();
  },['receipt']);
  await shot(p,role+'-orca-receipt');
  await p.reload();
  await action.waitFor();
  const plan=(await (await client.get(path(clinicId)+'follow-up-plans')).json()).items[0];
  assert.equal(plan.id,id);assert.equal(plan.scheduledAt,day(slot));assert.equal(plan.version,3);
  assert.equal(plan.status,role==='STAFF'?'ACCEPTED':'NEW');
  console.log('ORCA',role,'real 409 no effects, 200 persisted and reloaded');
  await p.close();
}
