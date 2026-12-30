/** @vitest-environment jsdom */
import { MemoryRouter } from 'react-router-dom';
import { RealtimeProvider } from '../src/realtime/RealtimeProvider';
import { deliveryQuantityLabel } from '../src/jobs/job-labels';
import { OutcomeQueue } from '../src/jobs/OutcomeQueue';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JobCard } from '../src/jobs/jobs-api';
import { OutcomeReview, useOutcomeReview, parseReview, type OutcomeReviewProps } from '../src/jobs/OutcomeReview';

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
function Harness(props:OutcomeReviewProps) {
  const review=useOutcomeReview(props.job,true,props.onHold);
  return <OutcomeReview {...props} review={review}/>;
}
async function render(review:object,card=job) {
  const fetch=vi.fn(async (_url:string,init:RequestInit)=>Response.json(init.method?{phase:'AWAITING_STAFF'}:review));
  const done=vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('fetch',fetch);
  await act(async()=>root.render(<Harness job={card} disabled={false} onCommitted={done}
    setBusy={vi.fn()} onUnknown={vi.fn()}/>));
  return {fetch,done};
}
const click=async (text:string)=>act(async()=>{
  const button=Array.from(host.querySelectorAll<HTMLElement>('button,.manager-recovery-decision-title')).find(b=>b.textContent===text);
  expect(button).toBeTruthy();
  button!.click();
});
describe('Sonuçlandırma incelemesi',()=>{
  it('displays a decimal quantity with a Turkish separator and no misleading thousands',()=>{
    expect(deliveryQuantityLabel('1.000')).toBe('1');
    expect(deliveryQuantityLabel('1.250')).toBe('1,25');
    expect(deliveryQuantityLabel('0.001')).toBe('0,001');
    expect(deliveryQuantityLabel('1500')).toBe('1500');
  });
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
  it('keeps a focused decision above mobile navigation on reflow and stops after focus leaves',async()=>{
    host.className='authenticated-shell';
    await render(base);
    const nav=document.createElement('nav');
    nav.className='mobile-bottom-nav';
    host.appendChild(nav);
    const radio=host.querySelector<HTMLInputElement>('[data-outcome-choice]')!;
    const label=radio.closest('label')!;
    nav.getBoundingClientRect=()=>new DOMRect(0,160,320,65);
    label.getBoundingClientRect=()=>new DOMRect(0,100,280,88);
    const scroll=vi.fn();
    vi.stubGlobal('scrollBy',scroll);
    let frame:FrameRequestCallback;
    vi.stubGlobal('requestAnimationFrame',(callback:FrameRequestCallback)=>{ frame=callback; return 1; });
    vi.stubGlobal('cancelAnimationFrame',vi.fn());
    radio.focus();
    window.dispatchEvent(new Event('resize'));
    frame!(0);
    expect(scroll).toHaveBeenCalledWith({top:32,behavior:'instant'});
    expect(document.activeElement).toBe(radio);
    scroll.mockClear();
    window.dispatchEvent(new Event('resize'));
    radio.blur();
    frame!(0);
    expect(scroll).not.toHaveBeenCalled();
  });
  it('ignores in-flow shell bars and reveals the wrapping label above a focused textarea', async () => {
    const originalHeight = window.innerHeight;
    try {
      host.className = 'authenticated-shell authenticated-shell--mobile authenticated-shell--mobile-in-flow';
      await render(base);
      await click('Teslimat sonucunu personelden iste');

      const header = document.createElement('header');
      header.className = 'mobile-top-bar';
      host.prepend(header);
      const nav = document.createElement('nav');
      nav.className = 'mobile-bottom-nav';
      host.append(nav);
      header.getBoundingClientRect = () => new DOMRect(0, 0, 320, 61);
      nav.getBoundingClientRect = () => new DOMRect(0, 163, 320, 62);
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: 225 });

      const area = host.querySelector('textarea')!;
      const label = area.closest('label')!;
      expect(label).not.toBeNull();
      label.getBoundingClientRect = () => new DOMRect(0, 400, 280, 90);
      area.getBoundingClientRect = () => new DOMRect(0, 440, 280, 60);

      const scroll = vi.fn();
      vi.stubGlobal('scrollBy', scroll);
      let frame: FrameRequestCallback;
      vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frame = callback; return 1; });
      vi.stubGlobal('cancelAnimationFrame', vi.fn());

      area.focus();
      window.dispatchEvent(new Event('resize'));
      frame!(0);

      // In-flow bars (header 61, nav top 163) scroll with the page and are
      // ignored: the 90px label fits the 4..221 band and its bottom (490)
      // scrolls into view by 269px (fixed chrome would have produced 331px).
      expect(scroll).toHaveBeenCalledWith({ top: 269, behavior: 'instant' });
    } finally {
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: originalHeight });
    }
  });
  it('falls back to the focused control when its wrapping label reports zero height', async () => {
    const originalHeight = window.innerHeight;
    try {
      await render(base);
      await click('Teslimat sonucunu personelden iste');
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: 225 });

      const area = host.querySelector('textarea')!;
      const label = area.closest('label')!;
      expect(label).not.toBeNull();
      label.getBoundingClientRect = () => new DOMRect(0, 400, 280, 0);
      area.getBoundingClientRect = () => new DOMRect(0, 400, 280, 60);

      const scroll = vi.fn();
      vi.stubGlobal('scrollBy', scroll);
      let frame: FrameRequestCallback;
      vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frame = callback; return 1; });
      vi.stubGlobal('cancelAnimationFrame', vi.fn());

      area.focus();
      window.dispatchEvent(new Event('resize'));
      frame!(0);

      // A zero-height hidden or display:contents label must not skip revealing
      // the focused control (band 4..221, control bottom 460 → 239px).
      expect(scroll).toHaveBeenCalledWith({ top: 239, behavior: 'instant' });
    } finally {
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: originalHeight });
    }
  });
  it('does not probe an old server or offer a stale decision',async()=>{
    const {fetch}=await render(base,{...job,outcomeReader:undefined});
    expect(fetch).not.toHaveBeenCalled();
    await render({...base,jobVersion:2});
    expect(host.textContent).toBe('Sonuç seçeneklerini yeniden yükle');
    expect(host.querySelector('[data-outcome-choice]')).toBeNull();
    expect(()=>parseReview({...base,actions:['COMPLETE']})).toThrow();
  });
  it('asks for an explicit reason before requesting delivery and never infers a handover from payment',async()=>{
    const {fetch,done}=await render(base);
    expect(host.textContent).toContain('Satış ve ödeme fiziksel teslimi kanıtlamaz');
    await click('Teslimat sonucunu personelden iste');
    expect(host.textContent).toContain('Görevli');
    await click('Talebi gönder');
    expect(host.querySelector('[role="alert"]')).toBeTruthy();
    expect(fetch).toHaveBeenCalledTimes(1);
    const area=host.querySelector('textarea')!;
    await act(async()=>{
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(area,'Teslimi doğrulayın');
      area.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await click('Talebi gönder');
    expect(JSON.parse(String(fetch.mock.calls[1][1].body))).toMatchObject({action:'REQUEST',jobVersion:3,proof:base.proof});
    expect(done).toHaveBeenCalledTimes(1);
  });
  it('distinguishes a different purpose from work performed by the assignee',async()=>{
    await render({...base,actions:['RESULT_REPORTED']});
    expect(host.textContent).toContain('Ürünleri daha önce teslim ettim');
    await click('İhtiyaç başka yolla karşılandı');
    expect(host.textContent).toContain('Bu kartta sonuç veya teslim kaydı oluşmaz');
    expect(host.querySelector('input[type=checkbox]')).toBeNull();
  });
  it('shows the original statement and retraction separately while the manager still owns the decision', async () => {
    await render({ ...base, reviewId:'open', phase:'AWAITING_MANAGER', actions:['CONFIRM','RETURN'],
      lastAction:'WITHDRAW', reason:'Düzeltmem gerekiyor.', responseAt:'2026-12-14T08:00:00.000Z',
      withdrawnAnswer:{ reason:'Teslim belirsiz.', recordedAt:'2026-12-14T07:00:00.000Z' } });
    expect(host.textContent).toContain('Personel yanıtını geri çekti.');
    expect(host.textContent).toContain('Geri çekme gerekçesi · Görevli');
    expect(host.textContent).toContain('Düzeltmem gerekiyor.');
    expect(host.textContent).toContain('Geri çekilen yanıt · Görevli');
    expect(host.textContent).toContain('Teslim belirsiz.');
    expect(host.querySelectorAll('time')).toHaveLength(2);
    expect(host.textContent).not.toContain('Güncel yanıt');
  });
  it('distinguishes the latest negative answer from the earlier assignment', async () => {
    const responseAt = '2026-12-14T07:22:00.000Z';
    await render({ ...base, reviewId: 'open', phase: 'AWAITING_MANAGER', lastAction: 'REPORT_NOT_DELIVERED',
      actions: ['RETURN'], reason: 'Dört ürün eksik.', responseAt });
    expect(host.textContent).toContain('Güncel yanıt · Görevli');
    expect(host.querySelector('time')?.dateTime).toBe(responseAt);
    expect(host.textContent).toContain('Dört ürün eksik.');
    expect(host.textContent).toContain('Teslim miktarı belirsiz');
  });
  it('distinguishes returning an unresolved request from closing a first request', async () => {
    await render({...base,actions:['WITHDRAW'],reviewId:'active',phase:'AWAITING_STAFF',
      lastAction:'CONFIRM',withdrawalKeepsReview:true});
    await click('Yanıt veremediğini bildir');
    expect(host.textContent).toContain('İncelemeyi yöneticiniz sonlandırır.');
    expect(host.textContent).not.toContain('İnceleme kapanır.');
  });
  it('separates a partial delivery from approval and never carries the full delivery statement across',async()=>{
    const {fetch}=await render({...base,actions:['APPLY','REPORT_NOT_DELIVERED'],phase:'AWAITING_STAFF'});
    expect(host.querySelector('input:checked')).toBeNull();
    await click('Evet, tamamını teslim ettim');
    expect(host.textContent).toContain('Ürün · 1 Adet');
    const physical=host.querySelector<HTMLInputElement>('input[type=checkbox]')!;
    await act(async()=>physical.click());
    await click('Hayır veya emin değilim');
    expect(host.querySelector('input[type=checkbox]')).toBeNull();
    expect(host.textContent).toContain('Teslim kaydı oluşmaz');
    expect(host.querySelectorAll('[data-outcome-submit]')).toHaveLength(1);
    const result=host.querySelector<HTMLSelectElement>('[data-outcome-fields] select')!;
    expect(result.value).toBe('UNKNOWN');
    await act(async()=>{
      result.value='PARTIAL';
      result.dispatchEvent(new Event('change',{bubbles:true}));
    });
    const area=host.querySelector('textarea')!;
    await act(async()=>{
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(area,'Ürün eksik');
      area.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await click('Açıklamayı yöneticiye gönder');
    const body=JSON.parse(String(fetch.mock.calls[1][1].body));
    expect(body.action).toBe('REPORT_NOT_DELIVERED');
    expect(body.deliveryResult).toBe('PARTIAL');
    expect(body).not.toHaveProperty('physicalDelivery');
    expect(body).not.toHaveProperty('lines');
  });
  it('does not duplicate a shipment or round its original wire quantity on rapid submissions', async()=>{
    const {fetch}=await render({...base, actions:['APPLY','WITHDRAW'],phase:'AWAITING_STAFF'});
    await click('Evet, tamamını teslim ettim');
    const field=host.querySelector<HTMLInputElement>('input[type="datetime-local"]')!;
    const note=host.querySelector('textarea')!;
    await act(async()=>{
      host.querySelector<HTMLInputElement>('input[type=checkbox]')!.click();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(field,'2026-12-07T08:45');
      field.dispatchEvent(new Event('input',{bubbles:true}));
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(note,'Ürün teslim edildi.');
      note.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await act(async()=>{
      const send=host.querySelector<HTMLButtonElement>('[data-outcome-submit]')!;
      send.click();
      send.click();
    });
    const posts=fetch.mock.calls.filter(([,init])=>init?.method==='POST');
    expect(posts).toHaveLength(1);
    expect(JSON.parse(String(posts[0][1].body))).toMatchObject({action:'APPLY',physicalDelivery:true,
      lines:[{id:'line',quantity:'1.000'}]});
  });
  it('keeps an existing visit separate from a mandatory follow-up',async()=>{
    await render({...base,kind:'PRIOR_CYCLE',actions:['CONFIRM'],items:[],independentTitle:'Yeni cihaz incelemesi'},
      {...job,type:'SALES_MEETING'});
    await click('Sonuç girişi için personele gönder');
    expect(host.querySelectorAll('input[type=radio]:disabled')).toHaveLength(2);
    expect(host.textContent).toContain('Yeni cihaz incelemesi');
    expect(host.querySelector('[data-outcome-fields] input:checked')).toBeNull();
  });
  it('leaves the next appointment undecided until management makes a deliberate choice',async()=>{
    const {fetch}=await render({...base,kind:'PRIOR_CYCLE',actions:['CONFIRM'],items:[]},{...job,type:'SALES_MEETING'});
    await click('Sonuç girişi için personele gönder');
    expect(host.querySelectorAll('[data-outcome-fields] input[type=radio]')).toHaveLength(3);
    expect(host.querySelector('[data-outcome-fields] input:checked')).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});


it('clears the held slot on a failed read, a missing review, or a disabled reader', async () => {
  const onHold = vi.fn();
  const read = vi.fn();
  vi.stubGlobal('fetch',read);
  async function show(id:string, enabled=true) {
    await act(async()=>root.render(<Harness job={{...job,id,outcomeReader:enabled}} disabled={false}
      onHold={onHold} setBusy={vi.fn()} onCommitted={vi.fn()} onUnknown={vi.fn()}/>));
  }
  for (const status of [404,503,0]) {
    read.mockResolvedValueOnce(Response.json({...base,actions:[],plan:'FOLLOW_UP_HOLD'}));
    await show('held-'+status);
    expect(onHold).toHaveBeenLastCalledWith(3);
    if(status) read.mockResolvedValueOnce(Response.json({code:'UNAVAILABLE',message:'Yok'},{status}));
    await show('next-'+status,!!status);
    expect(onHold).toHaveBeenLastCalledWith(null);
  }
});

it.each([401,403,404])('drops the open review and selection after access changes (%i)',async status=>{
  const read=vi.fn();
  vi.stubGlobal('fetch',read);
  const show=()=>act(async()=>root.render(<Harness job={job} disabled={false}
    onHold={vi.fn()} setBusy={vi.fn()} onCommitted={vi.fn()} onUnknown={vi.fn()}/>));
  read.mockResolvedValueOnce(Response.json(base));
  await show();
  await click('Teslimat sonucunu personelden iste');
  expect(host.querySelector('textarea')).toBeTruthy();
  read.mockResolvedValueOnce(Response.json({code:'UNAVAILABLE',message:'Yok'},{status}));
  await show();
  expect(host.querySelector('textarea, [data-outcome-choice]')).toBeNull();
  expect(host.textContent).not.toContain('Görevli');
  read.mockResolvedValueOnce(Response.json(base));
  await show();
  expect(host.querySelector('textarea')).toBeNull();
  expect(host.textContent).toContain('Teslimat sonucunu personelden iste');
});

describe('Staff outcome reply revalidation', () => {
  const request = {
    ...base, reviewId: 'open', reviewVersion: 1, phase: 'AWAITING_STAFF',
    actions: ['APPLY', 'REPORT_NOT_DELIVERED'],
  };
  const refresh = () => act(async () => { window.dispatchEvent(new Event('focus')); });
  const send = () => host.querySelector<HTMLButtonElement>('[data-outcome-submit]')!;
  const area = () => host.querySelector('textarea')!;
  const retry = () => Array.from(host.querySelectorAll('button')).find(b => b.textContent === 'Tekrar dene')!;

  const preview = () => host.querySelector('[data-outcome-fields] h3');
  const closed = () => host.querySelector('[role=status]');
  async function openReply(meeting = false, onReloadJob?: () => Promise<void>) {
    const view = meeting
      ? { ...request, kind: 'NEVER_ACCEPTED', actions: ['DECLARE', 'REPORT_NOT_DELIVERED'], items: [] }
      : request;
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => Response.json(view));
    vi.stubGlobal('fetch', fetch);
    await act(async () => root.render(
      <RealtimeProvider>
        <Harness onReloadJob={onReloadJob} job={meeting ? { ...job, type: 'SALES_MEETING' } : job} disabled={false}
          setBusy={vi.fn()} onCommitted={vi.fn()} onUnknown={vi.fn()} />
      </RealtimeProvider>,
    ));
    await click(meeting ? 'Görüşmeyi bildir' : 'Hayır veya emin değilim');
    await act(async () => {
      const select = host.querySelector('select')!;
      select.value = meeting ? 'IN_PERSON' : 'PARTIAL';
      select.dispatchEvent(new Event('change', { bubbles: true }));
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(area(), 'Taslak');
      area().dispatchEvent(new Event('input', { bubbles: true }));
    });
    return fetch;
  }

  it.each([
    ['PRODUCT_DELIVERY', 'REPORT_NOT_DELIVERED'],
    ['SALES_MEETING', 'APPLY'],
    ['SALES_MEETING', 'REPORT_NOT_DELIVERED'],
  ] as const)('protects a reason-only %s reply for %s until cleared or cancelled', async (type, action) => {
    const view = type === 'PRODUCT_DELIVERY' ? request : {
      ...request, kind: 'CURRENT_CYCLE', lastAction: 'CONFIRM', actual: '2026-12-07T08:45:00Z', items: [],
    };
    await render(view, { ...job, type });
    await act(async () => host.querySelector<HTMLInputElement>(`[data-outcome-choice="${action}"]`)!.click());
    const protectedDraft = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
    const enterReason = async (value: string) => act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(area(), value);
      area().dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(protectedDraft()).toBe(false);
    await enterReason('   ');
    expect(protectedDraft()).toBe(false);
    await enterReason('Taslak');
    expect(protectedDraft()).toBe(true);
    await enterReason('');
    expect(protectedDraft()).toBe(false);
    await enterReason('Kapalıydı');
    expect(protectedDraft()).toBe(true);
    await click('Vazgeç');
    expect(protectedDraft()).toBe(false);
  });

  it('keeps the partial answer, blocks writes through retry and sends only on explicit confirmation', async () => {
    const fetch = await openReply();
    const posts = () => fetch.mock.calls.filter(([, init]) => init.method === 'POST');
    area().focus();
    fetch.mockResolvedValueOnce(Response.json({}, { status: 503 }));
    await refresh();
    expect(document.activeElement).toBe(area());
    expect(host.querySelector('[role=alert]')?.textContent).toContain('Taslağınız');
    expect(send().getAttribute('aria-disabled')).toBe('true');
    await act(async () => send().click());
    let resolve!: (response: Response) => void;
    fetch.mockReturnValueOnce(new Promise<Response>(done => { resolve = done; }));
    retry().focus();
    await click('Tekrar dene');
    expect(document.activeElement).toBe(preview());
    expect(send().getAttribute('aria-disabled')).toBe('true');
    await act(async () => send().click());
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(fetch.mock.calls[2][0]).toBe(fetch.mock.calls[0][0]);
    expect(fetch.mock.calls[2][1].method ?? 'GET').toBe('GET');
    expect(posts()).toHaveLength(0);
    await act(async () => resolve(Response.json(request)));
    expect(document.activeElement).toBe(preview());
    expect(area().value).toBe('Taslak');
    expect(host.querySelector('select')!.value).toBe('PARTIAL');
    expect(send().hasAttribute('aria-disabled')).toBe(false);
    expect(posts()).toHaveLength(0);
    await act(async () => send().click());
    expect(posts()).toHaveLength(1);
    expect(closed()).toBeNull();
    expect(JSON.parse(String(posts()[0][1].body))).toMatchObject({
      action: 'REPORT_NOT_DELIVERED', deliveryResult: 'PARTIAL', reason: 'Taslak',
    });
  });

  it.each(['Enter', ' '])('blocks held key %j across verification and permits a fresh press', async key => {
    const fetch = await openReply();
    const keydown = (repeat: boolean) => send().dispatchEvent(new KeyboardEvent('keydown', {
      key, repeat, bubbles: true, cancelable: true,
    }));
    let resolve!: (response: Response) => void;
    fetch.mockReturnValueOnce(new Promise<Response>(done => { resolve = done; }));
    send().focus();
    await refresh();
    expect(keydown(false)).toBe(false);
    await act(async () => resolve(Response.json(request)));
    expect(document.activeElement).toBe(send());
    expect(keydown(true)).toBe(false);
    expect(keydown(false)).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each([{ actions: [] }, { actions: request.actions }])('announces closure from a focused choice (%j)', async ({ actions }) => {
    const fetch = await openReply();
    host.querySelector<HTMLInputElement>('[data-outcome-choice]:checked')!.focus();
    fetch.mockResolvedValueOnce(Response.json({ ...request, reviewVersion: 2, actions }));
    await refresh();
    expect(closed()?.textContent).toContain('Önceki yanıt formu kapatıldı');
    expect(document.activeElement).toBe(closed());
  });

  it('moves a disabled radio to retry and keeps a neutral target when cancel is followed by refresh', async () => {
    const fetch = await openReply();
    host.querySelector<HTMLInputElement>('[data-outcome-choice]:checked')!.focus();
    fetch.mockResolvedValueOnce(Response.json({}, { status: 503 }));
    await refresh();
    expect(document.activeElement).toBe(retry());
    expect(area().value).toBe('Taslak');
    await click('Vazgeç');
    expect(document.activeElement?.textContent).toBe('Sonuç seçeneklerini yeniden yükle');
    await refresh();
    expect(document.activeElement).toBe(closed());
    expect(closed()?.textContent).toContain('Yanıt gönderilmedi');
  });

  it('keeps focus on cancellation when a delayed read removes all choices', async () => {
    const fetch = await openReply();
    let resolve!: (response: Response) => void;
    fetch.mockReturnValueOnce(new Promise<Response>(done => { resolve = done; }));
    await refresh();
    host.querySelector<HTMLButtonElement>('[data-outcome-fields] .form-actions .secondary-button')!.focus();
    await click('Vazgeç');
    expect(document.activeElement).toBe(closed());
    await act(async () => resolve(Response.json({ ...request, actions: [], reviewId: null, phase: null })));
    expect(document.activeElement).toBe(closed());
    expect(closed()?.textContent).toContain('Yanıt gönderilmedi');
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each([403, 200])('announces closure from the selected radio after %i', async status => {
    const fetch = await openReply();
    host.querySelector<HTMLInputElement>('[data-outcome-choice]:checked')!.focus();
    fetch.mockResolvedValueOnce(Response.json({ ...request, proof: 'b'.repeat(64) }, { status }));
    await refresh();
    expect(area()).toBeNull();
    expect(document.activeElement).toBe(closed());
  });

  it('keeps focus available when canceling during a card reload', async () => {
    const reload = vi.fn(async () => {});
    const fetch = await openReply(false, reload);
    fetch.mockResolvedValueOnce(Response.json({ ...request, jobVersion: job.version + 1 }));
    await refresh();
    const pending = (value: boolean) => act(async () => root.render(
      <RealtimeProvider>
        <Harness job={job} disabled={false} jobReloadPending={value} onReloadJob={reload}
          setBusy={vi.fn()} onCommitted={vi.fn()} onUnknown={vi.fn()} />
      </RealtimeProvider>,
    ));
    await pending(true);
    await click('Vazgeç');
    expect(document.activeElement?.textContent).toBe('İş kartı yenileniyor…');
    await pending(false);
    expect(document.activeElement?.textContent).toBe('İş kartını yenile');
    expect(document.activeElement?.tagName).toBe('BUTTON');
  });

  it('keeps the physical delivery confirmation and actual time through a failed refresh', async () => {
    const fetch = await openReply();
    await click('Evet, tamamını teslim ettim');
    const time = () => host.querySelector<HTMLInputElement>('input[type=datetime-local]')!;
    const physical = () => host.querySelector<HTMLInputElement>('input[type=checkbox]')!;
    await act(async () => {
      physical().click();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(time(), '2026-12-07T08:45');
      time().dispatchEvent(new Event('input', { bubbles: true }));
    });
    fetch.mockResolvedValueOnce(Response.json({}, { status: 503 }));
    await refresh();
    expect(physical().checked).toBe(true);
    await click('Tekrar dene');
    expect(physical().checked).toBe(true);
    expect(time().value).toBe('2026-12-07T08:45');
    expect(fetch.mock.calls.every(([, init]) => !init.method || init.method === 'GET')).toBe(true);
  });

  it('preserves meeting fields and keyboard focus across network failure and automatic recovery', async () => {
    const fetch = await openReply(true);
    send().focus();
    fetch.mockRejectedValueOnce(new TypeError('offline'));
    await refresh();
    expect(document.activeElement).toBe(send());
    expect(send().getAttribute('aria-disabled')).toBe('true');
    await refresh();
    expect(document.activeElement).toBe(send());
    expect(host.querySelector('select')!.value).toBe('IN_PERSON');
    expect(area().value).toBe('Taslak');
    expect(host.textContent).not.toContain('Tekrar dene');
  });

  it('focuses the available reload action after canceling a failed reply', async () => {
    const fetch = await openReply();
    fetch.mockResolvedValueOnce(Response.json({}, { status: 503 }));
    await refresh();
    await click('Vazgeç');
    expect(area()).toBeNull();
    expect(document.activeElement?.textContent).toBe('Sonuç seçeneklerini yeniden yükle');
    expect(document.activeElement?.tagName).toBe('BUTTON');
  });

  it('recovers keyboard focus on a neutral heading even when the read is automatic', async () => {
    const fetch = await openReply();
    fetch.mockResolvedValueOnce(Response.json({}, { status: 500 }));
    await refresh();
    retry().focus();
    await refresh();
    expect(document.activeElement).toBe(preview());
    expect(send().hasAttribute('aria-disabled')).toBe(false);
  });

  it('requires the canonical card after a newer version, even across a second failed read', async () => {
    const reload = vi.fn(async () => {});
    const fetch = await openReply(false, reload);
    fetch.mockResolvedValueOnce(Response.json({}, { status: 500 }));
    await refresh();
    const newer = { ...request, jobVersion: job.version + 1 };
    fetch.mockResolvedValueOnce(Response.json(newer));
    await click('Tekrar dene');
    expect(retry()).toBeUndefined();
    expect(host.textContent).toContain('bu taslak kapanacak');
    expect(area().value).toBe('Taslak');
    await click('İş kartını yenile');
    expect(reload).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(3);
    fetch.mockResolvedValueOnce(Response.json({}, { status: 503 }));
    await refresh();
    await refresh(); // A late read matching the old version cannot unlock the form.
    expect(send().getAttribute('aria-disabled')).toBe('true');
    await act(async () => send().click());
    expect(fetch).toHaveBeenCalledTimes(5);
    await click('İş kartını yenile');
    expect(reload).toHaveBeenCalledTimes(2);
    area().focus();
    fetch.mockResolvedValueOnce(Response.json(newer));
    await act(async () => root.render(
      <RealtimeProvider>
        <Harness job={{ ...job, version: newer.jobVersion }} disabled={false} onReloadJob={reload}
          setBusy={vi.fn()} onCommitted={vi.fn()} onUnknown={vi.fn()} />
      </RealtimeProvider>,
    ));
    expect(area()).toBeNull();
    expect(closed()?.textContent).toContain('İş kartı güncellendi');
    expect(document.activeElement).toBe(closed());
    await click('Hayır veya emin değilim');
    expect(area().value).toBe('');
    expect(closed()).toBeNull();
  });

  it('also reloads the card for a newer version in the inline manager panel without a staff draft', async () => {
    const reload = vi.fn(async () => {});
    const fetch = vi.fn(async () => Response.json({ ...base, jobVersion: job.version + 1, actions: [] }));
    vi.stubGlobal('fetch', fetch);
    await act(async () => root.render(
      <Harness job={{ ...job, status: 'ACCEPTED' }} disabled={false} onReloadJob={reload}
        setBusy={vi.fn()} onCommitted={vi.fn()} onUnknown={vi.fn()} />,
    ));
    await click('İş kartını yenile');
    expect(reload).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(area()).toBeNull();
  });

  it('does not steal focus when a background review change closes the form', async () => {
    const fetch = await openReply();
    const outside = document.createElement('button');
    host.appendChild(outside);
    outside.focus();
    fetch.mockResolvedValueOnce(Response.json({ ...request, actions: [], reviewId: null, phase: null }));
    await refresh();
    expect(closed()?.textContent).toContain('Önceki yanıt formu kapatıldı');
    expect(document.activeElement).toBe(outside);
  });

  it.each([401, 403, 404])('discards the draft on access loss (%i) during retry', async status => {
    const fetch = await openReply();
    fetch.mockResolvedValueOnce(Response.json({}, { status: 503 }));
    await refresh();
    fetch.mockResolvedValueOnce(Response.json({}, { status }));
    await click('Tekrar dene');
    expect(area()).toBeNull();
    await refresh();
    expect(area()).toBeNull();
    await click('Hayır veya emin değilim');
    expect(area().value).toBe('');
  });

  it.each([{ reviewId: 'other' }, { reviewVersion: 2 }, { proof: 'b'.repeat(64) }, { actions: ['WITHDRAW'] }])(
    'does not retain the old editor after a changed review %j', async change => {
      const fetch = await openReply();
      fetch.mockResolvedValueOnce(Response.json({}, { status: 503 }));
      await refresh();
      fetch.mockResolvedValueOnce(Response.json({ ...request, ...change }));
      retry().focus();
      await click('Tekrar dene');
      expect(area()).toBeNull();
      expect(send()).toBeNull();
      expect(closed()?.textContent).toContain('Önceki yanıt formu kapatıldı');
      expect(document.activeElement).toBe(closed());
      await refresh();
      expect(area()).toBeNull();
    },
  );
});
