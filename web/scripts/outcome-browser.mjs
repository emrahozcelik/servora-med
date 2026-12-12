import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {preview} from 'vite';
const dir=process.env.OUTCOME_BROWSER_DIR;
await mkdir(dir,{recursive:true,mode:0o700});
let input='';
for await (const chunk of process.stdin) input+=chunk;
const {api,cases}=JSON.parse(input);
assert.match(api,/^http:\/\/127\.0\.0\.1:\d+$/);
const server=await preview({configFile:false,logLevel:'error',preview:{
  host:'127.0.0.1',port:0,proxy:{'/api':{target:api}}}});
const url='http://127.0.0.1:'+server.httpServer.address().port;
const legacy=process.env.OUTCOME_OLD_WEB && await preview({root:process.env.OUTCOME_OLD_WEB,
  configFile:false,logLevel:'error',preview:{host:'127.0.0.1',port:0,proxy:{'/api':{target:api}}}});
const oldUrl=legacy?'http://127.0.0.1:'+legacy.httpServer.address().port:null;
const browser=await chromium.launch({headless:true});
const outcomes=[];
async function session(raw,staff,urlOverride=url) {
  const context=await browser.newContext({viewport:staff?{width:390,height:844}:{width:1440,height:900},timezoneId:'Europe/Istanbul'});
  await context.route('**/*',route=>new URL(route.request().url()).origin===urlOverride?route.continue():route.abort());
  await context.addCookies([{name:'servora_session',value:raw,httpOnly:true,url:urlOverride}]);
  const page=await context.newPage();
  page.setDefaultTimeout(5500);
  page.on('pageerror',e=>console.error('page error',e.message.slice(0,180)));
  page.on('response',r=>{if(r.status()>=400)console.error(r.status(),new URL(r.url()).pathname.replace(/[0-9a-f-]{36}/g,'id'));});
  return page;
}
async function readLegacy(tab,id,phase){
  if(!tab)return;
  const heading=tab.locator('[data-job-detail-section="heading"]');
  const navigate=path=>tab.evaluate(path=>{
    history.pushState({},'',path);
    dispatchEvent(new PopStateEvent('popstate'));
  },path);
  if(phase==='initial'){
    await tab.goto(oldUrl+'/jobs/'+id);
    await tab.evaluate(()=>{window.oldTab=true;});
  }else{
    await navigate('/jobs');
    await heading.waitFor({state:'hidden'});
    await navigate('/jobs/'+id);
  }
  await heading.waitFor();
  assert.equal(await tab.evaluate(()=>window.oldTab),true);
  assert.equal(await tab.locator('[data-outcome-review]').count(),0);
  console.log('legacy tab',phase);
}
const label={REQUEST:/sonucunu personelden iste|Sonuç kaydını personelden iste/,
  DECLARE:/Görüşmeyi yöneticiye bildir/,CONFIRM:/Beyanı doğrula/,DIRECT_REPORT:/Görüşme gerçekleşti, sonucunu gir/,
  APPLY:/Teslimi onaya gönder|Görüşme sonucuna geç/};
