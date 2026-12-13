/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ContactCreateForm, ContactDetailView, ContactListView, contactFieldsFromFormData,
  contactMutationErrorMessage } from '../src/ContactManagement';
import { ApiError } from '../src/services/api';
import type { Contact } from '../src/services/crm-api';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const primary: Contact = { id: 'contact-1', organizationId: 'org-1', customerId: 'customer-1', name: 'Dr. Ayşe',
  title: 'Doktor', phone: '05000000000', email: null, isPrimary: true, isActive: true, version: 2 };
const secondary: Contact = { ...primary, id: 'contact-2', name: 'Selin Ak', title: 'Sekreter', isPrimary: false, version: 1 };
const inactiveSecondary: Contact = { ...secondary, id: 'contact-3', name: 'Pasif Kişi', isActive: false };

describe('Contact management', () => {
  it('renders loading, empty, retryable error, and structured ready states without open/status chrome', () => {
    expect(renderToStaticMarkup(<ContactListView state={{ kind: 'loading' }} canManage={false} onRetry={() => {}} onCreate={() => {}} />)).toContain('aria-busy="true"');
    expect(renderToStaticMarkup(<ContactListView state={{ kind: 'ready', contacts: [] }} canManage onRetry={() => {}} onCreate={() => {}} />)).toContain('Henüz ilgili kişi yok');
    expect(renderToStaticMarkup(<ContactListView state={{ kind: 'ready', contacts: [] }} canManage onRetry={() => {}} onCreate={() => {}} />)).toContain('İlk ilgili kişiyi ekleyin.');
    const noManage = renderToStaticMarkup(<ContactListView state={{ kind: 'ready', contacts: [] }} canManage={false} onRetry={() => {}} onCreate={() => {}} />);
    expect(noManage).toContain('Henüz ilgili kişi yok');
    expect(noManage).not.toContain('ekleyin');
    const error = renderToStaticMarkup(<ContactListView state={{ kind: 'error', message: 'Yüklenemedi.', retryable: true }} canManage onRetry={() => {}} onCreate={() => {}} />);
    expect(error).toContain('role="alert"'); expect(error).toContain('Tekrar dene');
    const ready = renderToStaticMarkup(<MemoryRouter><ContactListView state={{ kind: 'ready', contacts: [primary, secondary] }} canManage
      onRetry={() => {}} onCreate={() => {}} /></MemoryRouter>);
    expect(ready).toContain('Dr. Ayşe'); expect(ready).toContain('Birincil kişi'); expect(ready).toContain('Selin Ak');
    expect(ready).toContain('contact-title-link');
    expect(ready).toContain('contact-list-card');
    expect(ready).not.toContain('Kaydı aç');
    expect(ready).not.toContain('Aktif');
    expect(ready).not.toContain('Pasif');
    expect(ready).not.toContain('customer-notes');
  });

  it('keeps title links for Staff read-only viewers', () => {
    const ready = renderToStaticMarkup(<MemoryRouter><ContactListView state={{ kind: 'ready', contacts: [primary] }} canManage={false}
      onRetry={() => {}} onCreate={() => {}} /></MemoryRouter>);
    expect(ready).toContain('contact-title-link');
    expect(ready).toContain('/customers/customer-1/contacts/contact-1');
    expect(ready).not.toContain('İlgili kişi ekle');
  });

  it('shows primary status once, without a repeated contact eyebrow or an empty secondary slot', () => {
    for (const contact of [primary, secondary]) {
      const html = renderToStaticMarkup(<ContactDetailView contact={contact} customerName="Demo Klinik" pending={false}
        error="" notice="" onBack={() => {}} onSave={() => {}} onMakePrimary={() => {}} />);
      const doc = new DOMParser().parseFromString(html, 'text/html');
      expect(doc.querySelectorAll('.record-status')).toHaveLength(contact.isPrimary ? 1 : 0);
      expect(doc.querySelector('.page-header-eyebrow')).toBeNull();
      expect(doc.querySelector('h1')?.textContent).toBe(contact.name);
      expect(doc.querySelector('#contact-fields-title')?.textContent).toBe('İlgili kişi bilgileri');
    }
  });

  it('separates editable fields from primary command without lifecycle actions', () => {
    const html = renderToStaticMarkup(<ContactDetailView contact={secondary} customerName="Demo Klinik" pending={false}
      error="" notice="" onBack={() => {}} onSave={() => {}} onMakePrimary={() => {}} />);
    expect(html).toContain('İlgili kişi bilgileri'); expect(html).toContain('Bilgileri kaydet');
    expect(html).toContain('Birincil kişi yap');
    expect(html).not.toContain('İlgili kişiyi pasifleştir');
    expect(html).not.toContain('İlgili kişiyi aktifleştir');
    expect(html).not.toMatch(/name="isPrimary"/); expect(html).not.toMatch(/name="isActive"/);
  });

  it('uses form-actions with Cancel-before-Save DOM order in ContactDetailView edit form', () => {
    const html = renderToStaticMarkup(<ContactDetailView contact={secondary} customerName="Demo Klinik" pending={false}
      error="" notice="" onBack={() => {}} onSave={() => {}} onMakePrimary={() => {}} />);
    // Contact edit form carries record-form so compact column CSS can reach it.
    expect(html).toContain('class="record-form"');
    // Exactly one form-actions region inside the edit form.
    const formActionsMatches = [...html.matchAll(/class="form-actions"/g)];
    expect(formActionsMatches).toHaveLength(1);
    // Cancel (secondary, type=button) before Save (primary, type=submit) in DOM.
    const cancelIdx = html.indexOf('secondary-button');
    const saveIdx = html.indexOf('primary-button');
    expect(cancelIdx).toBeGreaterThan(0);
    expect(saveIdx).toBeGreaterThan(cancelIdx);
    const cancelTag = html.slice(cancelIdx - 10, cancelIdx + 60);
    expect(cancelTag).toContain('type="button"');
    const saveTag = html.slice(saveIdx - 10, saveIdx + 60);
    expect(saveTag).toContain('type="submit"');
  });

  it('hides primary command for inactive contacts', () => {
    const html = renderToStaticMarkup(<ContactDetailView contact={inactiveSecondary} customerName="Demo Klinik" pending={false}
      error="" notice="" onBack={() => {}} onSave={() => {}} onMakePrimary={() => {}} />);
    expect(html).not.toContain('Birincil kişi yap');
    expect(html).not.toContain('Birincil kişi</h2>');
  });

  it('builds Contact PATCH data without lifecycle fields', () => {
    const data = new FormData(); data.set('name', ' Selin Ak '); data.set('title', 'Satın Alma'); data.set('isPrimary', 'true');
    expect(contactFieldsFromFormData(data, 3)).toEqual({ expectedVersion: 3, name: 'Selin Ak', title: 'Satın Alma', phone: null, email: null });
  });

  it('maps version conflicts to actionable copy', () => {
    expect(contactMutationErrorMessage(new ApiError(409, 'VERSION_CONFLICT', 'Güncel değil.'))).toContain('formdaki değişiklikleriniz korunuyor');
  });

  it('blocks stale resubmission behind reload and keeps a permanent focus target for make-primary', () => {
    const html = renderToStaticMarkup(<ContactDetailView contact={secondary} customerName="Demo Klinik" pending={false}
      error="Kayıt güncellendi." notice="" conflict onBack={() => {}} onSave={() => {}}
      onMakePrimary={() => {}} onReloadCurrent={() => {}} />);
    expect(html).toContain('value="Selin Ak"'); expect(html).toContain('Değişiklikleri karşılaştır');
    expect(html).toMatch(/class="record-section record-commands"[^>]*tabindex="-1"/);
  });

  it('moves focus into the inline Contact form when it opens', () => {
    const html = renderToStaticMarkup(<ContactCreateForm pending={false} error="" onCancel={() => {}} onSubmit={() => {}} />);
    expect(html).toContain('autofocus=""');
  });

  it('marks only Ad soyad as required and pairs the fields in two rows', () => {
    const html = renderToStaticMarkup(<ContactDetailView contact={secondary} customerName="Demo Klinik" pending={false}
      error="" notice="" onBack={() => {}} onSave={() => {}} onMakePrimary={() => {}} />);
    expect([...html.matchAll(/class="customer-form-pair"/g)]).toHaveLength(2);
    expect([...html.matchAll(/· Zorunlu/g)]).toHaveLength(1);
    expect(html).toMatch(/Ad soyad <span class="field-required-tag">· Zorunlu<\/span>/);
    expect(html).not.toMatch(/Görev veya unvan <span class="field-required-tag"/);
    expect(html).not.toMatch(/Telefon <span class="field-required-tag"/);
    expect(html).not.toMatch(/E-posta <span class="field-required-tag"/);
    // No premature field errors before the first submit.
    expect(html).not.toContain('class="field-error"');
    expect(html).not.toContain('aria-invalid');
  });

  it('shows the pending save label instead of the idle label', () => {
    const html = renderToStaticMarkup(<ContactDetailView contact={secondary} customerName="Demo Klinik" pending
      error="" notice="" onBack={() => {}} onSave={() => {}} onMakePrimary={() => {}} />);
    expect(html).toContain('Kaydediliyor…');
    expect(html).not.toContain('Bilgileri kaydet');
  });
});

