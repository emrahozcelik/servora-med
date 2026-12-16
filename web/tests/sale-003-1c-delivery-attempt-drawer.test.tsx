/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SaleDeliverySection } from '../src/jobs/SaleDeliveryLinks';
import type { DeliveryContinuity } from '../src/jobs/delivery-continuity-api';
import type { SaleDeliverySource } from '../src/jobs/sale-approval-delivery';
import { clickGuard, GUARD_ELSEWHERE, guardDialog, leave, renderInGuardedRouter } from './unsaved-guard-router';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const saleId = 'sale-1';
const staffId = 'staff-1';

const staffProfile = (id: string, name: string) => ({
  id: `profile-${id}`,
  user: {
    id, organizationId: 'org-1', name, email: `${id}@example.test`, role: 'STAFF',
    mustChangePassword: false, isActive: true, version: 1, lastLoginAt: null,
    createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
  },
  title: null, phone: null, region: null, managerUserId: null, managerName: null,
  version: 1,
  counters: { open: 0, waitingApproval: 0, revisionRequested: 0, completedThisMonth: 0, overdue: 0 },
});

const staff = [staffProfile(staffId, 'Ayşe Personel'), staffProfile('staff-2', 'Burak Personel')];

const source: SaleDeliverySource = {
  saleId,
  title: 'Örnek Diş Kliniği · Aralık anlaşması',
  assignedTo: staffId,
  customerName: 'Örnek Diş Kliniği',
  customerActive: true,
  independent: true,
  items: [{
    id: 'line-1', productId: 'product-1', name: 'Dental implant seti', sku: 'IMP-01',
    brand: 'Servora', model: 'S1', unit: 'set', quantity: '20',
  }],
};

const receipt = {
  saleId,
  saleVersion: 8,
  deliveryId: 'delivery-2',
  deliveryVersion: 3,
  attemptNumber: 2,
};

function continuity(overrides: Partial<DeliveryContinuity> = {}): DeliveryContinuity {
  return {
    saleId,
    saleVersion: 7,
    chainStatus: 'VALID',
    current: null,
    previous: [],
    evidenceClass: 'NONE',
    reconciliationRequired: false,
    availableAction: 'NONE',
    blockedReason: null,
    confirmationRequired: false,
    ...overrides,
  };
}

function cancelledAttempt(overrides: Partial<DeliveryContinuity> = {}): DeliveryContinuity {
  return continuity({
    current: {
      attemptNumber: 1,
      id: 'delivery-1',
      version: 4,
      status: 'CANCELLED',
      scheduledAt: null,
    },
    evidenceClass: 'NONE',
    availableAction: 'OPEN_REPLACEMENT',
    ...overrides,
  });
}

