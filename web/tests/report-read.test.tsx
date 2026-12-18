/** @vitest-environment jsdom */
import { act, Profiler } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it } from 'vitest';
import { ApiError } from '../src/services/api';
import { useReportRead } from '../src/reports/report-read';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it('isolates the first commit, rejects late access failures and clears protected results', async () => {
  const host = document.createElement('div');
  const root = createRoot(host);
  const frames: string[] = [];
  let read!: ReturnType<typeof useReportRead<string>>;
  function Probe({ scope }: { scope: string }) {
    read = useReportRead<string>(scope);
    return <span>{read.report ?? read.access ?? 'loading'}</span>;
  }
  const show = (scope: string) => act(async () => root.render(
    <Profiler id="query" onRender={() => frames.push(host.textContent ?? '')}><Probe scope={scope} /></Profiler>,
  ));
  try {
    await show('July');
    await act(async () => { read.begin().succeed('July totals'); });
    const late = await act(async () => read.begin(true));
    expect(host.textContent).toBe('July totals');
    frames.length = 0;
    await show('August');
    expect(frames[0]).toBe('loading');
    await act(async () => { read.begin().succeed('August totals'); });
    await act(async () => late.fail(new ApiError(401, 'EXPIRED', ''), 'error'));
    expect(host.textContent).toBe('August totals');
    await act(async () => read.begin(true).fail(new ApiError(403, 'DENIED', ''), 'error'));
    expect(read.report).toBeNull();
    expect(read.refreshedAt).toBeNull();
    expect(host.textContent).toBe('403');
  } finally {
    await act(async () => root.unmount());
  }
});