describe('Contact edit form validation', () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  async function renderDetail(contact: Contact = secondary) {
    const onSave = vi.fn((event: Event) => event.preventDefault());
    await act(async () => root.render(
      <ContactDetailView contact={contact} customerName="Demo Klinik" pending={false}
        error="" notice="" onBack={() => {}} onSave={onSave} onMakePrimary={() => {}} />,
    ));
    const form = container.querySelector('form.record-form') as HTMLFormElement;
    return { onSave, form };
  }

  function control<T extends Element>(selector: string) {
    return container.querySelector(selector) as T;
  }

  /** Mirrors real typing: native value setter + bubbling input event. */
  function typeInto(element: HTMLInputElement, value: string) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
  }

  it('rejects a whitespace-only name before any save and focuses it', async () => {
    const { onSave, form } = await renderDetail();
    const name = control<HTMLInputElement>('#contact-name');
    name.value = '   ';

    await act(async () => form.requestSubmit());

    expect(onSave).not.toHaveBeenCalled();
    expect(control<HTMLElement>('#contact-name-error').textContent).toBe('Ad soyad zorunludur.');
    expect(name.getAttribute('aria-invalid')).toBe('true');
    expect(name.getAttribute('aria-describedby')).toBe('contact-name-error');
    expect(control<HTMLInputElement>('#contact-email').getAttribute('aria-invalid')).toBeNull();
    expect(document.activeElement).toBe(name);
  });

  it('clears the name error as soon as the field is edited', async () => {
    const { form } = await renderDetail();
    const name = control<HTMLInputElement>('#contact-name');
    name.value = '';
    await act(async () => form.requestSubmit());
    expect(control<HTMLElement>('#contact-name-error')).not.toBeNull();

    await act(async () => typeInto(name, 'Selin Ak'));

    expect(container.querySelector('#contact-name-error')).toBeNull();
    expect(name.getAttribute('aria-invalid')).toBeNull();
    expect(name.getAttribute('aria-describedby')).toBeNull();
  });

  it('rejects an invalid email, marks only that field and focuses it', async () => {
    const { onSave, form } = await renderDetail();
    const email = control<HTMLInputElement>('#contact-email');
    email.value = 'selin.ak';

    await act(async () => form.requestSubmit());

    expect(onSave).not.toHaveBeenCalled();
    expect(control<HTMLElement>('#contact-email-error').textContent).toBe('Geçerli bir e-posta adresi girin.');
    expect(email.getAttribute('aria-invalid')).toBe('true');
    expect(email.getAttribute('aria-describedby')).toBe('contact-email-error');
    expect(control<HTMLInputElement>('#contact-name').getAttribute('aria-invalid')).toBeNull();
    expect(container.querySelector('#contact-name-error')).toBeNull();
    expect(document.activeElement).toBe(email);
  });

  it('submits empty optional fields as conscious nulls', async () => {
    const filled: Contact = { ...secondary, title: 'Sekreter', phone: '05000000000', email: 'sekreter@example.test' };
    const { onSave, form } = await renderDetail(filled);
    (control<HTMLInputElement>('#contact-title')).value = '';
    (control<HTMLInputElement>('#contact-phone')).value = '';
    (control<HTMLInputElement>('#contact-email')).value = '';

    await act(async () => form.requestSubmit());

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(contactFieldsFromFormData(new FormData(form), filled.version)).toEqual({
      expectedVersion: filled.version,
      name: 'Selin Ak',
      title: null,
      phone: null,
      email: null,
    });
  });

  it('rejects a name and an invalid email together, focusing the first invalid field', async () => {
    const { onSave, form } = await renderDetail();
    (control<HTMLInputElement>('#contact-name')).value = '';
    (control<HTMLInputElement>('#contact-email')).value = 'bozuk';

    await act(async () => form.requestSubmit());

    expect(onSave).not.toHaveBeenCalled();
    expect(control<HTMLElement>('#contact-name-error')).not.toBeNull();
    expect(control<HTMLElement>('#contact-email-error')).not.toBeNull();
    expect(document.activeElement).toBe(control<HTMLInputElement>('#contact-name'));
  });

  it('clears field validation errors when formRevision increments after a reload', async () => {
    const onSave = vi.fn();
    await act(async () => root.render(
      <ContactDetailView
        contact={secondary}
        customerName="Demo Klinik"
        pending={false}
        error=""
        notice=""
        formRevision={0}
        onBack={() => {}}
        onSave={onSave}
        onMakePrimary={() => {}}
      />,
    ));
    (control<HTMLInputElement>('#contact-name')).value = '   ';
    await act(async () => (container.querySelector('form.record-form') as HTMLFormElement).requestSubmit());
    expect(container.querySelector('#contact-name-error')).not.toBeNull();

    await act(async () => root.render(
      <ContactDetailView
        contact={secondary}
        customerName="Demo Klinik"
        pending={false}
        error=""
        notice=""
        formRevision={1}
        onBack={() => {}}
        onSave={onSave}
        onMakePrimary={() => {}}
      />,
    ));
    expect(container.querySelector('#contact-name-error')).toBeNull();
    expect(control<HTMLInputElement>('#contact-name').getAttribute('aria-invalid')).toBeNull();
  });
});

