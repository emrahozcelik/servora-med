/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type FieldVerificationInput, FieldVerification, FieldVerificationAudit, useFieldVerification } from '../src/jobs/FieldVerification';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
};

function baseReview(overrides: Record<string, unknown> = {}) {
  return {
    jobVersion: 4,
    declarant: 'staff-1',
    proof: 'a'.repeat(64),
    actual: '2026-12-10T09:00:00.000Z',
    firstActual: '2026-12-10T08:30:00.000Z',
    recordedAt: '2026-12-10T11:00:00.000Z',
    submittedAt: '2026-12-10T11:30:00.000Z',
    declaration: 'PHONE · Dr. Ayşe · Klinikte görüşüldü',
    submitLocation: 'CAPTURED',
    channel: 'PHONE',
    lines: [],
    contacts: [{ id: '11111111-1111-4111-8111-111111111111', name: 'Dr. Ayşe' }],
    priorCards: 2,
    priorByPath: [
      { kind: 'PM', status: 'COMPLETED', count: 1 },
      { kind: 'CURRENT_CYCLE', status: 'WAITING_APPROVAL', count: 1 },
    ],
    plan: {
      generation: 1,
      kind: 'FOLLOW_UP_HOLD',
      state: 'HELD',
      startsAt: '2026-12-15T10:00:00.000Z',
    },
    history: {
      declinedOffers: 1,
      expiredOffers: 0,
      lateStartCount: 1,
      lateSubmissionCount: 0,
    },
    approval: null,
    ...overrides,
  };
}

function Harness({
  job,
  userId,
  onState,
  onReview,
  onAccessLost,
}: {
  job: { id: string; version: number } | null;
  userId: string;
  onAccessLost?: (status: number) => void;
  onReview?: (review: ReturnType<typeof useFieldVerification>) => void;
  onState?: (state: { blocked: boolean; hasInput: boolean; input?: FieldVerificationInput }) => void;
}) {
  const fv = useFieldVerification(job, userId, onAccessLost);
  onReview?.(fv);
  onState?.({ blocked: fv.blocked, hasInput: Boolean(fv.input), input: fv.input });
  return <FieldVerification value={fv} disabled={false} />;
}

