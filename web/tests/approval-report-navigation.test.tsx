/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { validateContextReturn } from '../src/shell/context-return';
import { stubMatchMedia } from './helpers/match-media';
import { ApprovalReport } from '../src/reports/ApprovalReport';
import { getApprovalReport } from '../src/reports/reports-api';
import type { ApprovalReportResponse } from '../src/reports/report-types';

vi.mock('../src/reports/reports-api', () => ({ getApprovalReport: vi.fn() }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function page(total: number, offset: number): ApprovalReportResponse {
  return {
    total, offset, limit: 50,
    summary: {
      pendingCount: total, oldestWaitingMinutes: total ? 1 : null,
      averageWaitingMinutes: total ? 1 : null, under2Hours: total,
      between2And8Hours: 0, between8And24Hours: 0, over24Hours: 0,
    },
    items: Array.from({ length: Math.min(50, Math.max(0, total - offset)) }, (_, i) => ({
      id: String(offset + i + 1), title: 'Task ' + (offset + i + 1),
      type: 'GENERAL_TASK', status: 'WAITING_APPROVAL', version: 1, priority: 'normal',
      dueDate: null, scheduledAt: null, engagementKind: null, waitingMinutes: 1,
      createdAt: '2026-12-21T08:00:00Z', updatedAt: '2026-12-21T09:00:00Z',
      staffCompletedAt: '2026-12-21T09:00:00Z', customer: null, contact: null,
      assignee: { id: 'staff', name: 'Staff' }, deliveryItemCount: 0,
    })),
  };
}

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  stubMatchMedia();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  vi.mocked(getApprovalReport).mockReset();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

function Probe() {
  const location = useLocation();
  return <output>{location.search}</output>;
}

function DetailProbe() {
  const { state } = useLocation();
  const user = {
    id: 'manager', name: 'Manager', email: 'manager@example.invalid', organizationId: 'org',
    mustChangePassword: false, isActive: true, version: 1,
  };
  const source = validateContextReturn(state, { ...user, role: 'MANAGER' });
  const denied = validateContextReturn(state, { ...user, role: 'STAFF' });
  return <div>{source?.pathname}{source?.search}{denied && 'unexpected access'}</div>;
}

async function renderQueue(offset: number) {
  await act(async () => root.render(
    <MemoryRouter initialEntries={['/reports/approvals?offset=' + offset]}>
      <Probe />
      <Routes>
        <Route path="/reports/approvals" element={<ApprovalReport />} />
        <Route path="/jobs/:id" element={<DetailProbe />} />
      </Routes>
    </MemoryRouter>,
  ));
}

it.each([[50, 50, 0], [150, 71, 50]])('recovers expired offset %i for total %i', async (offset, total, last) => {
  vi.mocked(getApprovalReport).mockResolvedValueOnce(page(total, offset)).mockResolvedValueOnce(page(total, last));
  await renderQueue(offset);
  expect(getApprovalReport).toHaveBeenCalledTimes(2);
  expect(getApprovalReport).toHaveBeenLastCalledWith({ limit: 50, offset: last });
  expect(host.querySelector('output')?.textContent).toBe('?offset=' + last);
  expect(host.querySelector('a[href="/jobs/' + total + '"]')).toBeTruthy();
  expect(host.textContent).not.toContain('Onay kuyruğu şu an boş');
});

it('keeps a genuinely empty queue empty without retries', async () => {
  vi.mocked(getApprovalReport).mockResolvedValue(page(0, 50));
  await renderQueue(50);
  expect(host.textContent).toContain('Onay kuyruğu şu an boş');
  expect(getApprovalReport).toHaveBeenCalledTimes(1);
});

it('preserves the authorized queue position when opening a job from a valid second page', async () => {
  vi.mocked(getApprovalReport).mockResolvedValue(page(51, 50));
  await renderQueue(50);
  expect(getApprovalReport).toHaveBeenCalledTimes(1);
  const link = host.querySelector<HTMLAnchorElement>('a[href="/jobs/51"]');
  expect(link).toBeTruthy();
  await act(async () => link!.click());
  expect(host.textContent).toBe('/reports/approvals?offset=50');
});
