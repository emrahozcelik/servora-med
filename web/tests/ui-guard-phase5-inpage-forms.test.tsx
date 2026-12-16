/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CustomerEnrichmentForm } from '../src/CustomerEnrichmentForm';
import type { CustomerDetail } from '../src/services/crm-api';
import { clickGuard, GUARD_ELSEWHERE, guardDialog, leave, renderInGuardedRouter } from './unsaved-guard-router';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const customer: CustomerDetail = {
  id: 'customer-1', organizationId: 'org-1', name: 'Örnek Klinik', customerType: 'clinic', taxNumber: null,
  phone: '0312 000 00 00', email: null, city: 'Ankara', district: null, address: null,
  assignedStaffUserId: 'staff-1', assignedStaffName: 'Ayşe', status: 'active', version: 1, contacts: [],
  primaryContact: null, hasOperationHistory: false, openJobCount: 0, completedJobCount: 0,
};

describe('UI-GUARD-001 phase 5: an in-page form keyed by the record pathname', () => {
  const path = '/customers/customer-1';
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => { host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

  async function renderForm(pending = false) {
    return renderInGuardedRouter(root, `${path}?history=all`,
      <CustomerEnrichmentForm customer={customer} pending={pending} blocked={false} onSave={(event) => event.preventDefault()} onCancel={() => {}} />);
  }
  async function typeEmail(value: string) {
    const field = host.querySelector<HTMLInputElement>('#enrichment-email')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, value);
      field.dispatchEvent(new Event('input', { bubbles: true }));
      // Uncontrolled fields are measured in the next task (form-changes.ts).
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  it('keeps focusing the phone field through the merged form ref', async () => {
    await renderForm();
    expect((document.activeElement as HTMLInputElement | null)?.name).toBe('phone');
  });

  it('holds a leave to another page but not a view change on the same record', async () => {
    const router = await renderForm();
    await typeEmail('info@ornek-klinik.test');
    await act(async () => { void router.navigate(`${path}?history=done`); });
    expect(guardDialog()).toBeNull();
    expect(router.state.location.search).toBe('?history=done');

    await leave(router);
    expect(guardDialog()?.textContent).toContain('Kaydedilmemiş değişiklikler var');
    await clickGuard('Kaydetmeden ayrıl');
    expect(router.state.location.pathname).toBe(GUARD_ELSEWHERE);
  });

  it('lets an untouched form leave', async () => {
    const router = await renderForm();
    await leave(router);
    expect(guardDialog()).toBeNull();
    expect(router.state.location.pathname).toBe(GUARD_ELSEWHERE);
  });
});