describe('FieldVerification UI and audit view', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    host.remove();
    vi.unstubAllGlobals();
  });

  it('renders warning, START/SUBMIT distinction, history, 30-day breakdown, and unblocks only with valid callback input', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ review: baseReview() })));
    let latest = { blocked: true, hasInput: false };

    await act(async () => {
      root.render(<Harness job={{ id: 'job-1', version: 4 }} userId="manager-1" onState={(s) => { latest = s; }} />);
      await flush();
    });

    const text = host.textContent ?? '';
    expect(text).toContain('Geçmiş gerçekleşme · Başlangıç konumu yok');
    expect(text).toContain('Başlangıç (START) kaydı yok');
    expect(text).toContain('Gönderim anında alınan konum, geçmiş gerçekleşmeyi doğrulamaz.');
    expect(text).toContain('İlk beyan zamanı');
    expect(text).toContain('Telefon');
    expect(text).toContain('Gelecek randevu planı');
    expect(text).toContain('1 teklif reddi, 1 geç başlangıç');
    expect(text).toContain('son 30 günde 2 farklı geçmiş gerçekleşme kaydı daha var');
    expect(text).toContain('Geçmiş görüşme · Onaylandı: 1');
    expect(text).toContain('Mevcut görüşme · Onay bekliyor: 1');

    // No pre-selected contact; stays blocked until all fields are valid
    const select = host.querySelector('select') as HTMLSelectElement;
    expect(select.value).toBe('');
    expect(latest.blocked).toBe(true);

    // Fill contact + time + URL findings -> still blocked (URL disallowed)
    const timeInput = host.querySelector('#field-verification-time') as HTMLInputElement;
    const textarea = host.querySelector('textarea') as HTMLTextAreaElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!;
      setter.call(select, '11111111-1111-4111-8111-111111111111');
      select.dispatchEvent(new Event('change', { bubbles: true }));
      const inputSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      inputSetter.call(timeInput, '2026-12-10T12:00');
      timeInput.dispatchEvent(new Event('input', { bubbles: true }));
      timeInput.dispatchEvent(new Event('change', { bubbles: true }));
      const areaSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
      areaSetter.call(textarea, 'https://example.test/proof-link');
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
      textarea.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(latest.blocked).toBe(true);

    // Replace with valid findings -> unblocked
    await act(async () => {
      const areaSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
      areaSetter.call(textarea, 'Müşteri görüşmenin belirtilen saatte gerçekleştiğini telefonla teyit etti.');
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
      textarea.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(latest.blocked).toBe(true);
    const physical = host.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    await act(async () => physical.click());
    expect(latest.blocked).toBe(false);
    expect(latest.hasInput).toBe(true);
  });

  const added = { id: 'added', name: 'Klinik', phone: '+902120000006', sourceRequired: true };
  const eligible = { id: 'old', name: 'Hekim', phone: '+902120000007' };
  const refreshed = () => jsonResponse({ review: baseReview({
    customerId: 'clinic', callbackAction: 'SELECT_CONTACT', contacts: [added, eligible], proof: 'b'.repeat(64),
  }) });
  function setField(id: string, value: string) {
    const field = host.querySelector<HTMLInputElement>('#' + id)!;
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event(field.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  }
  const control = (id: string) => host.querySelector<HTMLInputElement>('#' + id)!;

  it('binds evidence to one selection and requires the source only for a new own contact', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(refreshed()));
    let latest: FieldVerificationInput | undefined;
    await act(async () => {
      root.render(<Harness job={{ id: 'job', version: 4 }} userId="manager" onState={s => { latest = s.input; }} />);
      await flush();
    });
    const fillCallback = () => {
      setField('field-verification-time', '2026-12-11T12:00');
      setField('callback-findings', 'Müşteri ziyareti telefonla doğruladı.');
      control('callback-in-person').click();
    };
    await act(async () => setField('callback-contact', added.id));
    await act(async () => {
      fillCallback();
      setField('callback-kind', 'SWITCHBOARD');
      setField('callback-description', 'x'.repeat(201));
    });
    expect(latest).toBeUndefined();
    await act(async () => setField('callback-description', '  Klinik santrali  '));
    expect(latest).toMatchObject({ proof: 'b'.repeat(64), contactId: added.id,
      source: { kind: 'SWITCHBOARD', description: 'Klinik santrali' } });
    await act(async () => setField('callback-contact', eligible.id));
    expect(latest).toBeUndefined();
    expect(control('callback-kind')).toBeNull();
    expect(control('callback-findings').value).toBe('');
    expect(control('callback-in-person').checked).toBe(false);
    await act(async () => fillCallback());
    expect(latest).toMatchObject({ contactId: eligible.id });
    expect(latest).not.toHaveProperty('source');
  });

  it.each(['proof', 'contact'])('discards a rejected callback when the %s changes on recheck', async change => {
    const next = change === 'proof' ? jsonResponse({ review: baseReview({
      customerId: 'clinic', callbackAction: 'SELECT_CONTACT', contacts: [added, eligible], proof: 'c'.repeat(64),
    }) }) : refreshed();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(refreshed()).mockResolvedValueOnce(next));
    let review!: ReturnType<typeof useFieldVerification>;
    await act(async () => {
      root.render(<Harness job={{ id: 'job', version: 4 }} userId="manager" onReview={v => { review = v; }} />);
      await flush();
    });
    await act(async () => setField('callback-contact', added.id));
    await act(async () => {
      setField('callback-kind', 'SWITCHBOARD');
      setField('callback-description', 'Klinik santrali');
      setField('field-verification-time', '2026-12-11T12:00');
      setField('callback-findings', 'Müşteri ziyareti telefonla doğruladı.');
      control('callback-in-person').click();
    });
    expect(review.input).toBeDefined();
    await act(async () => { review.reload('Onay kaydedilmedi'); await flush(); });
    expect(review.blocked).toBe(true);
    expect(control('callback-contact').value).toBe('');
    await act(async () => setField('callback-contact', change === 'proof' ? added.id : eligible.id));
    expect(review.input).toBeUndefined();
    expect(control('callback-findings').value).toBe('');
    expect(control('field-verification-time').value).toBe('');
    expect(control('callback-in-person').checked).toBe(false);
    if (change === 'proof') expect(control('callback-description').value).toBe('');
    else expect(control('callback-description')).toBeNull();
  });

  async function saveSecondContact() {
    await act(async () => control('callback-add').click());
    await act(async () => vi.dynamicImportSettled());
    await act(async () => {
      setField('callback-name', 'İkinci irtibat');
      setField('callback-phone', '02120000006');
    });
    await act(async () => { control('callback-save').click(); await flush(); });
  }

  it.each(['duplicate', 'lost', 'ineligible', 'changed proof', 'different contact', 'rejected'])(
    'requires a deliberate choice after adding B with A already confirmed (%s)', async scenario => {
      const http = vi.fn().mockResolvedValueOnce(refreshed())
        .mockResolvedValueOnce(scenario === 'lost' ? jsonResponse({}, 503)
          : scenario === 'rejected' ? jsonResponse({}, 400)
          : scenario === 'ineligible' ? jsonResponse({ ...added, id: 'ineligible', customerId: 'clinic',
            organizationId: 'org', version: 1, title: null, email: null, isPrimary: false, isActive: true }, 201)
          : jsonResponse({ code: 'CONTACT_PHONE_EXISTS' }, 409))
        .mockResolvedValueOnce(scenario === 'changed proof' ? jsonResponse({ review: baseReview({
          customerId: 'clinic', callbackAction: 'SELECT_CONTACT', contacts: [added, eligible], proof: 'c'.repeat(64),
        }) }) : refreshed());
      vi.stubGlobal('fetch', http);
      let review!: ReturnType<typeof useFieldVerification>;
      await act(async () => {
        root.render(<Harness job={{ id: 'job', version: 4 }} userId="manager" onReview={v => { review = v; }} />);
        await flush();
      });
      await act(async () => setField('callback-contact', eligible.id));
      await act(async () => {
        setField('field-verification-time', '2026-12-11T12:00');
        setField('callback-findings', 'Müşteri ziyareti telefonla doğruladı.');
        control('callback-in-person').click();
      });
      const before = review.input;
      expect(before?.contactId).toBe(eligible.id);
      await saveSecondContact();
      if (scenario === 'rejected') {
        await act(async () => host.querySelector<HTMLButtonElement>('.callback-editor .secondary-button')!.click());
      }
      expect(review.blocked).toBe(true);
      expect(review.input).toBeUndefined();
      expect(control('callback-contact').value).toBe('');
      expect(control('callback-findings').value).toBe('');
      await act(async () => setField('callback-contact', scenario === 'different contact' ? added.id : eligible.id));
      if (scenario === 'changed proof' || scenario === 'different contact') {
        expect(review.input).toBeUndefined();
        expect(control('callback-findings').value).toBe('');
      } else expect(review.input).toEqual(before);
      expect(http.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1);
    });

  it.each([401, 403, 404])('confirms card access on denied verification GET %i', async status => {
    const denied = vi.fn();
    const http = vi.fn().mockResolvedValueOnce(jsonResponse({}, status)).mockResolvedValueOnce(jsonResponse({}, 404));
    vi.stubGlobal('fetch', http);
    await act(async () => {
      root.render(<Harness job={{ id: 'job', version: 4 }} userId="manager" onAccessLost={denied} />);
      await flush();
    });
    expect(denied.mock.calls[0]?.[0]).toBe(status === 401 ? 401 : 404);
    expect(http).toHaveBeenCalledTimes(status === 401 ? 1 : 2);
    if (status !== 401) expect(http.mock.calls[1][0]).toMatch(/^\/api\/job-cards\/job\?/);
  });

  it.each([401, 403])('handles late GET %i after the dialog closes without restoring the form', async status => {
    const denied = vi.fn();
    let finish!: (response: Response) => void;
    const http = vi.fn().mockReturnValueOnce(new Promise<Response>(resolve => { finish = resolve; }))
      .mockResolvedValueOnce(jsonResponse({}, 404));
    vi.stubGlobal('fetch', http);
    await act(async () => {
      root.render(<Harness job={{ id: 'job', version: 4 }} userId="manager" onAccessLost={denied} />);
      await flush();
    });
    await act(async () => { root.render(<Harness job={null} userId="manager" onAccessLost={denied} />); });
    await act(async () => { finish(jsonResponse({}, status)); await flush(); });
    expect(denied.mock.calls[0]?.[0]).toBe(status === 401 ? 401 : 404);
    expect(control('callback-add')).toBeNull();
  });

  it('retries an inconclusive canonical access check by GET without repeating the CRM write', async () => {
    const denied = vi.fn();
    const http = vi.fn().mockResolvedValueOnce(refreshed()).mockResolvedValueOnce(jsonResponse({}, 403))
      .mockResolvedValueOnce(jsonResponse({}, 503)).mockResolvedValueOnce(jsonResponse({}, 403));
    vi.stubGlobal('fetch', http);
    await act(async () => {
      root.render(<Harness job={{ id: 'job', version: 4 }} userId="manager" onAccessLost={denied} />);
      await flush();
    });
    await saveSecondContact();
    expect(denied).not.toHaveBeenCalled();
    expect(control('callback-save')).toBeNull();
    expect(document.activeElement).toBe(host.querySelector('button'));
    await act(async () => { host.querySelector('button')!.click(); await flush(); });
    expect(denied.mock.calls[0]?.[0]).toBe(403);
    expect(http.mock.calls[2][0]).toBe(http.mock.calls[3][0]);
    expect(http.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1);
  });

  it.each(['success', 'duplicate', 'lost', 'refresh error'])('reconciles CRM %s without replay or job resubmission', async scenario => {
    let finish!: (response: Response) => void;
    const write = new Promise<Response>(resolve => { finish = resolve; });
    const http = vi.fn().mockResolvedValueOnce(jsonResponse({ review: baseReview({
      customerId: 'clinic', callbackAction: 'ADD_CONTACT', contacts: [],
    }) })).mockReturnValueOnce(write);
    if (scenario === 'refresh error') http.mockResolvedValueOnce(jsonResponse({}, 503));
    http.mockResolvedValueOnce(refreshed());
    vi.stubGlobal('fetch', http);
    await act(async () => {
      root.render(<Harness job={{ id: 'job', version: 4 }} userId="manager" />);
      await flush();
    });
    await act(async () => control('callback-add').click());
    await act(async () => vi.dynamicImportSettled());
    expect(document.activeElement).toBe(control('callback-name'));
    await act(async () => {
      setField('callback-name', 'Klinik');
      setField('callback-phone', '02120000006');
    });
    await act(async () => {
      control('callback-save').click();
      control('callback-save').click();
    });
    expect(http).toHaveBeenCalledTimes(2);
    expect(control('callback-save').disabled).toBe(true);
    expect(JSON.parse(http.mock.calls[1]![1].body)).toMatchObject({ rejectDuplicatePhone: true, name: 'Klinik' });
    await act(async () => {
      finish(scenario === 'lost' ? jsonResponse({}, 502) : scenario === 'duplicate'
        ? jsonResponse({ code: 'CONTACT_PHONE_EXISTS' }, 409)
        : jsonResponse({ ...added, customerId: 'clinic', organizationId: 'org', version: 1, title: null, email: null,
          isPrimary: true, isActive: true }, 201));
      await flush();
    });
    if (scenario === 'refresh error') {
      expect(host.textContent).toContain('İrtibat kaydedildi');
      expect(host.textContent).toContain('yüklenemedi');
      expect(control('callback-add')).toBeNull();
      await act(async () => { host.querySelector('button')!.click(); await flush(); });
    }
    expect(http.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1);
    expect(http.mock.calls.at(-1)![0]).toBe(http.mock.calls[0]![0]);
    expect(control('callback-contact').value).toBe(['success', 'refresh error'].includes(scenario) ? added.id : '');
    expect(control('callback-findings').value).toBe('');
    expect(control('callback-in-person').checked).toBe(false);
    if (scenario === 'lost') expect(host.textContent).toContain('sonucu doğrulanamadı');
    if (scenario === 'duplicate') expect(host.textContent).toContain('CRM’de kayıtlı');
  });

  it('blocks self-approval when current user matches declarant without offering an unusable contact action', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({
      review: baseReview({ declarant: 'manager-1', contacts: [], priorCards: 0, priorByPath: [], channel: null }),
    })));
    let latest = { blocked: false, hasInput: false };

    await act(async () => {
      root.render(<Harness job={{ id: 'job-2', version: 4 }} userId="manager-1" onState={(s) => { latest = s; }} />);
      await flush();
    });

    const text = host.textContent ?? '';
    expect(text).toContain('Kendi beyanınızı onaylayamazsınız');
    expect(text).not.toContain('Teyit için uygun bir müşteri irtibatı bulunamadı');
    expect(host.querySelector('#callback-add, #callback-contact')).toBeNull();
    expect(text).toContain('Görüşme kanalı kaydedilmemiş');
    expect(latest.blocked).toBe(true);
  });

  it('separates failed read-only history from an absent review and discards a late retry', async () => {
    let finish!: (response: Response) => void;
    const fetch = vi.fn().mockResolvedValueOnce(jsonResponse({}, 503))
      .mockImplementationOnce(() => new Promise<Response>(resolve => { finish = resolve; }))
      .mockResolvedValueOnce(jsonResponse({ review: null }));
    vi.stubGlobal('fetch', fetch);
    const show = (version: number) => act(async () => {
      root.render(<FieldVerificationAudit job={{ id: 'job-1', version }} enabled />);
      await flush();
    });
    await show(4);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('teyidi geçmişi yüklenemedi');
    expect(host.querySelectorAll('button')).toHaveLength(1);
    const retry = host.querySelector('button')!;
    expect(retry.textContent).toContain('Teyit geçmişini yeniden yükle');
    await act(async () => { retry.click(); await flush(); });
    expect(retry.getAttribute('aria-disabled')).toBe('true');
    await act(async () => { retry.click(); await flush(); });
    expect(fetch).toHaveBeenCalledTimes(2);
    await show(5);
    await act(async () => { finish(jsonResponse({}, 503)); await flush(); });
    expect(host.textContent).toBe('');
    expect(fetch).toHaveBeenCalledTimes(3);
    for (const [, init] of fetch.mock.calls) expect(init?.method ?? 'GET').toBe('GET');
  });

  it.each([baseReview({ jobVersion: 3 }), baseReview({ approval: { callbackSource: { version: 2 } } })])(
    'does not present stale or invalid history as a transient failure', async review => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(jsonResponse({ review })));
      await act(async () => {
        root.render(<FieldVerificationAudit job={{ id: 'job-1', version: 4 }} enabled />);
        await flush();
      });
      expect(host.textContent).toContain('teyidi geçmişi doğrulanamadı');
      expect(host.querySelector('button, [data-field-verification-audit]')).toBeNull();
    });

  it('renders FieldVerificationAudit only for verified jobs and never for legacy unverified completed jobs', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(jsonResponse({
      review: baseReview({
        jobVersion: 5,
        approval: {
          manager: 'manager-1',
          managerName: 'Murat Yönetici',
          method: 'CUSTOMER_CALLBACK',
          contactName: 'Dr. Ayşe',
          verifiedAt: '2026-12-10T12:00:00.000Z',
          recordedAt: '2026-12-10T12:01:00.000Z',
          findings: 'Müşteri saat ve kapsamı doğruladı.',
        },
      }),
    })).mockResolvedValueOnce(jsonResponse({
      review: baseReview({ jobVersion: 6, approval: null }),
    })));

    await act(async () => {
      root.render(<FieldVerificationAudit job={{ id: 'job-verified', version: 5 }} enabled />);
      await flush();
    });
    expect(host.querySelector('[data-field-verification-audit="true"]')).not.toBeNull();
    expect(host.textContent).toContain('Yönetici tarafından kaydedilen müşteri teyidi');
    expect(host.textContent).toContain('Sistem görüşmenin gerçekleştiğini bağımsız olarak doğrulamaz');
    expect(host.textContent).toContain('Murat Yönetici');
    expect(host.textContent).toContain('Dr. Ayşe');

    // Legacy completed PM job with approval: null renders nothing verified
    await act(async () => {
      root.render(<FieldVerificationAudit job={{ id: 'job-legacy', version: 6 }} enabled />);
      await flush();
    });
    expect(host.querySelector('[data-field-verification-audit="true"]')).toBeNull();
    expect(host.textContent).toBe('');
  });
  it.each([true,false])('retains retry focus without stealing it after user navigation (stay=%s)', async stay=>{
    let resolve!: (value: Response)=>void;
    const delayed=new Promise<Response>(r=>{resolve=r;});
    vi.stubGlobal('fetch',vi.fn().mockRejectedValueOnce(new Error('offline')).mockReturnValueOnce(delayed));
    await act(async()=>{
      root.render(<><button id="other">Vazgeç</button><Harness job={{id:'job-1',version:4}}
        userId="manager-1" onState={()=>{}}/></>);
      await flush();
    });
    const retry=host.querySelector<HTMLButtonElement>('[data-field-verification] button')!;
    await act(async()=>{retry.focus();retry.click();});
    expect(document.activeElement).toBe(host.querySelector('[data-field-verification]'));
    if(!stay) host.querySelector<HTMLButtonElement>('#other')!.focus();
    await act(async()=>{resolve(jsonResponse({review:baseReview()}));await flush();});
    expect(document.activeElement).toBe(host.querySelector(stay?'select':'#other'));
  });
});
