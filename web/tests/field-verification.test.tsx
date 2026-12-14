/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FieldVerification, FieldVerificationAudit, useFieldVerification } from '../src/jobs/FieldVerification';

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
}: {
  job: { id: string; version: number } | null;
  userId: string;
  onState?: (state: { blocked: boolean; hasInput: boolean }) => void;
}) {
  const fv = useFieldVerification(job, userId);
  onState?.({ blocked: fv.blocked, hasInput: Boolean(fv.input) });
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

  it('blocks self-approval when current user matches declarant and alerts when no contact is available', async () => {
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
    expect(text).toContain('Teyit için uygun bir müşteri irtibatı bulunamadı');
    expect(text).toContain('Görüşme kanalı kaydedilmemiş');
    expect(latest.blocked).toBe(true);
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
      review: baseReview({ approval: null }),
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