async function flush() {
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function buttonByName(host: ParentNode, name: string) {
  return Array.from(host.querySelectorAll('button'))
    .find((button) => button.textContent?.trim() === name) ?? null;
}

function setNative(element: HTMLElement, prototype: object, value: string) {
  Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(element, value);
}

async function fill(element: HTMLInputElement | HTMLTextAreaElement, value: string) {
  await act(async () => {
    setNative(element, element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

type State = {
  continuity: DeliveryContinuity;
  continuityError?: boolean;
  continuityReads: number;
  posts: Array<Record<string, unknown>>;
  respond: (index: number) => Response | Promise<Response>;
};

function mockFetch(state: State) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'https://test.invalid');
    const path = url.pathname;
    if (path === `/api/job-cards/${saleId}/delivery-continuity`) {
      state.continuityReads += 1;
      if (state.continuityError) throw new TypeError('network down');
      return Response.json(state.continuity);
    }
    if (path === '/api/staff') return Response.json(staff);
    if (path === '/api/products') {
      return Response.json({ items: [], total: 0, limit: 25, offset: 0 });
    }
    if (path === `/api/job-cards/${saleId}/delivery-attempts` && init?.method === 'POST') {
      state.posts.push(JSON.parse(String(init.body)) as Record<string, unknown>);
      return state.respond(state.posts.length - 1);
    }
    throw new Error(`Unexpected request: ${path}`);
  });
}

describe('SaleDeliverySection delivery-attempt action', () => {
  let host: HTMLDivElement;
  let root: Root;
  let uuidSeq: number;

  beforeEach(() => {
    uuidSeq = 0;
    Object.defineProperty(globalThis.crypto, 'randomUUID', {
      configurable: true,
      value: vi.fn(() => `action-${++uuidSeq}`),
    });
    Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 1024 });
    vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('min-width'), media: query, onchange: null,
      addEventListener: vi.fn(), removeEventListener: vi.fn(),
      addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
    })));
    host = document.createElement('div');
    // The drawer portals into the job-detail container, exactly as in the page.
    host.setAttribute('data-job-detail', 'true');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  async function renderSection(
    state: State,
    props: {
      attemptSource?: SaleDeliverySource | null;
      disabled?: boolean;
      onCommitted?: (receipt: string) => Promise<void>;
      onRefresh?: () => Promise<boolean>;
      /** Mount inside the data-router shell with the UI-GUARD-001 provider. */
      guarded?: boolean;
    } = {},
  ) {
    const fetch = mockFetch(state);
    vi.stubGlobal('fetch', fetch);
    const onCommitted = props.onCommitted ?? vi.fn(async () => {});
    const onRefresh = props.onRefresh ?? vi.fn(async () => true);
    const section = <SaleDeliverySection
      saleId={saleId}
      linkedDelivery={null}
      refreshKey={0}
      attemptSource={props.attemptSource === undefined ? source : props.attemptSource}
      disabled={props.disabled}
      onCommitted={onCommitted}
      onActionStart={() => {}}
      onRefresh={onRefresh}
    />;
    const router = props.guarded ? await renderInGuardedRouter(root, `/jobs/${saleId}`, section) : null;
    await act(async () => {
      if (!router) root.render(section);
      await flush(); await flush();
    });
    return { fetch, onCommitted, onRefresh, router };
  }

  async function openDrawer(name: string) {
    const trigger = buttonByName(host, name);
    expect(trigger).not.toBeNull();
    await act(async () => {
      trigger!.click();
      await flush(); await flush(); await flush();
    });
    const form = host.querySelector<HTMLFormElement>('[data-sale-delivery-attempt-form="true"]');
    expect(form).not.toBeNull();
    return form!;
  }

  async function submitForm(form: HTMLFormElement) {
    const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    await act(async () => {
      submit.click();
      await flush(); await flush(); await flush();
    });
    return submit;
  }

  function submitButton(form: HTMLFormElement) {
    return form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  }

  it('renders "Teslimat oluştur" for OPEN_FIRST', async () => {
    await renderSection({ continuity: continuity({ availableAction: 'OPEN_FIRST' }), continuityReads: 0, posts: [], respond: () => Response.json(receipt, { status: 201 }) });
    const button = buttonByName(host, 'Teslimat oluştur');
    expect(button).not.toBeNull();
    expect(button!.hasAttribute('aria-disabled')).toBe(false);
    expect(host.textContent).not.toContain('Yeni teslimat denemesi oluştur');
  });

  it('renders "Yeni teslimat denemesi oluştur" for OPEN_REPLACEMENT', async () => {
    await renderSection({ continuity: cancelledAttempt(), continuityReads: 0, posts: [], respond: () => Response.json(receipt, { status: 201 }) });
    expect(buttonByName(host, 'Yeni teslimat denemesi oluştur')).not.toBeNull();
    expect(buttonByName(host, 'Teslimat oluştur')).toBeNull();
  });

  it('renders the disabled reconciliation button with the warning as its description', async () => {
    const state: State = {
      continuity: continuity({
        current: {
          attemptNumber: 1, id: 'delivery-1', version: 5, status: 'CANCELLED', scheduledAt: null,
        },
        evidenceClass: 'DECLARED',
        reconciliationRequired: true,
        availableAction: 'NONE',
        blockedReason: 'RECONCILIATION',
      }),
      continuityReads: 0,
      posts: [],
      respond: () => Response.json(receipt, { status: 201 }),
    };
    await renderSection(state);
    const button = buttonByName(host, 'Yeni teslimat denemesi oluştur')!;
    expect(button).not.toBeNull();
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.hasAttribute('disabled')).toBe(false);
    const warning = host.querySelector('[data-delivery-reconciliation="true"]')!;
    expect(button.getAttribute('aria-describedby')).toBe(warning.id);
    expect(warning.textContent).toContain('Mutabakat gerekiyor');
    await act(async () => {
      button.click();
      await flush();
    });
    expect(state.posts).toHaveLength(0);
    expect(host.querySelector('[data-sale-delivery-attempt-form="true"]')).toBeNull();
  });

  it.each([
    ['LIVE_ATTEMPT', 'LIVE_ATTEMPT'],
    ['COMPLETED', 'COMPLETED'],
    ['SALE_NOT_ELIGIBLE', 'SALE_NOT_ELIGIBLE'],
    ['FEATURE_DISABLED', 'FEATURE_DISABLED'],
  ])('renders no action for blockedReason %s', async (_label, blockedReason) => {
    await renderSection({
      continuity: continuity({ availableAction: 'NONE', blockedReason: blockedReason as DeliveryContinuity['blockedReason'] }),
      continuityReads: 0,
      posts: [],
      respond: () => Response.json(receipt, { status: 201 }),
    });
    expect(host.querySelector('[data-sale-delivery-section="ready"]')!.querySelectorAll('button')).toHaveLength(0);
  });

  it('renders no action for a STAFF continuity answer', async () => {
    await renderSection({ continuity: continuity(), continuityReads: 0, posts: [], respond: () => Response.json(receipt, { status: 201 }) });
    expect(host.querySelector('[data-sale-delivery-section="ready"]')!.querySelectorAll('button')).toHaveLength(0);
  });

  it('renders no action when the continuity read fails', async () => {
    await renderSection({
      continuity: continuity({ availableAction: 'OPEN_FIRST' }),
      continuityError: true,
      continuityReads: 0,
      posts: [],
      respond: () => Response.json(receipt, { status: 201 }),
    });
    const section = host.querySelector('[data-sale-delivery-section="error"]')!;
    expect(section).not.toBeNull();
    expect(section.querySelectorAll('button')).toHaveLength(1);
    expect(section.querySelector('button')?.textContent).toBe('Yeniden yükle');
    expect(host.textContent).not.toContain('Teslimat oluştur');
  });

  it('submits the OPEN_FIRST body from the prefilled sale items', async () => {
    const state: State = {
      continuity: continuity({ availableAction: 'OPEN_FIRST' }),
      continuityReads: 0,
      posts: [],
      respond: () => Response.json(receipt, { status: 201 }),
    };
    const { onCommitted } = await renderSection(state);
    const form = await openDrawer('Teslimat oluştur');
    await submitForm(form);

    expect(state.posts).toHaveLength(1);
    const body = state.posts[0]!;
    expect(body.clientActionId).toBe('action-1');
    expect(body.expectedVersion).toBe(7);
    expect(body).not.toHaveProperty('previousDeliveryId');
    expect(body).not.toHaveProperty('expectedPreviousVersion');
    expect(body).not.toHaveProperty('reason');
    expect(body).not.toHaveProperty('notDeliveredConfirmed');
    expect(body.delivery).toMatchObject({
      assignedTo: staffId,
      deliveryPurpose: 'SALE',
      items: [{ productId: 'product-1', quantity: 20 }],
    });
    const delivery = body.delivery as Record<string, unknown>;
    expect(new Date(String(delivery.scheduledAt)).toISOString()).toBe(delivery.scheduledAt);

    // The drawer closes before the page receipt and the canonical re-read.
    expect(host.querySelector('[data-sale-delivery-attempt-form="true"]')).toBeNull();
    expect(onCommitted).toHaveBeenCalledWith('Teslimat oluşturuldu · 2. teslimat denemesi');
  });

  it('requires a reason for a replacement and sends the chain tip', async () => {
    const state: State = {
      continuity: cancelledAttempt(),
      continuityReads: 0,
      posts: [],
      respond: () => Response.json(receipt, { status: 201 }),
    };
    await renderSection(state);
    const form = await openDrawer('Yeni teslimat denemesi oluştur');

    await submitForm(form);
    expect(state.posts).toHaveLength(0);
    expect(form.textContent).toContain('Yeni teslimat denemesi için gerekçe yazın.');
    expect(document.activeElement).toBe(form.querySelector('textarea'));

    const reason = form.querySelector('textarea')!;
    await fill(reason, '  Müşteri yerinde bulunamadı  ');
    await submitForm(form);

    expect(state.posts).toHaveLength(1);
    expect(state.posts[0]).toMatchObject({
      clientActionId: 'action-1',
      expectedVersion: 7,
      previousDeliveryId: 'delivery-1',
      expectedPreviousVersion: 4,
      reason: 'Müşteri yerinde bulunamadı',
    });
    expect(state.posts[0]).not.toHaveProperty('notDeliveredConfirmed');
  });

  it('reuses the zero confirmation for uncertain V3 history without claiming the job started', async () => {
    const state: State = {
      continuity: cancelledAttempt({ evidenceClass: 'NONE', confirmationRequired: true }),
      continuityReads: 0, posts: [], respond: () => Response.json(receipt, { status: 201 }),
    };
    await renderSection(state);
    const form = await openDrawer('Yeni teslimat denemesi oluştur');
    expect(form.textContent).toContain('Önceki teslimatın sonucu belirsiz');
    expect(form.textContent).not.toContain('Önceki teslimata başlanmış');
    expect(form.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(false);
  });

  it('keeps the submit disabled until the class-2 confirmation is checked', async () => {
    const state: State = {
      continuity: cancelledAttempt({
        evidenceClass: 'STARTED',
        confirmationRequired: true,
      }),
      continuityReads: 0,
      posts: [],
      respond: () => Response.json(receipt, { status: 201 }),
    };
    await renderSection(state);
    const form = await openDrawer('Yeni teslimat denemesi oluştur');

    expect(form.textContent).toContain('Önceki teslimata başlanmış · Teslim edilmiş ürün kaydı bulunmuyor');
    const checkbox = form.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    const label = form.querySelector(`label[for="${checkbox.id}"]`)!;
    expect(label.textContent).toBe(
      'Önceki denemede müşteriye hiçbir ürün teslim edilmediğini teyit ediyorum.',
    );
    expect(submitButton(form).disabled).toBe(true);
    // The gating checkbox sits directly above the actions it gates, and the
    // disabled submit points at its label as the reason.
    const confirmBlock = form.querySelector('.sale-delivery-attempt-confirm')!;
    expect(confirmBlock.nextElementSibling).toBe(form.querySelector('.form-actions'));
    expect(submitButton(form).getAttribute('aria-describedby')).toBe(label.id);

    await act(async () => {
      checkbox.click();
      await flush();
    });
    expect(checkbox.checked).toBe(true);
    expect(submitButton(form).disabled).toBe(false);
    expect(submitButton(form).getAttribute('aria-describedby')).toBeNull();

    await fill(form.querySelector('textarea')!, 'Yeniden teslimat');
    await submitForm(form);
    expect(state.posts).toHaveLength(1);
    expect(state.posts[0]!.notDeliveredConfirmed).toBe(true);
    expect(state.posts[0]!.reason).toBe('Yeniden teslimat');
  });

  it.each([
    ['VERSION_CONFLICT', 'Satış başka bir işlemle güncellendi.'],
    ['SALE_DELIVERY_ATTEMPTS_CHANGED', 'Teslim denemeleri bu sırada değişti.'],
    ['SALE_DELIVERY_OPEN_OR_COMPLETED', 'Bu satışta açık veya tamamlanmış bir teslim var.'],
    ['SALE_DELIVERY_CHAIN_CONFLICT', 'Teslim denemesi zinciri bu istekle çelişiyor.'],
    ['SALE_DELIVERY_RECONCILIATION_REQUIRED', 'Teslim geçmişi mutabakat gerektiriyor.'],
    ['SALE_DELIVERY_CONFIRMATION_REQUIRED', 'hiçbir ürün teslim edilmediğini teyit edin'],
    ['SALE_NOT_ELIGIBLE', 'Bu satış için yeni teslim denemesi açılamıyor'],
    ['SALE_DELIVERY_ATTEMPTS_DISABLED', 'Teslim denemesi özelliği bu kurulumda kapalı.'],
    ['DELIVERY_CHAIN_LIMIT', 'deneme sayısı teknik sınıra ulaştı'],
  ])('keeps the input and re-reads after %s', async (code, expected) => {
    const state: State = {
      continuity: continuity({ availableAction: 'OPEN_FIRST' }),
      continuityReads: 0,
      posts: [],
      respond: () => Response.json({ code, error: 'Server message' }, { status: 409 }),
    };
    const { onRefresh } = await renderSection(state);
    const form = await openDrawer('Teslimat oluştur');
    const note = form.querySelector<HTMLTextAreaElement>('textarea[id$="-note"]')!;
    await fill(note, 'Kapıda bırakıldı');
    const readsBefore = state.continuityReads;
    await submitForm(form);

    expect(state.posts).toHaveLength(1);
    expect(host.querySelector('[data-sale-delivery-attempt-form="true"]')).not.toBeNull();
    expect(form.querySelector<HTMLTextAreaElement>('textarea[id$="-note"]')!.value)
      .toBe('Kapıda bırakıldı');
    expect(form.textContent).toContain(expected);
    expect(state.continuityReads).toBeGreaterThan(readsBefore);
    expect(onRefresh).toHaveBeenCalledTimes(1);
    // Every new drawer message takes focus once it has mounted.
    expect(document.activeElement).toBe(form.querySelector('.sale-delivery-attempt-message'));
  });

  it('opens the acknowledgement controls for PAST_START_ACKNOWLEDGEMENT_REQUIRED and resubmits with a new key', async () => {
    const state: State = {
      continuity: continuity({ availableAction: 'OPEN_FIRST' }),
      continuityReads: 0,
      posts: [],
      respond: (index) => index === 0
        ? Response.json({
          code: 'PAST_START_ACKNOWLEDGEMENT_REQUIRED',
          error: 'Planlanan başlangıç geçti; müşteri onayı veya bekleme açıklaması zorunludur.',
        }, { status: 409 })
        : Response.json(receipt, { status: 201 }),
    };
    const { onCommitted } = await renderSection(state);
    const form = await openDrawer('Teslimat oluştur');
    const note = form.querySelector<HTMLTextAreaElement>('textarea[id$="-note"]')!;
    await fill(note, 'Geç teslim');
    await submitForm(form);

    expect(state.posts).toHaveLength(1);
    const ack = form.querySelector('.sale-delivery-ack');
    expect(ack).not.toBeNull();
    expect(ack!.textContent).toContain('Neden');
    expect(ack!.textContent).toContain('Onay açıklaması');
    // The first invalid control is the planned time the server rejected.
    expect(document.activeElement?.id).toMatch(/-scheduled-at$/);
    expect(note.value).toBe('Geç teslim');

    const code = ack!.querySelector<HTMLSelectElement>('select')!;
    await act(async () => {
      setNative(code, HTMLSelectElement.prototype, 'CUSTOMER_CONFIRMED_LATER_TIME');
      code.dispatchEvent(new Event('change', { bubbles: true }));
      await flush();
    });
    const text = ack!.querySelector<HTMLTextAreaElement>('textarea')!;
    await fill(text, 'Müşteri daha sonraki saati onayladı');
    await submitForm(form);

    expect(state.posts).toHaveLength(2);
    const second = state.posts[1]!;
    expect(second.clientActionId).not.toBe(state.posts[0]!.clientActionId);
    expect((second.delivery as Record<string, unknown>).pastStartAcknowledgement).toEqual({
      code: 'CUSTOMER_CONFIRMED_LATER_TIME',
      text: 'Müşteri daha sonraki saati onayladı',
    });
    expect(onCommitted).toHaveBeenCalledTimes(1);
  });

  it('focuses the planned time for ASSIGNMENT_WINDOW_TOO_SHORT', async () => {
    const state: State = {
      continuity: continuity({ availableAction: 'OPEN_FIRST' }),
      continuityReads: 0,
      posts: [],
      respond: () => Response.json({
        code: 'ASSIGNMENT_WINDOW_TOO_SHORT',
        error: 'Planlanan zaman kabul için çok kısa.',
        details: { fieldErrors: { 'delivery.scheduledAt': 'Planlanan zaman kabul için çok kısa.' } },
      }, { status: 409 }),
    };
    await renderSection(state);
    const form = await openDrawer('Teslimat oluştur');
    await submitForm(form);

    expect(state.posts).toHaveLength(1);
    expect(document.activeElement?.id).toMatch(/-scheduled-at$/);
    expect(form.textContent).toContain('Daha ileri bir teslim zamanı seçin');
  });

  it('shows CUSTOMER_INACTIVE as a drawer message without the approval toggle', async () => {
    const state: State = {
      continuity: continuity({ availableAction: 'OPEN_FIRST' }),
      continuityReads: 0,
      posts: [],
      respond: () => Response.json({
        code: 'CUSTOMER_INACTIVE',
        error: 'Pasif müşteri için iş oluşturulamaz.',
      }, { status: 409 }),
    };
    const { onRefresh } = await renderSection(state);
    const form = await openDrawer('Teslimat oluştur');
    const note = form.querySelector<HTMLTextAreaElement>('textarea[id$="-note"]')!;
    await fill(note, 'Kapıda bırakıldı');
    const readsBefore = state.continuityReads;
    await submitForm(form);

    expect(state.posts).toHaveLength(1);
    expect(form.textContent).toContain('Müşteri artık aktif değil');
    expect(form.textContent).not.toContain('Teslim işini kapat');
    expect(form.textContent).not.toContain('Teslim işi aç');
    expect(form.querySelector('input[id$="-enabled"]')).toBeNull();
    expect(note.value).toBe('Kapıda bırakıldı');
    expect(state.continuityReads).toBeGreaterThan(readsBefore);
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(form.querySelector('.sale-delivery-attempt-message'));
  });

  it('freezes the form with one reopen sentence when the chain changed', async () => {
    const state: State = {
      continuity: continuity({ availableAction: 'OPEN_FIRST' }),
      continuityReads: 0,
      posts: [],
      respond: () => Response.json({ code: 'VERSION_CONFLICT', error: 'x' }, { status: 409 }),
    };
    await renderSection(state);
    const form = await openDrawer('Teslimat oluştur');
    state.continuity = continuity({ availableAction: 'NONE', blockedReason: 'LIVE_ATTEMPT' });
    await submitForm(form);

    const text = form.querySelector('.sale-delivery-attempt-message')?.textContent ?? '';
    expect(text).toContain('Bu işlem artık geçerli değil');
    expect((text.match(/güncel durumu/g) ?? [])).toHaveLength(1);
    expect(submitButton(form).disabled).toBe(true);
  });

  it('drops the confirmation and freezes the form when the previous attempt id changed', async () => {
    const state: State = {
      continuity: cancelledAttempt({ evidenceClass: 'STARTED', confirmationRequired: true }),
      continuityReads: 0,
      posts: [],
      respond: () => Response.json({ code: 'VERSION_CONFLICT', error: 'x' }, { status: 409 }),
    };
    await renderSection(state);
    const form = await openDrawer('Yeni teslimat denemesi oluştur');
    const checkbox = form.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    await act(async () => {
      checkbox.click();
      await flush();
    });
    expect(checkbox.checked).toBe(true);
    const reason = form.querySelector('textarea')!;
    await fill(reason, 'Yeniden teslimat');

    // The re-read names a different previous attempt: the manager's
    // confirmation was about the old one, so it cannot carry over.
    state.continuity = cancelledAttempt({
      evidenceClass: 'STARTED',
      confirmationRequired: true,
      current: {
        attemptNumber: 2, id: 'delivery-2', version: 1, status: 'CANCELLED', scheduledAt: null,
      },
    });
    await submitForm(form);

    expect(state.posts).toHaveLength(1);
    expect(checkbox.checked).toBe(false);
    expect(submitButton(form).disabled).toBe(true);
    expect(form.querySelector('.sale-delivery-attempt-message')?.textContent)
      .toContain('Bu işlem artık geçerli değil');
    // The user's input stays visible; only the stale confirmation is dropped.
    expect(reason.value).toBe('Yeniden teslimat');
    expect(host.querySelector('[data-sale-delivery-attempt-form="true"]')).not.toBeNull();
  });

  it('drops the confirmation when the previous attempt version changed', async () => {
    const state: State = {
      continuity: cancelledAttempt({ evidenceClass: 'STARTED', confirmationRequired: true }),
      continuityReads: 0,
      posts: [],
      respond: () => Response.json({ code: 'VERSION_CONFLICT', error: 'x' }, { status: 409 }),
    };
    await renderSection(state);
    const form = await openDrawer('Yeni teslimat denemesi oluştur');
    const checkbox = form.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    await act(async () => {
      checkbox.click();
      await flush();
    });
    await fill(form.querySelector('textarea')!, 'Yeniden teslimat');

    // Same attempt id, newer version: the previous attempt itself moved.
    state.continuity = cancelledAttempt({
      evidenceClass: 'STARTED',
      confirmationRequired: true,
      current: {
        attemptNumber: 1, id: 'delivery-1', version: 5, status: 'CANCELLED', scheduledAt: null,
      },
    });
    await submitForm(form);

    expect(state.posts).toHaveLength(1);
    expect(checkbox.checked).toBe(false);
    expect(submitButton(form).disabled).toBe(true);
    expect(form.querySelector('.sale-delivery-attempt-message')?.textContent)
      .toContain('Bu işlem artık geçerli değil');
  });

  it('keeps the confirmation when only the sale version moved and resubmits at the fresh version', async () => {
    const state: State = {
      continuity: cancelledAttempt({ evidenceClass: 'STARTED', confirmationRequired: true }),
      continuityReads: 0,
      posts: [],
      respond: (index) => index === 0
        ? Response.json({ code: 'VERSION_CONFLICT', error: 'x' }, { status: 409 })
        : Response.json(receipt, { status: 201 }),
    };
    await renderSection(state);
    const form = await openDrawer('Yeni teslimat denemesi oluştur');
    const checkbox = form.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    await act(async () => {
      checkbox.click();
      await flush();
    });
    await fill(form.querySelector('textarea')!, 'Yeniden teslimat');

    // The previous attempt is unchanged; only the sale moved (e.g. a note
    // was added). The confirmation still describes the same attempt.
    state.continuity = cancelledAttempt({
      saleVersion: 9,
      evidenceClass: 'STARTED',
      confirmationRequired: true,
    });
    await submitForm(form);

    expect(state.posts).toHaveLength(1);
    expect(checkbox.checked).toBe(true);
    expect(submitButton(form).disabled).toBe(false);

    await submitForm(form);
    expect(state.posts).toHaveLength(2);
    const second = state.posts[1]!;
    expect(second.clientActionId).not.toBe(state.posts[0]!.clientActionId);
    expect(second.expectedVersion).toBe(9);
    expect(second.previousDeliveryId).toBe('delivery-1');
    expect(second.expectedPreviousVersion).toBe(4);
    expect(second.notDeliveredConfirmed).toBe(true);
  });

  it('keeps the newest continuity when a late conflict re-read resolves', async () => {
    const continuityResolvers: Array<(response: Response) => void> = [];
    let continuityReads = 0;
    const posts: Array<Record<string, unknown>> = [];
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(input), 'https://test.invalid').pathname;
      if (path === `/api/job-cards/${saleId}/delivery-continuity`) {
        continuityReads += 1;
        if (continuityReads === 1) {
          return Response.json(continuity({ availableAction: 'OPEN_FIRST' }));
        }
        return new Promise<Response>((resolve) => { continuityResolvers.push(resolve); });
      }
      if (path === '/api/staff') return Response.json(staff);
      if (path === '/api/products') {
        return Response.json({ items: [], total: 0, limit: 25, offset: 0 });
      }
      if (path === `/api/job-cards/${saleId}/delivery-attempts` && init?.method === 'POST') {
        posts.push(JSON.parse(String(init.body)) as Record<string, unknown>);
        return Response.json({ code: 'VERSION_CONFLICT', error: 'x' }, { status: 409 });
      }
      throw new Error(`Unexpected request: ${path}`);
    });
    vi.stubGlobal('fetch', fetch);
    const onCommitted = vi.fn(async () => {});
    const onRefresh = vi.fn(async () => true);
    const section = (refreshKey: number) => <SaleDeliverySection
      saleId={saleId}
      linkedDelivery={null}
      refreshKey={refreshKey}
      attemptSource={source}
      onCommitted={onCommitted}
      onActionStart={() => {}}
      onRefresh={onRefresh}
    />;
    await act(async () => {
      root.render(section(0));
      await flush(); await flush();
    });
    const form = await openDrawer('Teslimat oluştur');
    await fill(form.querySelector<HTMLTextAreaElement>('textarea[id$="-note"]')!, 'Kapıda bırakıldı');

    // The conflict starts the drawer's re-read (deferred). The page's own
    // canonical re-read bumps `refreshKey` in parallel and starts a newer one.
    await submitForm(form);
    expect(posts).toHaveLength(1);
    expect(continuityResolvers).toHaveLength(1);
    await act(async () => {
      root.render(section(1));
      await flush();
    });
    expect(continuityResolvers).toHaveLength(2);

    // The newer read answers first with a state that has no action...
    await act(async () => {
      continuityResolvers[1]!(Response.json(continuity({
        current: {
          attemptNumber: 1, id: 'delivery-1', version: 5, status: 'NEW', scheduledAt: null,
        },
        availableAction: 'NONE',
        blockedReason: 'LIVE_ATTEMPT',
      })));
      await flush(); await flush();
    });
    // ...and the older conflict re-read arrives late with the stale action.
    await act(async () => {
      continuityResolvers[0]!(Response.json(continuity({ availableAction: 'OPEN_FIRST' })));
      await flush(); await flush(); await flush();
    });

    // The stale answer never reaches the section or the drawer.
    const ready = host.querySelector('[data-sale-delivery-section="ready"]')!;
    expect(ready.querySelectorAll('button')).toHaveLength(0);
    expect(ready.textContent).not.toContain('Teslimat oluştur');
    expect(form.querySelector('.sale-delivery-attempt-message')?.textContent)
      .toContain('Bu işlem artık geçerli değil');
    expect(submitButton(form).disabled).toBe(true);
    expect(posts).toHaveLength(1);
  });

  it('freezes the form when the conflict re-read fails', async () => {
    const state: State = {
      continuity: continuity({ availableAction: 'OPEN_FIRST' }),
      continuityReads: 0,
      posts: [],
      respond: () => Response.json({ code: 'VERSION_CONFLICT', error: 'x' }, { status: 409 }),
    };
    await renderSection(state);
    const form = await openDrawer('Teslimat oluştur');
    const note = form.querySelector<HTMLTextAreaElement>('textarea[id$="-note"]')!;
    await fill(note, 'Kapıda bırakıldı');
    state.continuityError = true;
    await submitForm(form);

    expect(state.posts).toHaveLength(1);
    expect(form.querySelector('.sale-delivery-attempt-message')?.textContent)
      .toContain('Bu işlem artık geçerli değil');
    expect(submitButton(form).disabled).toBe(true);
    expect(note.value).toBe('Kapıda bırakıldı');
    // The section falls back to its failed-read state; no write is offered.
    const failed = host.querySelector('[data-sale-delivery-section="error"]')!;
    expect(failed).not.toBeNull();
    expect(failed.querySelector('button')?.textContent).toBe('Yeniden yükle');
  });

  it('uses attempt wording when every product is removed', async () => {
    const state: State = {
      continuity: continuity({ availableAction: 'OPEN_FIRST' }),
      continuityReads: 0,
      posts: [],
      respond: () => Response.json(receipt, { status: 201 }),
    };
    await renderSection(state);
    const form = await openDrawer('Teslimat oluştur');
    const remove = form.querySelector<HTMLButtonElement>('button[aria-label^="Kaldır:"]');
    expect(remove).not.toBeNull();
    await act(async () => {
      remove!.click();
      await flush();
    });
    expect(form.textContent).toContain('Teslim işi için en az bir ürün ekleyin.');
    expect(form.textContent).not.toContain('teslim işini kapatın');
  });

  it('freezes an uncertain outcome and retries with the same clientActionId', async () => {
    const state: State = {
      continuity: continuity({ availableAction: 'OPEN_FIRST' }),
      continuityReads: 0,
      posts: [],
      respond: (index) => {
        if (index === 0) throw new TypeError('network down');
        return Response.json(receipt, { status: 201 });
      },
    };
    const { onCommitted } = await renderSection(state);
    const form = await openDrawer('Teslimat oluştur');
    await submitForm(form);

    expect(state.posts).toHaveLength(1);
    expect(host.querySelector('[data-sale-delivery-attempt-form="true"]')).not.toBeNull();
    expect(form.textContent).toContain('İşlemin sonucu doğrulanamadı');
    const retry = submitButton(form);
    expect(retry.textContent).toBe('Tekrar dene');
    expect(retry.disabled).toBe(false);

    await submitForm(form);
    expect(state.posts).toHaveLength(2);
    expect(state.posts[1]).toEqual(state.posts[0]);
    expect(state.posts[1]!.clientActionId).toBe(state.posts[0]!.clientActionId);
    expect(onCommitted).toHaveBeenCalledTimes(1);
  });

  it('never suggests an unlinked delivery anywhere in the section or the drawer', async () => {
    const state: State = {
      continuity: cancelledAttempt({
        evidenceClass: 'STARTED',
        confirmationRequired: true,
        reconciliationRequired: true,
      }),
      continuityReads: 0,
      posts: [],
      respond: () => Response.json(receipt, { status: 201 }),
    };
    await renderSection(state);
    expect(host.textContent).not.toMatch(/bağsız|bağlantısız|unlinked/i);
    const form = await openDrawer('Yeni teslimat denemesi oluştur');
    expect(form.textContent).not.toMatch(/bağsız|bağlantısız|unlinked/i);
  });

  it('renders drawer footer actions in DOM order (Cancel before Submit)', async () => {
    const state: State = {
      continuity: continuity({ availableAction: 'OPEN_FIRST' }),
      continuityReads: 0,
      posts: [],
      respond: () => Response.json(receipt, { status: 201 }),
    };
    await renderSection(state);
    const form = await openDrawer('Teslimat oluştur');
    const buttons = Array.from(form.querySelectorAll<HTMLButtonElement>('.form-actions button'));
    expect(buttons.map((b) => b.textContent?.trim())).toEqual(['Vazgeç', 'Teslimat oluştur']);
    expect(buttons[0]?.className).toContain('secondary-button');
    expect(buttons[1]?.className).toContain('primary-button');
  });

  describe('UI-GUARD-001 phase 4: leaving the page with an open attempt', () => {
    const at = (router: { state: { location: { pathname: string } } }) => router.state.location.pathname;

    it('lets an untouched drawer leave and holds an edited one until the user decides', async () => {
      const state: State = { continuity: cancelledAttempt(), continuityReads: 0, posts: [], respond: () => Response.json(receipt, { status: 201 }) };
      const { router } = await renderSection(state, { guarded: true });
      const form = await openDrawer('Yeni teslimat denemesi oluştur');

      await leave(router!);
      expect(guardDialog()).toBeNull();
      expect(at(router!)).toBe(GUARD_ELSEWHERE);
      await act(async () => { void router!.navigate(`/jobs/${saleId}`); });

      await fill(form.querySelector('textarea')!, 'Müşteri yerinde bulunamadı');
      await leave(router!);
      expect(guardDialog()?.textContent).toContain('Kaydedilmemiş değişiklikler var');
      await clickGuard('Düzenlemeye devam et');
      expect(at(router!)).toBe(`/jobs/${saleId}`);
      expect(form.querySelector('textarea')!.value).toBe('Müşteri yerinde bulunamadı');

      // Clearing the input again leaves nothing to protect.
      await fill(form.querySelector('textarea')!, '');
      await leave(router!);
      expect(guardDialog()).toBeNull();
      expect(at(router!)).toBe(GUARD_ELSEWHERE);
    });

    it('holds a leave while the attempt is in flight and continues it once the server commits', async () => {
      let resolvePost: (response: Response) => void = () => {};
      const state: State = {
        continuity: continuity({ availableAction: 'OPEN_FIRST' }),
        continuityReads: 0,
        posts: [],
        respond: () => new Promise<Response>((resolve) => { resolvePost = resolve; }),
      };
      const { router, onCommitted } = await renderSection(state, { guarded: true });
      const form = await openDrawer('Teslimat oluştur');
      await submitForm(form);
      expect(state.posts).toHaveLength(1);

      await leave(router!);
      expect(guardDialog()?.textContent).toContain('Kayıt devam ediyor');
      await act(async () => {
        resolvePost(Response.json(receipt, { status: 201 }));
        await flush(); await flush(); await flush();
      });
      expect(onCommitted).toHaveBeenCalledTimes(1);
      expect(guardDialog()).toBeNull();
      expect(at(router!)).toBe(GUARD_ELSEWHERE);
    });

    it('warns that an unknown outcome cannot be retried from another page', async () => {
      const state: State = {
        continuity: continuity({ availableAction: 'OPEN_FIRST' }),
        continuityReads: 0,
        posts: [],
        respond: () => { throw new TypeError('network down'); },
      };
      const { router } = await renderSection(state, { guarded: true });
      const form = await openDrawer('Teslimat oluştur');
      await submitForm(form);
      expect(form.textContent).toContain('İşlemin sonucu doğrulanamadı');

      await leave(router!);
      expect(guardDialog()?.textContent).toContain('Kaydın sonucu doğrulanamadı');
      await clickGuard('Sayfada kal');
      expect(at(router!)).toBe(`/jobs/${saleId}`);
      expect(submitButton(form).textContent).toBe('Tekrar dene');
    });
  });
});