async function action(page,sample,op) {
  const {id,k}=sample;
  if(op==='CONFIRM'||op==='DECLARE'||op==='APPLY'){
    await page.goto(url+(op==='CONFIRM'?'/jobs/interventions':'/jobs'));
    const q=page.getByRole('region',{name:'Bekleyen sonuçlandırma incelemeleri'});
    await q.locator('a[href="/jobs/'+id+'"]').click();
  }else await page.goto(url+'/jobs/'+id);
  const box=page.locator('[data-outcome-review]');
  const trigger=page.locator('[data-manager-recovery-trigger="true"]');
  await box.or(trigger).first().waitFor();
  if(!await box.isVisible())await trigger.click();
  const choice=box.getByRole('button',{name:label[op]});
  await choice.focus();
  await choice.press('Enter');
  assert.equal(await choice.getAttribute('aria-pressed'),'true');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  if(op==='DECLARE'||op==='DIRECT_REPORT'||op==='APPLY'&&k.startsWith('T')){
    await box.getByRole('button',{name:/zamanı/}).click();
    const hour=page.locator('[data-wheel-column="Saat"]');
    await hour.waitFor();
    const target=new Date(Date.now()-80*60000);
    const localHour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Istanbul',hour:'2-digit',hourCycle:'h23'}).format(target));
    const current=new Date();
    if(localHour>Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Istanbul',hour:'2-digit',hourCycle:'h23'}).format(current))) {
      await page.locator('[data-wheel-column="Gün"]').press('ArrowDown');
    }
    await hour.press('Home');
    for(let i=0;i<localHour;i++)await hour.press('ArrowUp');
    await page.locator('[data-wheel-column="Dakika"]').press('Home');
    await page.getByRole('button',{name:'Tamam',exact:true}).click();
    if(k.startsWith('T'))await box.getByRole('checkbox').check();
    else {
      await box.locator('select').selectOption('IN_PERSON');
      await box.locator('input[type=text],input:not([type])').filter({visible:true}).first().fill('Sentetik müşteri');
    }
  }
  if(k==='E1'&&op==='CONFIRM')await box.getByRole('radio').first().check();
  await box.locator('textarea').fill('Sentetik doğrulama, gerçek zaman ve kayıt incelendi.');
  await page.screenshot({path:dir+'/'+k+'-'+op+'.png'});
  const [response]=await Promise.all([page.waitForResponse(r=>r.request().method()==='POST'&&r.url().includes('/outcome-review')),
    box.getByRole('button',{name:'Onayla ve gönder'}).click()]);
  assert.equal(response.status(),200,(await response.text()).slice(0,180));
  const result=await response.json();
  console.log(k,op,result.phase);
  return result;
}
try{
 for(const sample of cases){
   const {k,id}=sample;
   const staff=await session(sample.staff,true),manager=await session(sample.manager,false);
   const old=oldUrl?await session(sample.manager,false,oldUrl):null;
   try{
     await readLegacy(old,id,'initial');
     if(k==='E1')await calendar(manager,id,1);
     if(!k.startsWith('G'))await action(manager,sample,'REQUEST');
     if(!k.startsWith('G'))await readLegacy(old,id,'requested');
     if(k==='E1'||k==='S1'){
       await action(staff,sample,'DECLARE');
       await action(manager,sample,'CONFIRM');
     }
     const result=await action(staff,sample,k.startsWith('G')?'DIRECT_REPORT':'APPLY');
     if(k==='E1')await calendar(manager,id,0);
     await readLegacy(old,id,'applied');
     await finish(staff,manager,sample,result);
     await readLegacy(old,id,'completed');
     outcomes.push(k);
   }catch(e){
     for(const p of [staff,manager])console.log('screen',(await p.locator('body').innerText()).slice(-630));
     throw e;
   }finally{await old?.context().close();await staff.context().close();await manager.context().close();}
 }
 await writeFile(dir+'/completed.json',JSON.stringify(outcomes));
}finally{await browser.close();if(legacy){legacy.httpServer.closeAllConnections();legacy.httpServer.close();}server.httpServer.closeAllConnections();server.httpServer.close();}
async function calendar(page,id,count){
  const search=new URLSearchParams({from:new Date(Date.now()-86400000).toISOString(),to:new Date(Date.now()+86400000).toISOString()});
  const events=await page.request.get(url+'/api/calendar?'+search);
  assert.equal(events.status(),200);
  assert.equal((await events.json()).items.filter(e=>e.jobCardId===id).length,count);
  console.log('E1 calendar',count);
}
async function notice(page,kind){
  const list=await page.request.get(url+'/api/notifications');
  assert.equal(list.status(),200);
  assert.equal((await list.json()).items.filter(n=>n.kind===kind).length,1,kind);
}
async function finish(staff,manager,sample,result){
  assert.equal(result.phase,'APPLIED');
  if(!sample.k.startsWith('T')){
    await staff.goto(url+'/jobs/'+sample.id);
    await staff.locator('.meeting-details button.secondary-button').click();
    const drawer=staff.locator('.meeting-result-drawer .form-drawer[role="dialog"]');
    await drawer.locator('#meeting-outcome').selectOption('NOT_INTERESTED');
    await drawer.locator('#meeting-summary').fill('Gerçekleşen görüşme kaydedildi. Yeni randevu talebi yok.');
    await drawer.getByRole('button',{name:'Görüşme sonucunu kaydet',exact:true}).click();
    await drawer.waitFor({state:'hidden'});
    await staff.getByRole('button',{name:'Kontrole gönder',exact:true}).click();
    const dialog=staff.getByRole('dialog');
    await dialog.locator('textarea').fill('Onay için sunuldu.');
    await dialog.getByRole('button',{name:'Kontrole gönder',exact:true}).click();
    await dialog.waitFor({state:'hidden'});
  }
  await notice(manager,'job.awaiting_approval');
  await manager.goto(url+'/jobs/'+sample.id);
  await manager.getByRole('button',{name:'Kontrolü tamamla ve işi kapat',exact:true}).click();
  const dialog=manager.getByRole('dialog');
  const approval=dialog.getByRole('button',{name:/^İşi onayla/});
  await dialog.getByText('Geçmiş gerçekleşme · Başlangıç konumu yok',{exact:true}).waitFor();
  assert(await approval.isDisabled());
  const response=await manager.request.get(url+'/api/job-cards/'+sample.id+'/field-verification?includeSaleCapability=true');
  assert.equal(response.status(),200);
  const {review}=await response.json();
  const missing=await manager.request.post(url+'/api/job-cards/'+sample.id+'/approve?includeSaleCapability=true',
    {data:{clientActionId:crypto.randomUUID(),expectedVersion:review.jobVersion,note:'Eski istemci isteği'}});
  assert.equal(missing.status(),409);
  assert.equal((await missing.json()).code,'FIELD_VERIFICATION_REQUIRED');
  await dialog.getByLabel('Teyit alınan müşteri irtibatı').selectOption(review.contacts[0].id);
  if (!sample.k.startsWith('T')) {
    await dialog.getByRole('checkbox', {name:/müşteri görüşmenin yüz yüze/i}).check();
  }
  const now=new Date(Date.now()-60000);
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Istanbul',
    year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
    .formatToParts(now).map(part=>[part.type,part.value]));
  await dialog.getByLabel('Müşteri teyidinin zamanı').fill(
    parts.year+'-'+parts.month+'-'+parts.day+'T'+parts.hour+':'+parts.minute);
  await dialog.getByLabel('Müşterinin doğruladığı bilgiler').fill('Müşteri gerçekleşme zamanı ve iş kapsamını telefon görüşmesinde doğruladı.');
  await dialog.locator('textarea').last().fill('Sonuç kontrol edildi.');
  await dialog.getByRole('button',{name:/^İşi onayla/}).click();
  await dialog.waitFor({state:'hidden'});
  await manager.locator('[data-job-detail-section="feedback"]').waitFor();
  await manager.locator('[data-field-verification-audit="true"]').waitFor();
  await manager.screenshot({path:dir+'/'+sample.k+'-approved.png'});
  await notice(staff,'job.approved');
  console.log(sample.k,'approved');
}
