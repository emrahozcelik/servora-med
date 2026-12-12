/** @vitest-environment jsdom */
import { MemoryRouter } from 'react-router-dom';
import { OutcomeQueue } from '../src/jobs/OutcomeQueue';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JobCard } from '../src/jobs/jobs-api';
import { OutcomeReview, parseReview } from '../src/jobs/OutcomeReview';

const base={actions:['REQUEST'],jobVersion:3,reviewId:null,reviewVersion:0,phase:null,reason:null,
  kind:'DELIVERY',proof:'a'.repeat(64),items:[{id:'line',quantity:'1.000',name:'Ürün',unit:'Adet'}]};
const job={id:'job',version:3,assignee:{name:'Görevli'},type:'PRODUCT_DELIVERY',status:'NEW',outcomeReader:true} as JobCard;
let host:HTMLDivElement,root:Root;
beforeEach(()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  host=document.createElement('div');
  document.body.appendChild(host);
  root=createRoot(host);
});
afterEach(async()=>{
  await act(async()=>root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
async function render(review:object,card=job) {
  const fetch=vi.fn(async (_url:string,init:RequestInit)=>Response.json(init.method?{phase:'AWAITING_STAFF'}:review));
  const done=vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('fetch',fetch);
  await act(async()=>root.render(<OutcomeReview job={card} disabled={false} onCommitted={done}
    setBusy={vi.fn()} onUnknown={vi.fn()}/>));
  return {fetch,done};
}
const click=async (text:string)=>act(async()=>{
  const button=Array.from(host.querySelectorAll('button')).find(b=>b.textContent===text);
  expect(button).toBeTruthy();
  button!.click();
});
describe('Sonuçlandırma incelemesi',()=>{
  it('links pending results to the original card and paginates held appointments separately',async()=>{
    const fetch=vi.fn(async (path:string)=>Response.json(path.endsWith('offset=0')
      ? {items:[{id:'source',phase:'AWAITING_STAFF',title:'Bekleyen teslim'}],more:true}
      : {items:[{id:'held',phase:'HELD',title:'Gelecek ziyaret'}],more:false}));
    vi.stubGlobal('fetch',fetch);
    await act(async()=>root.render(<MemoryRouter><OutcomeQueue/></MemoryRouter>));
    expect(host.querySelector('a')?.getAttribute('href')).toBe('/jobs/source');
    await click('Sonraki incelemeler');
    expect(host.querySelector('a')?.getAttribute('href')).toBe('/jobs/held');
    expect(host.textContent).toContain('Takip için randevu saati ayrıldı');
    await click('Önceki incelemeler');
    expect(host.querySelector('a')?.getAttribute('href')).toBe('/jobs/source');
  });
  it('does not probe an old server or offer a stale decision',async()=>{
    const {fetch}=await render(base,{...job,outcomeReader:undefined});
    expect(fetch).not.toHaveBeenCalled();
    await render({...base,jobVersion:2});
    expect(host.textContent).toBe('');
    expect(()=>parseReview({...base,actions:['COMPLETE']})).toThrow();
  });
  it('asks for an explicit reason before requesting delivery and never infers a handover from payment',async()=>{
    const {fetch,done}=await render(base);
    expect(host.textContent).toContain('Satış ve ödeme fiziksel teslimi kanıtlamaz');
    await click('Teslim sonucunu personelden iste');
    expect(host.textContent).toContain('Görevli');
    await click('Onayla ve gönder');
    expect(host.querySelector('[role="alert"]')).toBeTruthy();
    expect(fetch).toHaveBeenCalledTimes(1);
    const area=host.querySelector('textarea')!;
    await act(async()=>{
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(area,'Teslimi doğrulayın');
      area.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await click('Onayla ve gönder');
    expect(JSON.parse(String(fetch.mock.calls[1][1].body))).toMatchObject({action:'REQUEST',jobVersion:3,proof:base.proof});
    expect(done).toHaveBeenCalledTimes(1);
  });
  it('distinguishes a different purpose from work performed by the assignee',async()=>{
    await render({...base,actions:['RESULT_REPORTED']});
    expect(host.textContent).toContain('Daha önce yaptım');
    await click('Amaç başka şekilde karşılandı');
    expect(host.textContent).toContain('Bu kartta sonuç veya teslim kaydı oluşmaz');
    expect(host.querySelector('input[type=checkbox]')).toBeNull();
  });
  it('keeps an existing visit separate from a mandatory follow-up',async()=>{
    await render({...base,kind:'PRIOR_CYCLE',actions:['CONFIRM'],items:[],independentTitle:'Yeni cihaz incelemesi'},
      {...job,type:'SALES_MEETING'});
    await click('Beyanı doğrula ve personele gönder');
    expect(host.querySelectorAll('input[type=radio]:disabled')).toHaveLength(2);
    expect(host.textContent).toContain('Yeni cihaz incelemesi');
    expect(host.querySelector('input:checked')).toBeNull();
  });
  it('leaves the next appointment undecided until management makes a deliberate choice',async()=>{
    const {fetch}=await render({...base,kind:'PRIOR_CYCLE',actions:['CONFIRM'],items:[]},{...job,type:'SALES_MEETING'});
    await click('Beyanı doğrula ve personele gönder');
    expect(host.querySelectorAll('input[type=radio]')).toHaveLength(3);
    expect(host.querySelector('input:checked')).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