describe('Contact list card interaction', () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  async function renderList(canManage: boolean, onOpenContact = vi.fn()) {
    await act(async () => root.render(
      <MemoryRouter>
        <ContactListView
          state={{ kind: 'ready', contacts: [secondary] }}
          canManage={canManage}
          onRetry={() => {}}
          onCreate={() => {}}
          onOpenContact={onOpenContact}
        />
      </MemoryRouter>,
    ));
    return onOpenContact;
  }

  it('opens contact detail from empty card area for managers', async () => {
    const onOpenContact = await renderList(true);
    const card = container.querySelector('.contact-list-card') as HTMLElement;
    const title = container.querySelector('.contact-title-link') as HTMLAnchorElement;
    expect(title.getAttribute('href')).toBe('/customers/customer-1/contacts/contact-2');
    expect(card.getAttribute('tabindex')).toBeNull();

    await act(async () => card.click());
    expect(onOpenContact).toHaveBeenCalledWith('customer-1', 'contact-2');

    onOpenContact.mockClear();
    await act(async () => title.click());
    expect(onOpenContact).not.toHaveBeenCalled();
  });

  it('opens contact detail from empty card area for staff viewers', async () => {
    const onOpenContact = await renderList(false);
    expect(container.querySelector('.contact-title-link')).toBeTruthy();
    await act(async () => (container.querySelector('.contact-list-card') as HTMLElement).click());
    expect(onOpenContact).toHaveBeenCalledWith('customer-1', 'contact-2');
  });
});
