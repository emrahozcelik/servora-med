/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { App } from '../src/App';
import { changePassword } from '../src/services/api';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const key = 'opnex.rememberedEmail';
const email = 'ayse.yilmaz@example.test';
const user = { id: '42', organizationId: 'org', email, name: 'Real Name', role: 'STAFF',
  mustChangePassword: true, avatarVersion: 'private-version' };
const success = { ok: true, status: 200, json: async () => ({ user }) };
const denied = { ok: false, status: 401, json: async () => ({}) };
const send = vi.fn();
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  const entries = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    get length() { return entries.size; },
    getItem: (name: string) => entries.get(name) ?? null,
    setItem: (name: string, value: string) => entries.set(name, value),
    removeItem: (name: string) => entries.delete(name),
  });
  send.mockReset();
  vi.stubGlobal('fetch', send);
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function render(checkSession = false) {
  await act(async () => root.render(<MemoryRouter>
    <App initialUser={checkSession ? undefined : null} />
  </MemoryRouter>));
}
function input(id: string) { return container.querySelector<HTMLInputElement>('#' + id)!; }
async function submit() {
  await act(async () => {
    container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
}

it('makes no account lookup and stores only the authenticated email after an explicit opt-in', async () => {
  await render();
  expect(input('remember-account').checked).toBe(false);
  input('email').value = email.toUpperCase();
  input('email').dispatchEvent(new Event('input', { bubbles: true }));
  input('password').value = 'test-password';
  input('remember-account').click();
  expect(input('remember-me').checked).toBe(false);
  expect(localStorage.length).toBe(0);
  expect(send).not.toHaveBeenCalled();
  send.mockResolvedValue(success);
  await submit();
  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0]![0]).toBe('/api/auth/login');
  expect(JSON.parse(send.mock.calls[0]![1].body)).toEqual({
    email: email.toUpperCase(), password: 'test-password', rememberMe: false,
  });
  expect(localStorage.length).toBe(1);
  expect(localStorage.getItem(key)).toBe(email);
});

it('keeps the remembered account on a fresh page with an expired session and never fetches a photo', async () => {
  localStorage.setItem(key, email);
  send.mockResolvedValue(denied);
  await render(true);
  expect(send.mock.calls.map(([path]) => path)).toEqual(['/api/auth/me']);
  expect(container.querySelector('.account-preview')?.textContent).toBe('AY' + email);
  expect(container.querySelector('.account-preview img')).toBeNull();
  expect(localStorage.getItem(key)).toBe(email);
});

it('keeps the address through rejected and offline login, then clears on success without consent', async () => {
  localStorage.setItem(key, email);
  await render();
  expect(input('remember-account').checked).toBe(false);
  input('remember-me').click();
  send.mockResolvedValueOnce(denied).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(success);
  await submit();
  expect(localStorage.getItem(key)).toBe(email);
  await submit();
  expect(localStorage.getItem(key)).toBe(email);
  await submit();
  expect(localStorage.getItem(key)).toBeNull();
});

it.each(['Farklı hesapla giriş yap', 'Bu cihazdan kaldır'])('clears email and credentials on %s', async label => {
  localStorage.setItem(key, email);
  await render();
  input('password').value = 'private';
  input('remember-account').click();
  const action = [...container.querySelectorAll('button')].find(button => button.textContent === label)!;
  await act(async () => action.click());
  expect(input('email').value).toBe('');
  expect(input('password').value).toBe('');
  expect(input('remember-account').checked).toBe(false);
  expect(container.textContent).not.toContain(email);
  expect(localStorage.getItem(key)).toBeNull();
  expect(send).not.toHaveBeenCalled();
});

it('forgets the previous account when another authenticated identity loads', async () => {
  localStorage.setItem(key, 'previous@example.test');
  send.mockResolvedValue(success);
  await render(true);
  expect(localStorage.getItem(key)).toBeNull();
  expect(container.textContent).not.toContain('previous@example.test');
});

it('clears only after a successful password change', async () => {
  localStorage.setItem(key, email);
  const update = () => changePassword({ currentPassword: 'current', newPassword: 'changed' });
  send.mockResolvedValueOnce(denied).mockResolvedValueOnce({ ok: true, status: 204 });
  await expect(update()).rejects.toThrow();
  expect(localStorage.getItem(key)).toBe(email);
  await update();
  expect(localStorage.getItem(key)).toBeNull();
});

it('uses normal sign-in when storage is unavailable and still accepts login', async () => {
  vi.stubGlobal('localStorage', undefined);
  await render();
  input('email').value = email;
  input('remember-account').click();
  send.mockResolvedValue(success);
  await submit();
  expect(container.querySelector('#password-change-title')).not.toBeNull();
});

it('drops a stale preview and clears the password when another tab changes accounts', async () => {
  localStorage.setItem(key, email);
  await render();
  input('password').value = 'private';
  localStorage.setItem(key, 'different@example.test');
  await act(async () => { window.dispatchEvent(new StorageEvent('storage', { key })); });
  expect(input('password').value).toBe('');
  expect(input('email').value).toBe('');
  expect(container.textContent).not.toContain(email);
  expect(localStorage.getItem(key)).toBe('different@example.test');
});

it('does not turn a storage write failure into a failed login', async () => {
  vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('quota'); });
  await render();
  input('email').value = email;
  input('remember-account').click();
  send.mockResolvedValue(success);
  await submit();
  expect(container.querySelector('#password-change-title')).not.toBeNull();
  expect(localStorage.getItem(key)).toBeNull();
});

it('reports blocked removal without keeping the preview or submitting a login', async () => {
  localStorage.setItem(key, email);
  vi.spyOn(localStorage, 'removeItem').mockImplementation(() => { throw new Error('blocked'); });
  await render();
  const remove = container.querySelector<HTMLButtonElement>('.account-actions button:last-child')!;
  await act(async () => remove.click());
  expect(input('email').value).toBe('');
  expect(container.querySelector('[role="alert"]')?.textContent).toContain('Kayıt silinemedi');
  expect(send).not.toHaveBeenCalled();
});

it('only saves the replacement after successful sign-in and a new opt-in', async () => {
  localStorage.setItem(key, 'old@example.test');
  await render();
  await act(async () => container.querySelector<HTMLButtonElement>('.account-actions button')!.click());
  input('email').value = email;
  input('remember-account').click();
  send.mockResolvedValueOnce(denied).mockResolvedValueOnce(success);
  await submit();
  expect(localStorage.getItem(key)).toBeNull();
  await submit();
  expect(localStorage.getItem(key)).toBe(email);
  expect(container.textContent).not.toContain('old@example.test');
});
