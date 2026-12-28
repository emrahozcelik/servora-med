/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useAvailableSlotSearch } from '../src/jobs/useAvailableSlotSearch';
import { isoInstantToLocalDateTime, localDateTimeToIso } from '../src/jobs/scheduling';
import { ApiError } from '../src/services/api';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const jobs = vi.hoisted(() => ({ findAvailableSlots: vi.fn() }));
vi.mock('../src/jobs/jobs-api', async (original) => ({
  ...await original<typeof import('../src/jobs/jobs-api')>(),
  findAvailableSlots: jobs.findAvailableSlots,
}));

function Probe({
  type = 'SALES_MEETING',
  assignedTo = 'staff-1',
  start = '2026-08-16T10:00',
  jobCardId = null,
  jobVersion = null,
  expectedJobVersion = null,
  preserveSlotsWhenAnchorMatches = true,
}: {
  type?: 'SALES_MEETING' | 'PRODUCT_DELIVERY';
  assignedTo?: string;
  start?: string;
  jobCardId?: string | null;
  jobVersion?: number | null;
  expectedJobVersion?: number | null;
  preserveSlotsWhenAnchorMatches?: boolean;
}) {
  const result = useAvailableSlotSearch({
    type,
    customerId: 'customer-1',
    assignedTo,
    scheduledStartLocal: start,
    jobCardId,
    jobVersion,
    expectedJobVersion,
    enabled: true,
    preserveSlotsWhenAnchorMatches,
  });
  return (
    <output
      data-state={result.searching ? 'searching' : 'ready'}
      data-count={result.slots.length}
      data-anchor-local={result.anchor?.scheduledStartLocal ?? ''}
      data-anchor-version={result.anchor?.jobVersion == null ? '' : String(result.anchor.jobVersion)}
      data-resolved-at={result.resolvedScope?.scheduledAt ?? ''}
      data-resolved-version={result.resolvedScope?.jobVersion == null ? '' : String(result.resolvedScope.jobVersion)}
      data-version-conflict={String(Boolean(result.versionConflict))}
      data-has-error={String(Boolean(result.error))}
    />
  );
}

