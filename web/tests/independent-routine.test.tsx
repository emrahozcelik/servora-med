/** @vitest-environment jsdom */
import { act, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
const review = { reviewId: 'a'.repeat(64), plans: [plan], hasLegacyHistory: true };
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
const checked = 'input[type=checkbox]';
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
  await change('textarea', '  Yeni ekip  ');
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

  it('shows the current review and validates scope, person, time and fresh confirmation before one exact POST', async () => {
    await open();
    expect(api.mock.calls[0]).toEqual([endpoint, expect.objectContaining({ cache: 'no-store', signal: expect.anything() })]);
    expect(document.activeElement).toBe(element('h2'));
    expect(host.textContent).toContain(plan.purpose);
    expect(host.textContent).toContain(plan.visitCycle.id);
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
    await click(checked);
    await change('textarea', 'Yeni ekip');
    await submit();
    expect(element(checked).checked).toBe(false);
    expect(posts()).toEqual([]);
    await click(checked);
    await act(async () => { const form = element<HTMLFormElement>('form'); form.requestSubmit(); form.requestSubmit(); });
    expect(posts()).toEqual([{ purpose: 'Yeni cihaz', reason: 'Yeni ekip', reviewId: review.reviewId,
      confirmIndependent: true, clientActionId: expect.any(String), assignedTo: person.id, scheduledAt: localDateTimeToIso(inputTime) }]);
    expect(created).toHaveBeenCalledTimes(1);
    expect(element('a').getAttribute('href')).toBe('/jobs/' + uuid(7));
  });

  it.each(['VERSION_CONFLICT', 'CALENDAR_CONFLICT', 'CUSTOMER_VISIT_DUPLICATE'])('requires refresh and explicit reconfirmation for %s', async code => {
    await open();
    await fill();
    await click(checked);
    api.mockResolvedValueOnce(failure(409, code)).mockResolvedValueOnce(failure(503))
      .mockResolvedValueOnce(Response.json({ ...review, plans: [], reviewId: 'b'.repeat(64) }));
    await submit();
    await submit();
    expect(posts()).toHaveLength(1);
    await click('.primary-button');
    expect(element('form')).toBeNull();
    await click('button');
    expect(element(checked).checked).toBe(false);
    expect(element('textarea').value.trim()).toBe('Yeni ekip');
    expect(element('#routine-time').value).toBe(inputTime);
    await submit();
    expect(posts()).toHaveLength(1);
    await click(checked);
    await submit();
    const [first, second] = posts();
    expect(second.clientActionId).not.toBe(first.clientActionId);
    expect(second).toEqual({ ...first, reviewId: 'b'.repeat(64), clientActionId: second.clientActionId });
  });

  it.each(['offline', '503', 'processing', 'actorId', 'reviewId', 'purpose', 'scheduledAt', 'assignedTo',
    'confirmIndependent', 'clientActionId', 'customerId', 'source', 'jobCardId', 'existing card'])('freezes request for %s', async kind => {
    await open();
    await fill();
    await click(checked);
    api.mockImplementationOnce(async (_, init) => {
      if (kind === 'offline') throw new Error('offline');
      if (kind === '503') return failure(503);
      if (kind === 'processing') return failure(409, 'ACTION_IN_PROGRESS');
      return success(init.body, kind === 'existing card' ? { jobCardId: plan.id } : { [kind]: 'wrong' });
    });
    await submit();
    expect(created).not.toHaveBeenCalled();
    expect(element<HTMLFieldSetElement>('fieldset').disabled).toBe(true);
    expect(host.textContent).toContain('Özgün isteği tekrar dene');
    await submit();
    expect(api.mock.calls[2]).toEqual(api.mock.calls[3]);
    expect(created).toHaveBeenCalledTimes(1);
  });

  it.each([401, 403, 404])('removes the review and retained retry on %i', async status => {
    await open();
    await fill();
    await click(checked);
    api.mockResolvedValueOnce(failure(503)).mockResolvedValueOnce(failure(status));
    await submit();
    await submit();
    expect(host.textContent).toContain('artık erişilemiyor');
    expect(host.textContent).not.toContain(plan.title);
    expect(element('button')).toBeNull();
    expect(created).not.toHaveBeenCalled();
  });

  it('drops late reads, drafts and confirmations across customer and actor changes', async () => {
    let resolve!: (result: Response) => void;
    api.mockReturnValueOnce(new Promise<Response>(done => { resolve = done; }));
    await show();
    const other = { ...customer, id: uuid(10) };
    api.mockImplementation(async () => Response.json({ ...review, plans: [] }));
    await open({ customer: other });
    await act(async () => resolve(Response.json(review)));
    expect(host.textContent).not.toContain(plan.title);
    await fill();
    await click(checked);
    await open({ customer: other, user: { ...manager, id: uuid(11), role: 'ADMIN' } });
    expect(element(checked).checked).toBe(false);
    expect(element('textarea').value).toBe('');
    expect(posts()).toEqual([]);
  });

  it('requires a new review when reopening after success and never automatically resubmits', async () => {
    await open();
    await fill();
    await click(checked);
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
    await click(checked);
    let resolve!: (result: Response) => void;
    api.mockReturnValueOnce(new Promise<Response>(done => { resolve = done; }));
    await submit();
    await show({ customer: { ...customer, id: uuid(11) } });
    await act(async () => resolve(success(JSON.stringify(posts()[0]))));
    expect(created).not.toHaveBeenCalled();
    expect(host.textContent).not.toContain('İlk ziyaret planlandı');
  });
});
