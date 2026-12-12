/**
 * F39 natural keyboard diagnostic, retained from the published 03d51ce1
 * evidence runner. Changes are limited to portable dependency resolution,
 * explicit capture/verdict labels and runner/source provenance.
 * Run from the exact checkout root; output outside the checkout.
 * A measured reverse FAIL is evidence, not a successful regression verdict.
 */
import {readFileSync as read,writeFileSync as write,mkdirSync,realpathSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { platform, release, arch } from 'node:os';
import { fileURLToPath } from 'node:url';
const web=resolve('web'), require=createRequire(join(web,'package.json'));
const {createServer}=await import(require.resolve('vite'));
const {buildUser,createApi,FIXED_CLOCK}=await import(join(web,'scripts/ui-009-s3b-fixtures.mjs'));
const dir=resolve('docs/evidence/ui-009-s3b-audit/p01-d3-g');
assert(process.argv[2], 'Supply a separate evidence output directory');
const out=resolve(process.argv[2]); mkdirSync(out,{recursive:true});
const sha=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
const dirty=execFileSync('git',['status','--porcelain'],{encoding:'utf8'});
const trackedStatus=execFileSync('git',['status','--porcelain','--untracked-files=no'],{encoding:'utf8'});
const environment={platform:platform(),release:release(),arch:arch(),node:process.version,playwright:require('playwright/package.json').version,runnerSha256:createHash('sha256').update(read(fileURLToPath(import.meta.url))).digest('hex')};
const sourceHashes=Object.fromEntries(['web/package-lock.json','web/src/styles.css','web/src/ui/WheelDateTimeField.tsx','web/scripts/ui-009-s3b-fixtures.mjs','web/src/jobs/AssignmentTransferForm.tsx','web/src/ui/antd/overlay-focus.ts','web/src/ui/antd/ResponsiveFormDrawer.tsx','docs/evidence/ui-009-s3b-audit/p01-d3-g/fragments.tsx'].map(f=>[f,createHash('sha256').update(read(f)).digest('hex')]));
const fragment=read(join(dir,'fragments.tsx'),'utf8').replace('onTransfer={async () => {}}','onTransfer={async () => { window.attempts++ }}');
assert(fragment.includes('window.attempts++'));
const entry=`import React from 'react';
import {createRoot} from 'react-dom/client';
import {BrowserRouter} from 'react-router-dom';
import {ServoraAntProvider} from '/src/ui/antd/ServoraAntProvider';
import '@fontsource-variable/source-sans-3';
import {focusableElements} from '/src/ui/antd/overlay-focus';
window.f39Stops=()=>focusableElements(document.querySelector('.form-drawer'));
import '/src/styles.css';
${fragment}
window.attempts=0;
createRoot(document.getElementById('root')).render(<ServoraAntProvider><BrowserRouter><D3Fragment user={window.user}/></BrowserRouter></ServoraAntProvider>);`;
const id=join(web,'__p02.tsx');
const vite=await createServer({root:web,cacheDir:join(web,"node_modules/.vite-p02"),configFile:false,server:{host:'127.0.0.1',hmr:false,fs:{allow:[resolve('.'),realpathSync(join(web,'node_modules'))]}},plugins:[{name:'transfer',enforce:'pre',resolveId(s){if(s==='/__p02.tsx')return id},load(s){if(s===id)return entry},configureServer(server){server.middlewares.use((req,res,next)=>{
 if(req.url!='/d3-g-fragments/transfer')return next();
 res.setHeader('Content-Type','text/html;charset=utf-8');
 res.end('<!doctype html><html lang="tr"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/__p02.tsx"></script></html>');
})}}]});
await vite.listen();
const fixture='http://127.0.0.1:'+vite.httpServer.address().port;
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const wait=async fn=>{for(let i=0;i<100;i++){if(await fn())return;await delay(50)}throw Error('condition timeout '+fn)};
async function run(browser,engine,vp,profile){
 const {width,height,textScale}=vp;
 const name=engine+'-'+profile+'-D3-DENSE-TRANSFER-'+width+'x'+height+'-'+textScale;
 let page;
 const tab=profile==='option'?'Alt+Tab':'Tab', back=profile==='option'?'Alt+Shift+Tab':'Shift+Tab';
 const log={sha,dirty,trackedStatus,sourceHashes,environment,engine,version:browser.version(),name,vp,tab,back,trace:[],events:[],observations:{},writes:[],reads:0,errors:[]};
 const root='[role=dialog].form-drawer';
 const active=()=>page.evaluate(()=>{const a=document.activeElement;return [a.tagName,a.type,a.getAttribute('aria-label')||a.innerText?.slice(0,36),a.matches(':focus-visible'),a.closest('[role=dialog]')?.className]});
 async function key(k){await page.keyboard.press(k);log.trace.push([k,...await active()])}
 async function reach(loc,k=tab,max=85){
  for(let i=0;i<=max;i++){if(await loc.evaluate(el=>el===document.activeElement))return true;if(i<max)await key(k)}
  return false
 }
 async function observe(label,shot=false){
  await delay(120);
  const r=await page.evaluate(()=>{
    const a=document.activeElement,p=document.querySelector('.form-drawer'),b=a.getBoundingClientRect(),s=getComputedStyle(a),box=p?.getBoundingClientRect();
    const x=b.x+b.width/2,y=b.y+b.height/2;
    const hit=[[x,y],[b.left+6,y],[b.right-6,y],[x,b.top+6],[x,b.bottom-6]].map(([i,j])=>a.contains(document.elementFromPoint(i,j)));
    return {target:a.tagName,id:a.id,cls:a.className,label:a.getAttribute('aria-label')||a.innerText?.slice(0,60),inside:p?.contains(a),focusVisible:a.matches(':focus-visible'),outline:s.outline,offset:s.outlineOffset,box:b.toJSON(),hit,clearance:box&&Math.min(b.left-box.left,box.right-b.right,b.top-box.top,box.bottom-b.bottom),scroll:[scrollX,scrollY,p?.scrollTop],lock:document.body.style.overflow,overflow:[document.documentElement.scrollWidth-innerWidth,p&&p.scrollWidth-p.clientWidth],enabled:p&&Array.from(p.querySelectorAll('button:enabled,input:enabled,select:enabled,a[href]')).filter(el=>el.tabIndex>=0&&el.getClientRects().length).map(a=>a.textContent||a.type)};
  });
  r.stops=await page.evaluate(()=>window.f39Stops().map(window.f39Brief));
  r.documentHasFocus=await page.evaluate(()=>document.hasFocus());
  log.observations[label]=r;
  if(shot)await page.screenshot({path:join(out,name+'-'+label+'.png'),animations:'disabled'});
  return r;
 }
 const gates=[Promise.withResolvers(),Promise.withResolvers()];
 try{
   page=await browser.newPage({viewport:{width,height},timezoneId:'Europe/Istanbul',locale:'tr-TR',reducedMotion:'reduce'});
   page.setDefaultTimeout(35000);await page.clock.setFixedTime(new Date(FIXED_CLOCK));
   await page.addInitScript(({user,textScale})=>{window.user=user;window.EventSource=undefined;document.addEventListener('DOMContentLoaded',()=>document.documentElement.style.fontSize=textScale+'%')},{user:buildUser('ADMIN'),textScale});
   await page.addInitScript(() => {
     const events=[];
     const brief=(el)=>el instanceof Element?{tag:el.tagName,type:el.getAttribute('type'),id:el.id,label:el.getAttribute('aria-label')||el.textContent?.trim().slice(0,65),modal:el.closest('[role=dialog]')?.className}:null;
     const record=(location)=>(event)=>{
       if(event instanceof KeyboardEvent && !['Tab','Enter','Escape'].includes(event.key))return;
       events.push({event,location,time:performance.now(),active:brief(document.activeElement),target:brief(event.target),related:brief(event.relatedTarget),path:event.composedPath().filter(x=>x instanceof Element).slice(0,7).map(brief)});
     };
     for(const type of ['keydown','keyup','focusin','focusout','blur','focus']){
       window.addEventListener(type,record('capture'),true);
       window.addEventListener(type,record('bubble'));
     }
     window.f39Trace=()=>events.map(({event,...rest})=>({...rest,type:event.type,key:event.key,shift:event.shiftKey,alt:event.altKey,defaultPrevented:event.defaultPrevented,trusted:event.isTrusted}));
     window.f39Brief=brief;
   });
   const api=createApi({role:'ADMIN',state:'recovery-offer-proposal',row:'D3-DENSE-TRANSFER'});
   page.on('pageerror',e=>log.errors.push(e.message));
   await page.route('**/api/**',async route=>{
    const req=route.request(),u=new URL(req.url());
    if(req.method()!=='GET')log.writes.push([req.method(),u.pathname]);
    if(u.pathname==='/api/staff'&&req.method()==='GET'){
     if(++log.reads===1)return route.fulfill({status:503,json:{code:'SERVICE_UNAVAILABLE',error:'Sentetik okuma hatası.'}});
     await gates[0].promise;return route.fulfill(api(req.method(),u.pathname,u.searchParams,req));
    }
    const result=api(req.method(),u.pathname,u.searchParams,req);
    if(!result)log.errors.push(u.pathname);
    return route.fulfill(result||{status:500,json:{}});
   });
   await page.goto(fixture+'/d3-g-fragments/transfer');
   const opener=page.getByRole('button',{name:'Personeli ve zamanı birlikte değiştir'}),retry=page.getByText('Tekrar dene',{exact:true});
   await opener.waitFor();await page.evaluate(()=>document.fonts.ready);assert(await reach(opener));await key('Enter');await retry.waitFor();await observe('open');
   await key(tab);await observe('forward',true);await key(tab);await observe('neighbor');await key(back);await observe('reverse',true);
   log.reverseReachedRetry=await retry.evaluate(e=>e===document.activeElement);
   if(!log.reverseReachedRetry){
     await key(back);await observe('reverse-next');
     await key(back);await observe('reverse-next-two');
     log.reverseRecovered=await reach(retry,back,15);
   }
   if(!await retry.evaluate(e=>e===document.activeElement))assert(await reach(retry));
   await key('Enter');await wait(()=>log.reads===2);await observe('loading');gates[0].resolve();
   await page.locator('select[name=assignedTo]').waitFor();await observe('ready',true);
   await key('Escape');await observe('return');log.transfers=await page.evaluate(()=>window.attempts);
   log.events=await page.evaluate(()=>window.f39Trace());
   log.measuredForward=log.observations.forward.label==='Tekrar dene';
   log.loadingContained=log.observations.loading.inside;
   log.forwardHeight=log.observations.forward.box.height;
   log.reverseVisible=log.reverseReachedRetry && log.observations.reverse.focusVisible && log.observations.reverse.hit.every(Boolean);
   assert.equal(log.transfers,0);assert.deepEqual(log.writes,[]);assert.equal(log.reads,2);
 }catch(e){log.errors.push(String(e).slice(0,360));if(page)log.events=await page.evaluate(()=>window.f39Trace()).catch(()=>[]);if(page)await page.screenshot({path:join(out,name+'-error.png')}).catch(()=>{})}
 finally{
  for(const g of gates)g.resolve();
  log.captureStatus=log.errors.length?'BLOCKED':'CAPTURED';
  log.reverseVerdict=log.errors.length||!log.observations.reverse?'NOT_RUN'
    :log.reverseVisible&&log.observations.reverse.inside&&log.observations.reverse.documentHasFocus?'PASS':'FAIL';
  log.loadingVerdict=log.errors.length||!log.observations.loading?'NOT_RUN':log.loadingContained?'PASS':'FAIL';
  log.readOnlyVerdict=log.errors.length?'NOT_RUN':log.reads===2&&log.transfers===0&&log.writes.length===0?'PASS':'FAIL';
  write(join(out,name+'.json'),JSON.stringify(log,null,2)+'\n');console.log(name,{errors:log.errors,reverseReachedRetry:log.reverseReachedRetry,reverseTarget:log.observations.reverse?.target,reads:log.reads,loading:log.observations.loading?.target});
  await page?.close();
 }
}
try{
 for(const engine of (process.env.ENGINES||'webkit').split(',')){
  const browser=await require('playwright')[engine].launch();
  try{
   for(const profile of (process.env.F39_KEY_PROFILE||(engine==='webkit'?'option,tab':'tab')).split(',')){
    if(!['tab','option'].includes(profile))throw new Error('Unknown keyboard profile '+profile);
    for(const textScale of [100,200]) await run(browser,engine,{width:1440,height:960,textScale},profile);
   }
  }finally{await browser.close()}
 }
}finally{await vite.close()}
