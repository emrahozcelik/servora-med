/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { PasswordInput } from '../src/ui/PasswordInput';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it.each(['currentPassword', 'newPassword', 'confirmation', 'temporaryPassword'] as const)(
  'preserves the autofill target, label and value when toggling %s', async name => {
    const form = document.createElement('form');
    document.body.append(form);
    const root = createRoot(form);
    const submit = vi.fn((event: Event) => event.preventDefault());
    form.addEventListener('submit', submit);
    const render = (disabled = false) => <><label htmlFor="pw">Parola</label>
      <PasswordInput id="pw" name={name} required minLength={12} maxLength={128}
        aria-describedby="hint" disabled={disabled} /><span id="hint">Kural</span>
      <button type="submit">Kaydet</button></>;
    try {
      await act(async () => root.render(render()));
      const input = form.querySelector('input')!;
      const button = form.querySelector('button')!;
      expect(input.type).toBe('password');
      expect(input.autocomplete).toBe(name === 'currentPassword' ? 'current-password' : 'new-password');
      expect(input.labels?.[0].textContent).toBe('Parola');
      expect(button.getAttribute('aria-controls')).toBe(input.id);
      expect(button.getAttribute('aria-label')).toContain('göster');
      input.value = 'test-only-value';
      button.focus();
      await act(async () => button.click());
      expect(form.querySelector('input')).toBe(input);
      expect(input.type).toBe('text');
      expect(button.getAttribute('aria-label')).toContain('gizle');
      expect(input.getAttribute('aria-describedby')).toBe('hint');
      expect(new FormData(form).get(name)).toBe(input.value);
      expect(submit).not.toHaveBeenCalled();
      await act(async () => form.querySelector<HTMLButtonElement>('[type=submit]')!.focus());
      expect(input.type).toBe('password');
      await act(async () => root.render(render(true)));
      expect(button.disabled).toBe(true);
    } finally { await act(async () => root.unmount()); form.remove(); }
  });
