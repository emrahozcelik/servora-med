/** @vitest-environment jsdom */
import { act, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ContactDetailView } from '../src/ContactManagement';
import type { CurrentUser } from '../src/services/api';
import type { Contact } from '../src/services/crm-api';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const admin: CurrentUser = { id: 'admin-1', organizationId: 'org-1', name: 'Admin', email: 'a@a.com', role: 'ADMIN', mustChangePassword: false, isActive: true, version: 1, capabilities: { overviewDashboard: true, calendar: true, messaging: true }, support: { displayLabel: 'Destek', email: null, helpUrl: null } };
const manager: CurrentUser = { ...admin, id: 'manager-1', role: 'MANAGER' };
const staff: CurrentUser = { ...admin, id: 'staff-1', role: 'STAFF' };

const baseContact: Contact = { id: 'contact-1', organizationId: 'org-1', customerId: 'customer-1', name: 'Dr. Ayşe', title: 'Doktor', phone: null, email: null, isPrimary: false, isActive: true, version: 1 };

describe('Contact delete UI', () => {
  it('ADMIN pristine shows Kalıcı olarak sil', () => {
    const pristine = { ...baseContact, hasOperationHistory: false };
    const html = renderToStaticMarkup(<ContactDetailView contact={pristine} customerName="Klinik" pending={false} error="" notice="" user={admin} canManage onBack={() => {}} onSave={() => {}} onMakePrimary={() => {}} />);
    expect(html).toContain('Kalıcı olarak sil');
    expect(html).toContain('Kalıcı silme');
  });

  it('ADMIN pristine primary also shows delete', () => {
    const primaryPristine = { ...baseContact, isPrimary: true, hasOperationHistory: false };
    const html = renderToStaticMarkup(<ContactDetailView contact={primaryPristine} customerName="Klinik" pending={false} error="" notice="" user={admin} canManage onBack={() => {}} onSave={() => {}} onMakePrimary={() => {}} />);
    expect(html).toContain('Kalıcı olarak sil');
  });

  it('ADMIN referenced is non-actionable with explanation', () => {
    const referenced = { ...baseContact, hasOperationHistory: true };
    const html = renderToStaticMarkup(<ContactDetailView contact={referenced} customerName="Klinik" pending={false} error="" notice="" user={admin} canManage onBack={() => {}} onSave={() => {}} onMakePrimary={() => {}} />);
    expect(html).toContain('Bu kişi operasyon geçmişinde kullanıldığı');
    // no actionable delete button
    expect(html.match(/Kalıcı olarak sil/g) ?? []).toHaveLength(0);
    // ensure blocked section not showing button
    expect(html).not.toMatch(/<button[^>]*>Kalıcı olarak sil<\/button>/);
  });

  it('MANAGER pristine does not show permanent delete', () => {
    const pristine = { ...baseContact, hasOperationHistory: false };
    const html = renderToStaticMarkup(<ContactDetailView contact={pristine} customerName="Klinik" pending={false} error="" notice="" user={manager} canManage onBack={() => {}} onSave={() => {}} onMakePrimary={() => {}} />);
    expect(html).not.toContain('Kalıcı olarak sil');
  });

  it('STAFF does not show permanent delete', () => {
    const pristine = { ...baseContact, hasOperationHistory: false };
    const html = renderToStaticMarkup(<ContactDetailView contact={pristine} customerName="Klinik" pending={false} error="" notice="" user={staff} canManage={false} onBack={() => {}} onSave={() => {}} onMakePrimary={() => {}} />);
    expect(html).not.toContain('Kalıcı olarak sil');
  });

  it('confirmation copy names the verified contact, linked customer, irreversibility, history rule, and customer preservation', () => {
    const pristine = { ...baseContact, hasOperationHistory: false };
    const html = renderToStaticMarkup(<ContactDetailView contact={pristine} customerName="Anadolu Dental Polikliniği" pending={false} error="" notice="" user={admin} canManage deletePending={false} deleteConfirmOpen onBack={() => {}} onSave={() => {}} onMakePrimary={() => {}} onDelete={() => {}} onDeleteConfirmOpenChange={() => {}} />);
    expect(html).toContain('İlgili kişi silinsin mi?');
    expect(html).toContain('Dr. Ayşe');
    expect(html).toContain('Anadolu Dental Polikliniği');
    expect(html).toContain('Bu işlem geri alınamaz.');
    expect(html).toContain('Yalnızca operasyon geçmişinde kullanılmamış kişiler silinebilir.');
    expect(html).toContain('Müşteri kaydı korunur.');
    const cancelIndex = html.indexOf('>Vazgeç</button>');
    const confirmIndex = html.indexOf('>Kalıcı olarak sil</button>');
    expect(cancelIndex).toBeGreaterThan(-1);
    expect(confirmIndex).toBeGreaterThan(cancelIndex);
  });

  it('focuses Vazgeç on open and restores focus to Kalıcı olarak sil on Escape without deleting', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const root: Root = createRoot(host);
    const onDelete = vi.fn();
    const pristine = { ...baseContact, hasOperationHistory: false };

    function Harness() {
      const [open, setOpen] = useState(false);
      const triggerRef = useRef<HTMLButtonElement>(null);
      return (
        <ContactDetailView
          contact={pristine}
          customerName="Anadolu Dental Polikliniği"
          pending={false}
          error=""
          notice=""
          user={admin}
          canManage
          deletePending={false}
          deleteConfirmOpen={open}
          onDeleteConfirmOpenChange={setOpen}
          deleteTriggerRef={triggerRef}
          onBack={() => {}}
          onSave={() => {}}
          onMakePrimary={() => {}}
          onDelete={onDelete}
        />
      );
    }

    try {
      await act(async () => { root.render(<Harness />); });
      const trigger = Array.from(host.querySelectorAll<HTMLButtonElement>('button'))
        .find((b) => b.textContent?.trim() === 'Kalıcı olarak sil')!;
      await act(async () => { trigger.focus(); trigger.click(); });

      const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
      expect(dialog).not.toBeNull();
      const buttons = Array.from(dialog.querySelectorAll<HTMLButtonElement>('.product-dialog-actions > button'));
      expect(buttons.map((b) => b.textContent?.trim())).toEqual(['Vazgeç', 'Kalıcı olarak sil']);
      expect(document.activeElement).toBe(buttons[0]);

      await act(async () => {
        dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      });
      await act(async () => { await Promise.resolve(); });
      expect(host.querySelector('[role="dialog"]')).toBeNull();
      expect(document.activeElement).toBe(trigger);
      expect(onDelete).not.toHaveBeenCalled();
    } finally {
      await act(async () => { root.unmount(); });
      host.remove();
    }
  });
});
