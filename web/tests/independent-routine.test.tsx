/** @vitest-environment jsdom */
import { act, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CustomerDetailScreen } from '../src/CustomerDetail';
import type { CurrentUser } from '../src/services/api';
import { IndependentRoutine } from '../src/jobs/IndependentRoutine';
import { localDateTimeToIso } from '../src/jobs/scheduling';
import { stubMatchMedia } from './helpers/match-media';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
type Props = ComponentProps<typeof IndependentRoutine>;
const uuid = (n: number) => 'ab4c8fd3-1df0-4341-82ab-' + String(n).padStart(12, '0');
const org = uuid(1);
const manager: Props['user'] = { id: uuid(2), organizationId: org, isActive: true, role: 'MANAGER' };
const person = { ...manager, id: uuid(3), role: 'STAFF' as const, name: 'Ayşe' };
const customer: Props['customer'] = { id: uuid(4), name: 'Klinik', status: 'active', organizationId: org };
const plan = { organizationId: org, customerId: customer.id, id: uuid(5), version: 5, type: 'SALES_MEETING',
  title: 'Kontrol görüşmesi', purpose: 'Klinik eğitimi', status: 'ACCEPTED', assignedTo: person.id,
  scheduledAt: '2099-04-04T07:00:00Z', scheduledEndsAt: '2099-04-04T08:00:00Z',
  source: 'ACTIVE_MEMBER', visitCycle: { id: uuid(6), version: 3 } };
const review = { routineStartVersion: 2, reviewId: 'a'.repeat(64), plans: [plan], hasLegacyHistory: true };
const endpoint = '/api/job-cards/customers/' + customer.id + '/routine-start';
const api = vi.fn();
const created = vi.fn();
const inputTime = '2099-05-04T11:00';
const success = (body: string, extra = {}) => Response.json({ ...JSON.parse(body), actorId: manager.id,
  customerId: customer.id, source: 'ROUTINE_ROOT', jobCardId: uuid(7), ...extra });
