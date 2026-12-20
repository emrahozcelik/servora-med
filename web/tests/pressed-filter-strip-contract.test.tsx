/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';

import { PressedFilterStrip } from '../src/ui/PressedFilterStrip';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it('keeps focus on a button during a selection update and treats a repeated selection as a no-op', async () => {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const options = [
    { value: 'all', label: 'Tümü', count: 2 },
    { value: 'open', label: 'Açık', count: 0 },
  ] as const;
  const onChange = vi.fn();
  const render = (value: 'all' | 'open') => act(async () => {
    root.render(<PressedFilterStrip label="İş geçmişi kapsamı" options={options} value={value} onChange={onChange} />);
  });

  try {
    await render('all');
    const [all, open] = Array.from(host.querySelectorAll('button'));
    expect(open?.getAttribute('aria-label')).toBe('Açık, 0 kayıt');
    expect(open?.disabled).toBe(false);

    await act(async () => { open!.focus(); });
    expect(document.activeElement).toBe(open);
    expect(onChange).not.toHaveBeenCalled();
    expect(all?.getAttribute('aria-pressed')).toBe('true');

    await act(async () => { open!.click(); });
    expect(onChange).toHaveBeenCalledExactlyOnceWith('open');

    await act(async () => { all!.focus(); });
    await render('open');
    expect(document.activeElement).toBe(all);
    expect(all?.getAttribute('aria-pressed')).toBe('false');
    expect(open?.getAttribute('aria-pressed')).toBe('true');

    await act(async () => { open!.click(); });
    expect(onChange).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