describe('useAvailableSlotSearch', () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    jobs.findAvailableSlots.mockResolvedValue({
      slots: [{ startsAt: '2026-08-17T10:00:00.000Z', endsAt: '2026-08-17T11:00:00.000Z' }],
    });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.useRealTimers();
  });

  it('debounces a complete request and exposes the minimal slots', async () => {
    await act(async () => root.render(<Probe />));
    expect(jobs.findAvailableSlots).not.toHaveBeenCalled();

    await act(async () => { vi.advanceTimersByTime(250); });
    await act(async () => { await Promise.resolve(); });

    expect(jobs.findAvailableSlots).toHaveBeenCalledWith({
      type: 'SALES_MEETING',
      customerId: 'customer-1',
      assignedTo: 'staff-1',
      scheduledAt: localDateTimeToIso('2026-08-16T10:00'),
      jobCardId: null,
    });
    expect(container.querySelector('output')?.dataset).toMatchObject({ state: 'ready', count: '1' });
  });

  it('omits the client-computed end so the server owns new-job duration', async () => {
    await act(async () => root.render(<Probe />));
    await act(async () => { vi.advanceTimersByTime(250); });
    await act(async () => { await Promise.resolve(); });

    expect(jobs.findAvailableSlots).toHaveBeenCalledWith({
      type: 'SALES_MEETING',
      customerId: 'customer-1',
      assignedTo: 'staff-1',
      scheduledAt: localDateTimeToIso('2026-08-16T10:00'),
      jobCardId: null,
    });
  });

  it('lets the server derive Product Delivery duration when end is omitted', async () => {
    await act(async () => root.render(<Probe type="PRODUCT_DELIVERY" />));
    await act(async () => { vi.advanceTimersByTime(250); });
    await act(async () => { await Promise.resolve(); });

    expect(jobs.findAvailableSlots).toHaveBeenCalledWith({
      type: 'PRODUCT_DELIVERY',
      customerId: 'customer-1',
      assignedTo: 'staff-1',
      scheduledAt: localDateTimeToIso('2026-08-16T10:00'),
      jobCardId: null,
    });
  });

  it('omits a stale persisted end when an existing job start moves', async () => {
    await act(async () => root.render(<Probe start="2026-08-16T13:00" jobCardId="job-1" />));
    await act(async () => { vi.advanceTimersByTime(250); });
    await act(async () => { await Promise.resolve(); });

    expect(jobs.findAvailableSlots).toHaveBeenCalledWith({
      type: 'SALES_MEETING',
      customerId: 'customer-1',
      assignedTo: 'staff-1',
      scheduledAt: localDateTimeToIso('2026-08-16T13:00'),
      jobCardId: 'job-1',
    });
  });

  it('discards an in-flight response after the form state changes', async () => {
    let resolveFirst: ((value: { slots: [] }) => void) | undefined;
    let resolveSecond: ((value: { slots: [{ startsAt: string; endsAt: string }] }) => void) | undefined;
    jobs.findAvailableSlots
      .mockReturnValueOnce(new Promise<{ slots: [] }>((resolve) => { resolveFirst = resolve; }))
      .mockReturnValueOnce(new Promise<{ slots: [{ startsAt: string; endsAt: string }] }>((resolve) => {
        resolveSecond = resolve;
      }));

    await act(async () => root.render(<Probe />));
    await act(async () => { vi.advanceTimersByTime(250); });
    expect(jobs.findAvailableSlots).toHaveBeenCalledTimes(1);

    await act(async () => root.render(<Probe start="2026-08-16T11:00" />));
    await act(async () => { vi.advanceTimersByTime(250); });
    expect(jobs.findAvailableSlots).toHaveBeenCalledTimes(2);

    await act(async () => { resolveFirst?.({ slots: [] }); });
    expect(container.querySelector('output')?.dataset).toMatchObject({ state: 'searching', count: '0' });

    await act(async () => {
      resolveSecond?.({
        slots: [{ startsAt: '2026-08-18T11:00:00.000Z', endsAt: '2026-08-18T12:00:00.000Z' }],
      });
    });
    expect(container.querySelector('output')?.dataset).toMatchObject({ state: 'ready', count: '1' });
  });

  it('keeps returned slots and skips re-querying when scheduledStartLocal moves to a returned slot within the same scope', async () => {
    const slotA = { startsAt: '2026-08-17T10:00:00.000Z', endsAt: '2026-08-17T11:00:00.000Z' };
    const slotB = { startsAt: '2026-08-18T14:00:00.000Z', endsAt: '2026-08-18T15:00:00.000Z' };
    jobs.findAvailableSlots.mockResolvedValue({ slots: [slotA, slotB] });

    await act(async () => root.render(<Probe />));
    await act(async () => { vi.advanceTimersByTime(250); });
    await act(async () => { await Promise.resolve(); });

    expect(jobs.findAvailableSlots).toHaveBeenCalledTimes(1);
    expect(container.querySelector('output')?.dataset).toMatchObject({ state: 'ready', count: '2' });

    // Selecting slotA updates scheduledStartLocal without wiping slots or firing a search.
    await act(async () => root.render(<Probe start={isoInstantToLocalDateTime(slotA.startsAt)} />));
    await act(async () => { vi.advanceTimersByTime(250); });
    await act(async () => { await Promise.resolve(); });

    expect(jobs.findAvailableSlots).toHaveBeenCalledTimes(1);
    expect(container.querySelector('output')?.dataset).toMatchObject({ state: 'ready', count: '2' });

    // Switching to slotB within the same scope also preserves slots without re-querying.
    await act(async () => root.render(<Probe start={isoInstantToLocalDateTime(slotB.startsAt)} />));
    await act(async () => { vi.advanceTimersByTime(250); });
    await act(async () => { await Promise.resolve(); });

    expect(jobs.findAvailableSlots).toHaveBeenCalledTimes(1);
    expect(container.querySelector('output')?.dataset).toMatchObject({ state: 'ready', count: '2' });

    // Changing scope (assignedTo) re-queries even while scheduledStartLocal matches slotB.
    await act(async () => root.render(
      <Probe assignedTo="staff-2" start={isoInstantToLocalDateTime(slotB.startsAt)} />,
    ));
    expect(container.querySelector('output')?.dataset).toMatchObject({ state: 'searching', count: '0' });
    await act(async () => { vi.advanceTimersByTime(250); });
    await act(async () => { await Promise.resolve(); });

    expect(jobs.findAvailableSlots).toHaveBeenCalledTimes(2);
    expect(container.querySelector('output')?.dataset).toMatchObject({ state: 'ready', count: '2' });

    // Manually editing scheduledStartLocal to a non-slot time clears and re-searches normally.
    await act(async () => root.render(<Probe assignedTo="staff-2" start="2026-08-19T09:30" />));
    expect(container.querySelector('output')?.dataset).toMatchObject({ state: 'searching', count: '0' });
    await act(async () => { vi.advanceTimersByTime(250); });
    await act(async () => { await Promise.resolve(); });

    expect(jobs.findAvailableSlots).toHaveBeenCalledTimes(3);
  });

  it('re-queries when preserveSlotsWhenAnchorMatches is false and discards stale jobVersion responses', async () => {
    const slotA = { startsAt: '2026-08-17T10:00:00.000Z', endsAt: '2026-08-17T11:00:00.000Z' };
    let resolveVersion2: ((value: { slots: typeof slotA[] }) => void) | undefined;
    let resolveVersion3: ((value: { slots: typeof slotA[] }) => void) | undefined;
    jobs.findAvailableSlots
      .mockResolvedValueOnce({ slots: [slotA] })
      .mockReturnValueOnce(new Promise((resolve) => { resolveVersion2 = resolve; }))
      .mockReturnValueOnce(new Promise((resolve) => { resolveVersion3 = resolve; }));

    await act(async () => root.render(
      <Probe jobCardId="job-1" jobVersion={2} preserveSlotsWhenAnchorMatches={false} />,
    ));
    await act(async () => { vi.advanceTimersByTime(250); });
    await act(async () => { await Promise.resolve(); });

    expect(jobs.findAvailableSlots).toHaveBeenCalledTimes(1);
    expect(container.querySelector('output')?.dataset).toMatchObject({
      anchorLocal: '2026-08-16T10:00',
      resolvedAt: localDateTimeToIso('2026-08-16T10:00'),
      resolvedVersion: '2',
    });

    // Moving to slotA with preserveSlotsWhenAnchorMatches=false still re-queries on the new anchor.
    await act(async () => root.render(
      <Probe
        jobCardId="job-1"
        jobVersion={2}
        start={isoInstantToLocalDateTime(slotA.startsAt)}
        preserveSlotsWhenAnchorMatches={false}
      />,
    ));
    await act(async () => { vi.advanceTimersByTime(250); });
    expect(jobs.findAvailableSlots).toHaveBeenCalledTimes(2);

    // Changing jobVersion discards the v2 in-flight promise.
    await act(async () => root.render(
      <Probe
        jobCardId="job-1"
        jobVersion={3}
        start={isoInstantToLocalDateTime(slotA.startsAt)}
        preserveSlotsWhenAnchorMatches={false}
      />,
    ));
    await act(async () => { vi.advanceTimersByTime(250); });
    expect(jobs.findAvailableSlots).toHaveBeenCalledTimes(3);

    await act(async () => { resolveVersion2?.({ slots: [slotA] }); });
    expect(container.querySelector('output')?.dataset.state).toBe('searching');

    await act(async () => { resolveVersion3?.({ slots: [slotA] }); });
    expect(container.querySelector('output')?.dataset).toMatchObject({
      state: 'ready',
      count: '1',
      resolvedVersion: '3',
    });

    // Invalid calendar dates do not fire a request.
    await act(async () => root.render(
      <Probe jobCardId="job-1" jobVersion={3} start="2026-02-31T10:00" preserveSlotsWhenAnchorMatches={false} />,
    ));
    await act(async () => { vi.advanceTimersByTime(250); });
    expect(jobs.findAvailableSlots).toHaveBeenCalledTimes(3);
    expect(container.querySelector('output')?.dataset.anchorLocal).toBe('');
  });

  it('confirms the anchor from the server receipt and invalidates the whole comparison on absent/wrong receipts or 409', async () => {
    const slotA = { startsAt: '2026-08-17T10:00:00.000Z', endsAt: '2026-08-17T11:00:00.000Z' };
    jobs.findAvailableSlots
      .mockResolvedValueOnce({ slots: [slotA], jobVersion: 4 })
      .mockResolvedValueOnce({ slots: [slotA], jobVersion: 4 })
      .mockResolvedValueOnce({ slots: [slotA] })
      .mockResolvedValueOnce({ slots: [slotA], jobVersion: 3 })
      .mockRejectedValueOnce(new ApiError(409, 'VERSION_CONFLICT', 'İş güncellendi.'))
      .mockRejectedValueOnce(new ApiError(0, 'INVALID_RESPONSE', 'Yanıt geçersiz.'));

    await act(async () => root.render(
      <Probe jobCardId="job-1" jobVersion={4} expectedJobVersion={4} preserveSlotsWhenAnchorMatches={false} />,
    ));
    await act(async () => { vi.advanceTimersByTime(250); });
    await act(async () => { await Promise.resolve(); });

    expect(jobs.findAvailableSlots).toHaveBeenCalledWith({
      type: 'SALES_MEETING',
      customerId: 'customer-1',
      assignedTo: 'staff-1',
      scheduledAt: localDateTimeToIso('2026-08-16T10:00'),
      jobCardId: 'job-1',
      expectedJobVersion: 4,
    });
    expect(container.querySelector('output')?.dataset).toMatchObject({
      state: 'ready',
      count: '1',
      anchorVersion: '4',
      resolvedVersion: '4',
      versionConflict: 'false',
      hasError: 'false',
    });

    // A versioned search whose request scope carries no jobVersion still adopts
    // the server-confirmed version on the anchor when the receipt arrives.
    await act(async () => root.render(
      <Probe
        jobCardId="job-1"
        jobVersion={null}
        expectedJobVersion={4}
        start="2026-08-16T10:30"
        preserveSlotsWhenAnchorMatches={false}
      />,
    ));
    await act(async () => { vi.advanceTimersByTime(250); });
    await act(async () => { await Promise.resolve(); });
    expect(container.querySelector('output')?.dataset).toMatchObject({
      state: 'ready',
      count: '1',
      anchorVersion: '4',
      resolvedVersion: '4',
      versionConflict: 'false',
      hasError: 'false',
    });

    // Missing jobVersion receipt fails the whole versioned comparison closed.
    await act(async () => root.render(
      <Probe jobCardId="job-1" jobVersion={4} expectedJobVersion={4} start="2026-08-16T11:00" preserveSlotsWhenAnchorMatches={false} />,
    ));
    await act(async () => { vi.advanceTimersByTime(250); });
    await act(async () => { await Promise.resolve(); });
    expect(container.querySelector('output')?.dataset).toMatchObject({
      state: 'ready',
      count: '0',
      resolvedVersion: '',
      versionConflict: 'true',
      hasError: 'true',
    });

    // Mismatched jobVersion receipt fails the whole versioned comparison closed.
    await act(async () => root.render(
      <Probe jobCardId="job-1" jobVersion={4} expectedJobVersion={4} start="2026-08-16T12:00" preserveSlotsWhenAnchorMatches={false} />,
    ));
    await act(async () => { vi.advanceTimersByTime(250); });
    await act(async () => { await Promise.resolve(); });
    expect(container.querySelector('output')?.dataset).toMatchObject({
      state: 'ready',
      count: '0',
      resolvedVersion: '',
      versionConflict: 'true',
      hasError: 'true',
    });

    // 409 VERSION_CONFLICT flags versionConflict and leaves resolvedScope unset.
    await act(async () => root.render(
      <Probe jobCardId="job-1" jobVersion={4} expectedJobVersion={4} start="2026-08-16T13:00" preserveSlotsWhenAnchorMatches={false} />,
    ));
    await act(async () => { vi.advanceTimersByTime(250); });
    await act(async () => { await Promise.resolve(); });
    expect(container.querySelector('output')?.dataset).toMatchObject({
      state: 'ready',
      count: '0',
      resolvedVersion: '',
      versionConflict: 'true',
      hasError: 'true',
    });

    // An ordinary unversioned INVALID_RESPONSE stays row-local: it resolves the
    // requested scope with an error and never claims a comparison conflict.
    await act(async () => root.render(
      <Probe jobCardId="job-1" jobVersion={4} start="2026-08-16T14:00" preserveSlotsWhenAnchorMatches={false} />,
    ));
    await act(async () => { vi.advanceTimersByTime(250); });
    await act(async () => { await Promise.resolve(); });
    expect(container.querySelector('output')?.dataset).toMatchObject({
      state: 'ready',
      count: '0',
      anchorVersion: '4',
      resolvedAt: localDateTimeToIso('2026-08-16T14:00'),
      versionConflict: 'false',
      hasError: 'true',
    });
  });
});