const failure = (status: number, code = 'VERSION_CONFLICT') => Response.json({ code, error: 'Planı inceleyin.' }, { status });
let host: HTMLDivElement, root: Root;
const element = <T extends HTMLElement = HTMLInputElement>(selector: string) => host.querySelector<T>(selector)!;
const click = async (selector: string) => act(async () => element(selector).click());
const submit = async () => act(async () => element<HTMLFormElement>('form').requestSubmit());
const posts = () => api.mock.calls.filter(([, init]) => init.method === 'POST').map(([, init]) => JSON.parse(init.body));
async function show(overrides: Partial<Props> = {}) {
  await act(async () => root.render(<MemoryRouter><IndependentRoutine customer={customer} user={manager}
    staff={[person, { ...person, id: uuid(9), isActive: false }]} onCreated={created} {...overrides} /></MemoryRouter>));
}
async function change(selector: string, value: string) {
  const node = element(selector);
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), 'value')!.set!.call(node, value);
    node.dispatchEvent(new Event(node.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
}
async function open(overrides: Partial<Props> = {}) {
  await show(overrides);
  await click('button');
}
async function fill() {
  await change('input:not([type])', '  Yeni   cihaz  ');
  await change('select', person.id);
  await change('#routine-time', inputTime);
}

describe('Independent customer routine', () => {
  beforeEach(() => {
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    created.mockReset();
    api.mockReset().mockImplementation(async (_, init) => init.method === 'POST' ? success(init.body) : Response.json(review));
    stubMatchMedia();
    vi.stubGlobal('fetch', api);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  it('explains an uncertain link once on the affected plan', async () => {
    api.mockImplementation(async () => Response.json({ ...review, plans: [plan, { ...plan, id: uuid(22), source: 'UNKNOWN_LEGACY', visitCycle: null }] }));
    await open();
    const row = (id: string) => host.querySelector('a[href="/jobs/' + id + '"]')!.closest('li')!;
    expect(row(uuid(22)).textContent).toContain('Rutin bağlantısı belirsiz');
    expect(row(plan.id).textContent).not.toContain('Rutin bağlantısı belirsiz');
    expect(host.textContent?.match(/rutin bağlantısı belirsiz/gi)).toHaveLength(1);
  });

  it('does not discover or write as staff, inactive actors or invalid customer scopes', async () => {
    await show({ user: person });
    await show({ user: { ...manager, isActive: false } });
    await show({ customer: { ...customer, status: 'inactive' } });
    await show({ customer: { ...customer, organizationId: uuid(11) } });
    expect(api).not.toHaveBeenCalled();
    expect(host.textContent).toBe('');
  });

  it.each([401, 403, 404])('does not advertise an unavailable route (%i)', async status => {
    api.mockResolvedValueOnce(failure(status));
    await show();
    expect(host.textContent).toBe('');
  });

  it.each([{ ...plan, organizationId: uuid(11) }, { ...plan, customerId: uuid(11) },
    { ...plan, source: 'NON_ROUTINE' }, { ...plan, visitCycle: null }, { ...plan, scheduledAt: 'bad' },
    { ...plan, version: 0 }])('fails closed on inconsistent plan %#', async bad => {
    api.mockResolvedValueOnce(Response.json({ ...review, plans: [bad] }));
    await show();
    expect(host.textContent).toContain('doğrulanamadı');
    expect(element('form')).toBeNull();
    await click('button');
    expect(host.textContent).toContain('Planları incele');
  });

  const active = { ...plan, engagementKind: 'FOLLOW_UP' };
  const other = { ...active, id: uuid(10), purpose: 'Farklı ihtiyaç', visitCycle: { id: uuid(11), version: 2 } };
  const follow = (row: typeof active) => ({ ...row, assigneeName: person.name,
    nextStep: 'REVIEW_EARLIER_TIME', followUpInstructions: 'İmplant' });
  function discovery(reply: () => Response) {
    api.mockImplementation(async (url, init) => {
      if (url.includes('/follow-up-plans?')) return reply();
      if (url === endpoint && init.method !== 'POST') return Response.json({ ...review, plans: [other, active] });
      throw new Error('Unexpected request');
    });
  }
  const page = (enabled = true, second = follow(active)) => Response.json({
    items: [{ ...follow(other), nextStep: 'OPEN_JOB' }, second], total: 2, limit: 6, offset: 0,
  }, { headers: enabled ? { 'x-bring-forward-enabled': 'true' } : {} });
  const move = 'button[aria-label^="Bu takibi öne al"]';

  it('moves the selected ACTIVE_MEMBER with the exact cycle, warns before resetting acceptance and retries once', async () => {
    discovery(() => page());
    await open();
    expect(host.querySelectorAll(move)).toHaveLength(1);
    expect(host.textContent).toContain(other.purpose);
    expect(host.textContent).toContain('Yeni ziyaret oluştur');
    expect(element('#routine-purpose')).toBeNull();
    await click(move);
    expect(host.textContent).toContain('işi yeniden kabul etmeli');
    await change('#earlier-follow-up', '2099-03-01T11:00');
    api.mockRejectedValueOnce(new Error('lost'));
    await submit();
    expect(host.textContent).toContain('Aynı işlemi tekrar dene');
    expect(host.textContent).toContain('Takibin öne alınıp alınmadığını doğrulayamadık.');
    const [body] = posts();
    expect(body).toMatchObject({ customerId: customer.id, expectedVersion: active.version, expectedVisitCycle: active.visitCycle });
    expect(api.mock.calls.at(-1)![0]).toBe('/api/job-cards/' + active.id + '/bring-forward');
    api.mockResolvedValueOnce(Response.json({ jobCardId: active.id, jobCardVersion: active.version + 1,
      visitCycle: active.visitCycle, previousScheduledAt: active.scheduledAt, previousScheduledEndsAt: active.scheduledEndsAt,
      scheduledAt: body.scheduledAt, scheduledEndsAt: new Date(Date.parse(body.scheduledAt) + 3600000).toISOString() }));
    await submit();
    expect(posts()).toEqual([body, body]);
    expect(created).toHaveBeenCalledOnce();
    expect(host.textContent).toContain('Takip öne alındı');
  });

  it('offers existing plans when only the controlled follow-up reader is installed', async () => {
    api.mockImplementation(async url => url === endpoint ? failure(404, 'NOT_FOUND') : page());
    await show();
    expect(element(move)).toBeTruthy();
    expect(element('#routine-purpose')).toBeNull();
    expect(host.textContent).not.toContain('Ayrı iş oluştur');
    expect(posts()).toEqual([]);
  });

  it('keeps a replay tied to the original assignee when the roster changes', async () => {
    await open();
    await fill();
    api.mockRejectedValueOnce(new Error('offline'));
    await submit();
    await show({ staff: [{ ...person, id: uuid(14), name: 'Bora' }] });
    await submit();
    expect(posts()[1]).toEqual(posts()[0]);
    expect(host.textContent).toContain('İlk sorumlu · Sorumlu bilgisi görüntülenemiyor');
    expect(host.textContent).not.toContain('Bora');
    expect(host.textContent).not.toContain(person.id);
  });

  it('never offers a move without the server capability', async () => {
    discovery(() => page(false));
    await open();
    expect(element(move)).toBeNull();
    expect(api.mock.calls.some(([url]) => url.includes('/follow-up-plans?'))).toBe(true);
    expect(element('#routine-purpose')).toBeTruthy();
  });

  it('shows verified next steps only for nonmovable follow-ups', async () => {
    discovery(() => page());
    await open();
    const rows = host.querySelectorAll('li');
    expect(rows[0].textContent).toContain('İş kartından devam edin.');
    expect(rows[0].querySelector(move)).toBeNull();
    expect(rows[1].textContent).not.toContain('Bu plan yalnızca görüntülenebilir.');
    expect(rows[1].querySelector(move)).toBeTruthy();
  });

  it('masks the review on explicit customer denial from discovery', async () => {
    discovery(() => failure(404, 'CUSTOMER_NOT_FOUND'));
    await open();
    expect(host.textContent).toContain('artık erişilemiyor');
    expect(host.textContent).not.toContain(other.purpose);
    expect(element('form')).toBeNull();
    expect(element(move)).toBeNull();
    expect(posts()).toEqual([]);
  });

  it('retains independent planning on a generic missing route response', async () => {
    discovery(() => failure(404, 'REQUEST_FAILED'));
    await open();
    expect(host.textContent).toContain(other.purpose);
    expect(element('#routine-purpose')).toBeTruthy();
    expect(element(move)).toBeNull();
  });

  it.each([404, 429, 503])('keeps verified plans and independent creation when discovery returns %i', async status => {
    discovery(() => failure(status, status === 404 ? 'NOT_FOUND' : 'TEMPORARILY_UNAVAILABLE'));
    await open();
    expect(host.textContent).toContain(other.purpose);
    expect(host.textContent).toContain('Öne alınabilecek takipler doğrulanamadı');
    expect(element(move)).toBeNull();
    await fill();
    api.mockImplementationOnce(async (_, init) => success(init.body));
    await submit();
    expect(posts()).toHaveLength(1);
    expect(created).toHaveBeenCalledOnce();
  });

  it('masks plans if primary access is lost on expansion', async () => {
    api.mockResolvedValueOnce(Response.json(review)).mockResolvedValueOnce(failure(403));
    await open();
    expect(host.textContent).toContain('artık erişilemiyor');
    expect(host.textContent).not.toContain(plan.purpose);
    expect(element('form')).toBeNull();
  });

  it.each([true, false])('shows closed legacy uncertainty only when reported (%s)', async hasLegacyHistory => {
    api.mockImplementation(async () => Response.json({ ...review, plans: [], hasLegacyHistory }));
    await open();
    expect(element('#routine-purpose')).toBeTruthy();
    expect(host.textContent?.includes('Bazı eski görüşmelerin rutin bağlantısı belirsiz.')).toBe(hasLegacyHistory);
  });

  it('preserves an independent draft on retry after a network failure', async () => {
    discovery(() => { throw new TypeError('offline'); });
    await open();
    await fill();
    discovery(() => page());
    await click('button.secondary-button');
    expect(element('#routine-purpose').value.trim()).toBe('Yeni   cihaz');
    expect(element('#routine-assignedTo').value).toBe(person.id);
    expect(element('#routine-time').value).toBe(inputTime);
    expect(host.textContent).not.toContain('Öne alınabilecek takipler doğrulanamadı');
    expect(posts()).toEqual([]);
  });

  it.each(['duplicate', 'stale card', 'stale cycle'])('blocks moves on %s without losing the primary review', async kind => {
    discovery(() => page(true, kind === 'duplicate' ? follow(other) : { ...follow(active),
      ...(kind === 'stale card' ? { version: 6 } : { visitCycle: { ...active.visitCycle, version: 4 } }) }));
    await open();
    expect(host.textContent).toContain('doğrulanamadı');
    expect(element('#routine-purpose')).toBeTruthy();
    expect(element(move)).toBeNull();
    expect(posts()).toEqual([]);
  });

  it.each([undefined, 1, '2', 3])('keeps planning read-only without explicit V2 support (%s)', async version => {
    api.mockImplementation(async () => Response.json({ ...review, routineStartVersion: version }));
    await open();
    expect(host.textContent).toContain(plan.purpose);
    expect(element('form')).toBeNull();
    expect(posts()).toEqual([]);
  });

  it('plans a first visit without an empty review step or a technical attestation', async () => {
    api.mockImplementation(async (_, init) => init.method === 'POST' ? success(init.body)
      : Response.json({ ...review, hasLegacyHistory: false, plans: [] }));
    await show();
    expect(host.textContent).toContain('Yeni ziyaret oluştur');
    await click('button');
    expect(host.textContent).not.toContain('Mevcut görüşme planları korunacak.');
    expect(element('textarea, input[type=checkbox]')).toBeNull();
    await change('#routine-purpose', 'Eğitim');
    await change('#routine-assignedTo', person.id);
    await change('#routine-time', inputTime);
    await submit();
    expect(posts()).toEqual([{ commandVersion: 2, purpose: 'Eğitim', reviewId: review.reviewId,
      clientActionId: expect.any(String), assignedTo: person.id, scheduledAt: localDateTimeToIso(inputTime) }]);
  });

  it('shows the current review and validates scope, person, time and capability before one exact POST', async () => {
    await open();
    expect(api.mock.calls[0]).toEqual([endpoint, expect.objectContaining({ cache: 'no-store', signal: expect.anything() })]);
    expect(document.activeElement).toBe(element('h2'));
    expect(host.textContent).toContain(plan.purpose);
    expect(host.textContent).not.toContain(plan.visitCycle.id);
    expect(host.textContent).toContain('Mevcut görüşme planları korunacak.');
    expect(element('textarea, input[type=checkbox]')).toBeNull();
    expect(host.textContent).toContain('eski görüşmelerin');
    expect(element('a').getAttribute('href')).toBe('/jobs/' + plan.id);
    expect(host.querySelectorAll('option')).toHaveLength(2);
    await submit();
    expect(element('input').getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(element('#routine-purpose'));
    await fill();
    await change('#routine-time', '2000-04-01T08:00');
    await submit();
    expect(host.textContent).toContain('gelecekte');
    await change('#routine-time', inputTime);
    await act(async () => { const form = element<HTMLFormElement>('form'); form.requestSubmit(); form.requestSubmit(); });
    expect(posts()).toEqual([{ purpose: 'Yeni cihaz', commandVersion: 2, reviewId: review.reviewId,
      clientActionId: expect.any(String), assignedTo: person.id, scheduledAt: localDateTimeToIso(inputTime) }]);
    expect(created).toHaveBeenCalledTimes(1);
    expect(element('a').getAttribute('href')).toBe('/jobs/' + uuid(7));
  });

  it.each(['VERSION_CONFLICT', 'ROUTINE_START_PAUSED', 'ROUTINE_PLAN_BUSY', 'CALENDAR_CONFLICT', 'CUSTOMER_VISIT_DUPLICATE'])('requires refresh and a fresh action for %s', async code => {
    await open();
    await fill();
    const rejection = code === 'ROUTINE_START_PAUSED' || code === 'ROUTINE_PLAN_BUSY'
      ? Response.json({ code: 'VERSION_CONFLICT', error: 'Planlama durduruldu.', details: { reason: code } }, { status: 409 })
      : failure(409, code);
    api.mockResolvedValueOnce(rejection).mockResolvedValueOnce(failure(503))
      .mockResolvedValueOnce(Response.json({ ...review, plans: [], reviewId: 'b'.repeat(64) }));
    await submit();
    await submit();
    expect(posts()).toHaveLength(1);
    await click('.primary-button');
    expect(element('form')).toBeNull();
    await click('button');
    expect(element('#routine-purpose').value.trim()).toBe('Yeni   cihaz');
    expect(element('#routine-time').value).toBe(inputTime);
    expect(posts()).toHaveLength(1);
    await submit();
    const [first, second] = posts();
    expect(second.clientActionId).not.toBe(first.clientActionId);
    expect(second).toEqual({ ...first, reviewId: 'b'.repeat(64), clientActionId: second.clientActionId });
  });

  it.each(['offline', '503', 'processing', 'actorId', 'reviewId', 'purpose', 'scheduledAt', 'assignedTo',
    'commandVersion', 'reason', 'confirmIndependent', 'clientActionId', 'customerId', 'source', 'jobCardId', 'existing card'])('freezes request for %s', async kind => {
    await open();
    await fill();
    api.mockImplementationOnce(async (_, init) => {
      if (kind === 'offline') throw new Error('offline');
      if (kind === '503') return failure(503);
      if (kind === 'processing') return failure(409, 'ACTION_IN_PROGRESS');
      return success(init.body, kind === 'existing card' ? { jobCardId: plan.id } : { [kind]: 'wrong' });
    });
    await submit();
    expect(created).not.toHaveBeenCalled();
    expect(element<HTMLFieldSetElement>('fieldset').disabled).toBe(true);
    expect(host.textContent).toContain('Aynı işlemi tekrar dene');
    expect(host.textContent).toContain('Ziyaretin planlanıp planlanmadığını doğrulayamadık.');
    await submit();
    expect(api.mock.calls[2]).toEqual(api.mock.calls[3]);
    expect(created).toHaveBeenCalledTimes(1);
  });

  it.each([401, 403, 404])('removes the review and retained retry on %i', async status => {
    await open();
    await fill();
    api.mockResolvedValueOnce(failure(503)).mockResolvedValueOnce(failure(status));
    await submit();
    await submit();
    expect(host.textContent).toContain('artık erişilemiyor');
    expect(host.textContent).not.toContain(plan.title);
    expect(element('button')).toBeNull();
    expect(created).not.toHaveBeenCalled();
  });

  it('drops late reads, and drafts across customer and actor changes', async () => {
    let resolve!: (result: Response) => void;
    api.mockReturnValueOnce(new Promise<Response>(done => { resolve = done; }));
    await show();
    const other = { ...customer, id: uuid(10) };
    api.mockImplementation(async () => Response.json({ ...review, plans: [] }));
    await open({ customer: other });
    await act(async () => resolve(Response.json(review)));
    expect(host.textContent).not.toContain(plan.title);
    await fill();
    await open({ customer: other, user: { ...manager, id: uuid(11), role: 'ADMIN' } });
    expect(element('#routine-purpose').value).toBe('');
    expect(posts()).toEqual([]);
  });

  it('requires a new review when reopening after success and never automatically resubmits', async () => {
    await open();
    await fill();
    await submit();
    expect(host.textContent).toContain('İlk planlanan zaman');
    await click('button');
    api.mockResolvedValueOnce(failure(403));
    await click('button');
    expect(host.textContent).toContain('artık erişilemiyor');
    expect(posts()).toHaveLength(1);
    expect(element('a')).toBeNull();
  });

  it('does not refresh a different customer when a previous POST returns late', async () => {
    await open();
    await fill();
    let resolve!: (result: Response) => void;
    api.mockReturnValueOnce(new Promise<Response>(done => { resolve = done; }));
    await submit();
    await show({ customer: { ...customer, id: uuid(11) } });
    await act(async () => resolve(success(JSON.stringify(posts()[0]))));
    expect(created).not.toHaveBeenCalled();
    expect(host.textContent).not.toContain('İlk ziyaret planlandı');
  });
});

const realtime = vi.hoisted(() => ({ invalidate: () => {} }));
vi.mock('../src/realtime/RealtimeProvider', async importOriginal => ({
  ...await importOriginal<typeof import('../src/realtime/RealtimeProvider')>(),
  useRealtimeInvalidation: (_keys: string[], callback: () => void) => { realtime.invalidate = callback; },
}));

function deferred() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>(done => { resolve = done; });
  return { promise, resolve };
}

describe('Customer detail · independent routine session', () => {
  const visits = vi.fn();
  const customerRead = vi.fn(), customerSave = vi.fn(), staffRead = vi.fn(), planRead = vi.fn(), write = vi.fn(), resolve = vi.fn();
  const record = (version = 1) => Response.json({ ...customer, version, customerType: 'clinic',
    taxNumber: null, phone: null, email: null, city: null, district: null, address: null,
    assignedStaffUserId: person.id, assignedStaffName: person.name, primaryContact: null,
    contacts: [], hasOperationHistory: true, openJobCount: 1, completedJobCount: 0 });
  const roster = (...people: Props['staff']) => Response.json(people.map(user => ({
    id: user.id, user: { ...user, email: 'test@example.invalid', version: 1, mustChangePassword: false,
      lastLoginAt: null, createdAt: '2026-01-01', updatedAt: '2026-01-01' },
    title: null, phone: null, region: null, managerUserId: null, managerName: null, version: 1,
    counters: { open: 0, waitingApproval: 0, revisionRequested: 0, completedThisMonth: 0, overdue: 0 },
  })));
  const invalidate = async () => act(async () => realtime.invalidate());
  const send = async () => act(async () => element<HTMLFormElement>('.routine-start form').requestSubmit());
  const view = async (actor = manager) => act(async () => root.render(<MemoryRouter>
    <CustomerDetailScreen customerId={customer.id} user={actor as CurrentUser} />
  </MemoryRouter>));
  const panel = () => element('.routine-start');
  const link = () => element('.routine-start a[href="/jobs/' + uuid(7) + '"]');
  async function prepare() {
    await click('.routine-start > button');
    await change('#routine-purpose', 'Cihaz eğitimi');
    await change('#routine-assignedTo', person.id);
    await change('#routine-time', inputTime);
  }
  async function conflict() {
    await click('.customer-edit-disclosure summary');
    customerRead.mockResolvedValueOnce(record(2));
    await invalidate();
    expect(element('.conflict-actions button')).toBeTruthy();
  }
  beforeEach(async () => {
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    stubMatchMedia();
    visits.mockReset().mockImplementation(async () => failure(404, 'NOT_FOUND'));
    customerSave.mockReset();
    customerRead.mockReset().mockImplementation(async () => record());
    staffRead.mockReset().mockImplementation(async () => roster(person));
    planRead.mockReset().mockImplementation(async () => Response.json(review));
    resolve.mockReset();
    write.mockReset().mockImplementation(async body => success(body));
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (url === endpoint + '/resolve' && init.method === 'POST') return resolve(init.body);
      if (url === endpoint) return init.method === 'POST' ? write(init.body) : planRead();
      if (url === '/api/staff?status=active') return staffRead();
      if (url === '/api/customers/' + customer.id) return init.method === 'PATCH' ? customerSave() : customerRead();
      if (url.includes('/operational-summary?')) return Response.json({ latestInteraction: null, nextPlannedWork: null,
        pendingReview: { waitingApprovalCount: 0, revisionRequestedCount: 0 }, latestMeetingOutcome: null, followUp: null });
      if (url.includes('/visit-history?')) return visits();
      if (url.includes('/jobs?')) return Response.json({ items: [], limit: 20, offset: 0, total: 0 });
      throw new Error(url);
    });
    await view();
    await prepare();
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  it('refreshes visits with the customer and discards a late page after revocation', async () => {
    const stale = deferred();
    const visible = () => Response.json({ items: [{
      id: uuid(82), version: 1, title: 'Hassas ziyaret', status: 'COMPLETED', assignedTo: person.id,
      assigneeName: person.name, engagementKind: 'FOLLOW_UP', scheduledAt: null, scheduledEndsAt: null,
      source: 'NON_ROUTINE', cycle: null,
    }], total: 1, limit: 6, offset: 0 });
    visits.mockResolvedValueOnce(visible()).mockReturnValueOnce(stale.promise).mockResolvedValueOnce(failure(403));
    await invalidate();
    expect(host.textContent).toContain('Hassas ziyaret');
    await invalidate();
    expect(host.textContent).not.toContain('Hassas ziyaret');
    await invalidate();
    await act(async () => stale.resolve(visible()));
    expect(element('#visit-history-title')).toBeNull();
    expect(host.textContent).not.toContain('Hassas ziyaret');
    expect(element('#routine-purpose')).toBeTruthy();
  });

  it.each(['ROUTINE_START_PAUSED', 'ROUTINE_PLAN_BUSY', 'CALENDAR_CONFLICT'])('retains the original request on %s before the writer commits', async reason => {
    const refusal = reason === 'CALENDAR_CONFLICT' ? { code: reason, error: 'Takvim çakışması.' }
      : { code: 'VERSION_CONFLICT', error: 'Planlama durduruldu.', details: { reason } };
    write.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce(Response.json(refusal, { status: 409 }));
    await send();
    await send();
    expect(write.mock.calls[1]).toEqual(write.mock.calls[0]);
    expect(panel().textContent).toContain('Aynı işlemi tekrar dene');
    expect(element<HTMLFieldSetElement>('.routine-start fieldset').disabled).toBe(true);
    await send();
    expect(write).toHaveBeenCalledTimes(3);
    expect(write.mock.calls[2]).toEqual(write.mock.calls[0]);
    expect(link()).toBeTruthy();
  });

  it.each(['wrong key', 'unexpected card'])('does not unlock on an invalid resolution · %s', async fault => {
    write.mockRejectedValueOnce(new Error('offline'));
    await send();
    const command = JSON.parse(write.mock.calls[0][0]);
    const invalid = fault === 'wrong key' ? { clientActionId: uuid(70) } : { jobCardId: uuid(70) };
    resolve.mockResolvedValueOnce(Response.json({ ...command, ...invalid, actorId: manager.id,
      customerId: customer.id, source: 'ROUTINE_NOT_STARTED' }));
    await click('.routine-start button[data-resolve-routine]');
    expect(element<HTMLFieldSetElement>('.routine-start fieldset').disabled).toBe(true);
    expect(panel().textContent).toContain('Sonucu tekrar kontrol et');
    expect(write).toHaveBeenCalledTimes(1);
    expect(link()).toBeNull();
  });

  it.each(['created', 'closed', 'lost control response'])('resolves the frozen attempt without creating another visit · %s', async outcome => {
    write.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce(failure(409, 'CALENDAR_CONFLICT'));
    await send();
    await send();
    expect(panel().textContent).toContain('Takvim');
    const body = write.mock.calls[0][0];
    const closed = { ...JSON.parse(body), source: 'ROUTINE_NOT_STARTED', actorId: manager.id, customerId: customer.id };
    if (outcome === 'lost control response') resolve.mockRejectedValueOnce(new Error('offline'));
    const nextReviewId = outcome === 'closed' ? review.reviewId : 'b'.repeat(64);
    planRead.mockResolvedValueOnce(Response.json({ ...review, reviewId: nextReviewId }));
    resolve.mockResolvedValueOnce(outcome === 'created' ? success(body) : Response.json(closed));
    await click('.routine-start button[data-resolve-routine]');
    if (outcome === 'lost control response') {
      expect(element<HTMLFieldSetElement>('.routine-start fieldset').disabled).toBe(true);
      await send();
    }
    expect(resolve.mock.calls.map(call => call[0])).toEqual(outcome === 'lost control response' ? [body, body] : [body]);
    expect(write).toHaveBeenCalledTimes(2);
    if (outcome === 'created') expect(link()).toBeTruthy();
    else {
      expect(element<HTMLFieldSetElement>('.routine-start fieldset').disabled).toBe(false);
      expect(element('#routine-purpose').value).toBe('Cihaz eğitimi');
      expect(panel().textContent).toContain('Ziyaret oluşturulmadı');
      await send();
      expect(write).toHaveBeenCalledTimes(3);
      const next = JSON.parse(write.mock.calls[2][0]);
      expect(next.clientActionId).not.toBe(JSON.parse(body).clientActionId);
      expect(next).toEqual({ ...JSON.parse(body), reviewId: nextReviewId, clientActionId: next.clientActionId });
      expect(link()).toBeTruthy();
    }
  });

  it.each(['lost receipt', 'plan changed'])('keeps only the original attempt after reload and reopen · %s', async outcome => {
    await conflict();
    write.mockRejectedValueOnce(new Error('network'));
    await send();
    await click('.conflict-actions button');
    expect(panel().textContent).toContain('Aynı işlemi tekrar dene');
    await click('.routine-start .secondary-button');
    expect(panel().textContent).toContain('Oluşturma sonucunu incele');
    expect(element('.routine-start form')).toBeNull();
    await click('.routine-start > button');
    expect(element<HTMLFieldSetElement>('.routine-start fieldset').disabled).toBe(true);
    expect(write).toHaveBeenCalledTimes(1);
    if (outcome === 'plan changed') write.mockResolvedValueOnce(failure(409));
    await send();
    expect(write.mock.calls[1]).toEqual(write.mock.calls[0]);
    if (outcome === 'lost receipt') expect(link()).toBeTruthy();
    else {
      expect(element<HTMLFieldSetElement>('.routine-start fieldset').disabled).toBe(true);
      await send();
      expect(write.mock.calls[2]).toEqual(write.mock.calls[0]);
      expect(link()).toBeTruthy();
    }
  });

  it('locks dismissal and double submission through a same-customer edit conflict while pending', async () => {
    await conflict();
    const post = deferred();
    write.mockReturnValueOnce(post.promise);
    await send();
    await click('.conflict-actions button');
    expect(element<HTMLButtonElement>('.routine-start .secondary-button')?.disabled).toBe(true);
    await send();
    expect(write).toHaveBeenCalledTimes(1);
    await act(async () => post.resolve(success(write.mock.calls[0]![0])));
    expect(link()).toBeTruthy();
  });

  it.each(['inactive', 'changed role', 'removed'])('recovers the draft after an assignee is %s', async kind => {
    const replacement = { ...person, id: uuid(10), name: 'Bora' };
    const invalid = kind === 'inactive' ? { ...person, isActive: false } : { ...person, role: 'MANAGER' as const };
    staffRead.mockImplementation(async () => roster(replacement, ...(kind === 'removed' ? [] : [invalid])));
    planRead.mockImplementation(async () => Response.json({ ...review, reviewId: 'b'.repeat(64) }));
    write.mockResolvedValueOnce(kind === 'removed' ? failure(404, 'ASSIGNEE_NOT_FOUND') : failure(403, 'FORBIDDEN'));
    await send();
    expect(element('#routine-purpose')?.value).toBe('Cihaz eğitimi');
    expect(element('#routine-time').value).toBe(inputTime);
    expect(element('#routine-assignedTo').value).toBe('');
    expect(element('#routine-assignedTo').textContent).toContain('Bora');
    expect(element('#routine-assignedTo').textContent).not.toContain('Ayşe');
    await send();
    expect(write).toHaveBeenCalledTimes(1);
    await change('#routine-assignedTo', replacement.id);
    await send();
    const [first, second] = write.mock.calls.map(([body]) => JSON.parse(body));
    expect(second.clientActionId).not.toBe(first.clientActionId);
    expect(second).toEqual({ ...first, assignedTo: replacement.id, reviewId: 'b'.repeat(64), clientActionId: second.clientActionId });
  });

  it.each([403, 404])('requires renewed reader authority before revealing a draft after FORBIDDEN · %i', async status => {
    const read = deferred();
    planRead.mockReturnValueOnce(read.promise);
    write.mockResolvedValueOnce(failure(403, 'FORBIDDEN'));
    await send();
    expect(planRead).toHaveBeenCalledTimes(3);
    expect(element('#routine-purpose')).toBeNull();
    await act(async () => read.resolve(failure(status)));
    expect(element('.routine-start form')).toBeNull();
    expect(host.textContent).not.toContain(plan.title);
    expect(host.textContent).not.toContain('Aynı işlemi');
  });

  it.each([401, 403, 404])('clears even a confirmed receipt on customer GET %i until fresh access', async status => {
    customerRead.mockResolvedValueOnce(failure(status));
    await send();
    expect(link()).toBeNull();
    expect(host.textContent).not.toContain('Cihaz eğitimi');
    expect(panel()).toBeNull();
    await click('main button');
    expect(panel().textContent).toContain('Planları incele');
    expect(link()).toBeNull();
    expect(planRead).toHaveBeenCalledTimes(3);
    expect(write).toHaveBeenCalledTimes(1);
  });

  it.each(['staff denial', 'unavailable', 'offline'])('preserves the receipt on %s without a second POST', async kind => {
    if (kind === 'staff denial') staffRead.mockResolvedValueOnce(failure(403));
    if (kind === 'unavailable') customerRead.mockResolvedValueOnce(failure(503));
    if (kind === 'offline') customerRead.mockRejectedValueOnce(new Error('offline'));
    await send();
    expect(link()).toBeTruthy();
    await invalidate();
    expect(link()).toBeTruthy();
    expect(write).toHaveBeenCalledTimes(1);
  });

  it.each([true, false])('never resurrects the plan after access denial racing a late success · denialFirst=%s', async denialFirst => {
    const first = deferred(), second = deferred();
    customerRead.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    await invalidate();
    await invalidate();
    await act(async () => (denialFirst ? second : first).resolve(denialFirst ? failure(403) : record()));
    await act(async () => (denialFirst ? first : second).resolve(denialFirst ? record() : failure(403)));
    expect(panel()).toBeNull();
    expect(host.textContent).not.toContain(plan.title);
  });

  it('suppresses focus refresh during customer save but still verifies access on routine completion', async () => {
    const save = deferred();
    customerSave.mockReturnValueOnce(save.promise);
    await click('.customer-edit-disclosure summary');
    await act(async () => element<HTMLFormElement>('.customer-edit-disclosure form').requestSubmit());
    expect(customerSave).toHaveBeenCalledTimes(1);
    await invalidate();
    expect(customerRead).toHaveBeenCalledTimes(1);
    customerRead.mockResolvedValueOnce(failure(403));
    await send();
    expect(customerRead).toHaveBeenCalledTimes(2);
    expect(panel()).toBeNull();
    await act(async () => save.resolve(record(2)));
    expect(panel()).toBeNull();
    expect(link()).toBeNull();
    expect(write).toHaveBeenCalledTimes(1);
  });

  it('revokes access before a slow staff read and ignores stale POST completion', async () => {
    const post = deferred(), slow = deferred();
    write.mockReturnValueOnce(post.promise);
    await send();
    staffRead.mockReturnValueOnce(slow.promise);
    customerRead.mockResolvedValueOnce(failure(403));
    await invalidate();
    expect(panel()).toBeNull();
    await act(async () => { slow.resolve(roster(person)); post.resolve(success(write.mock.calls[0]![0])); });
    expect(link()).toBeNull();
    expect(panel()).toBeNull();
    expect(customerRead).toHaveBeenCalledTimes(2);
  });

  it.each(['review', 'staff'])('retries only reads when reassignment stalls at %s', async stage => {
    write.mockResolvedValueOnce(failure(403, 'FORBIDDEN'));
    if (stage === 'review') planRead.mockResolvedValueOnce(failure(503));
    else staffRead.mockResolvedValueOnce(failure(403));
    await send();
    expect(element('#routine-purpose')).toBeNull();
    expect(panel().textContent).not.toContain(plan.title);
    await click('.routine-start > button');
    expect(element('#routine-purpose').value).toBe('Cihaz eğitimi');
    expect(element('#routine-assignedTo').value).toBe('');
    expect(write).toHaveBeenCalledTimes(1);
  });

  it('drops a folded attempt on actor change and ignores the previous customer read', async () => {
    const old = deferred();
    write.mockRejectedValueOnce(new Error('offline'));
    await send();
    await click('.routine-start .secondary-button');
    customerRead.mockReturnValueOnce(old.promise);
    await invalidate();
    await view({ ...manager, id: uuid(14) });
    await act(async () => old.resolve(failure(403)));
    expect(panel().textContent).toContain('Planları incele');
    await click('.routine-start > button');
    expect(element('#routine-purpose').value).toBe('');
    expect(write).toHaveBeenCalledTimes(1);
  });

  it.each([true, false])('staff failure cannot mask customer denial or revive a frozen command · first=%s', async staffFirst => {
    const customerResponse = deferred(), profiles = deferred();
    write.mockRejectedValueOnce(new Error('offline'));
    await send();
    customerRead.mockReturnValueOnce(customerResponse.promise);
    staffRead.mockReturnValueOnce(profiles.promise);
    await invalidate();
    if (staffFirst) await act(async () => profiles.resolve(failure(403)));
    await act(async () => customerResponse.resolve(failure(404)));
    expect(panel()).toBeNull();
    if (!staffFirst) await act(async () => profiles.resolve(failure(403)));
    customerRead.mockResolvedValueOnce(failure(503));
    await click('main button');
    expect(panel()).toBeNull();
    await click('main button');
    expect(panel().textContent).toContain('Planları incele');
    expect(write).toHaveBeenCalledTimes(1);
  });
});
