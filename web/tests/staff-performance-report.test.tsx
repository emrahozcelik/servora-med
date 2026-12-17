/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { StaffPerformanceReport } from '../src/reports/StaffPerformanceReport';
import { getStaffPerformance } from '../src/reports/reports-api';
import type { StaffPerformanceResponse } from '../src/reports/report-types';
import { ServoraAntProvider } from '../src/ui/antd';

vi.mock('../src/reports/reports-api', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/reports/reports-api')>(),
  getStaffPerformance: vi.fn(),
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
Object.defineProperty(window, 'matchMedia', { configurable: true, value: vi.fn().mockReturnValue({
  matches: true, media: '(min-width: 64rem)', addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
}) });
vi.stubGlobal('ResizeObserver', class {
  observe() {}
  unobserve() {}
  disconnect() {}
});

const range = { from: '2026-07-01', to: '2026-07-31', timezone: 'Europe/Istanbul' };
const priorRange = { from: '2026-05-31', to: '2026-06-30', timezone: 'Europe/Istanbul' };
const report: StaffPerformanceResponse = {
  range,
  priorRange,
  items: [
    {
      staff: { userId: '11111111-1111-4111-8111-111111111111', name: 'Ayşe Yılmaz', isActive: true },
      performance: { completedJobs: 42, completionDays: 18, jobsPerCompletionDay: 42 / 18,
        correctionRequestEvents: 1, authoredOperationalNotes: 17 },
      priorPerformance: {
        available: true,
        performance: { completedJobs: 34, completionDays: 17, jobsPerCompletionDay: 2,
          correctionRequestEvents: 2, authoredOperationalNotes: 12 },
      },
      staffExecution: { staffCompletedJobs: 40,
        staffCompletionDays: 16, jobsPerStaffCompletionDay: 2.5,
        missingStaffCompletionTimestamp: 2 },
      onTime: { eligibleScheduledCompletedJobs: 10, onTimeCompletedJobs: 8,
        lateCompletedJobs: 2, ineligibleOrNoDeadlineCompletedJobs: 32, onTimeRate: 0.8 },
      completionWorkTypes: [
        { type: 'SALES_MEETING', count: 14 },
        { type: 'PRODUCT_DELIVERY', count: 9 },
      ],
      currentWorkloadByType: [
        { type: 'PRODUCT_DELIVERY', count: 2 },
        { type: 'GENERAL_TASK', count: 2 },
        { type: 'SALES_MEETING', count: 1 },
      ],
      staffSubmissionAttribution: { recordedSubmissionCount: 6, recordedSubmissionDays: 4 },
      currentWorkload: { openJobCards: 5, overdueJobCards: 1, waitingApproval: 2,
        revisionRequested: 0 },
    },
    {
      staff: { userId: '22222222-2222-4222-8222-222222222222', name: 'Mehmet Kaya', isActive: false },
      performance: { completedJobs: 0, completionDays: 0, jobsPerCompletionDay: 0,
        correctionRequestEvents: 3, authoredOperationalNotes: 12 },
      priorPerformance: { available: false, performance: null },
      staffExecution: { staffCompletedJobs: 0,
        staffCompletionDays: 0, jobsPerStaffCompletionDay: 0,
        missingStaffCompletionTimestamp: 0 },
      onTime: { eligibleScheduledCompletedJobs: 0, onTimeCompletedJobs: 0,
        lateCompletedJobs: 0, ineligibleOrNoDeadlineCompletedJobs: 0, onTimeRate: null },
      completionWorkTypes: [],
      currentWorkloadByType: [
        { type: 'PRODUCT_DELIVERY', count: 0 },
        { type: 'GENERAL_TASK', count: 0 },
        { type: 'SALES_MEETING', count: 0 },
      ],
      staffSubmissionAttribution: { recordedSubmissionCount: 0, recordedSubmissionDays: 0 },
      currentWorkload: { openJobCards: 0, overdueJobCards: 0, waitingApproval: 0,
        revisionRequested: 0 },
    },
  ],
};

describe('StaffPerformanceReport', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    vi.mocked(getStaffPerformance).mockReset();
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  async function render(path = '/reports/staff?from=2026-07-01&to=2026-07-31') {
    await act(async () => root.render(
      <MemoryRouter initialEntries={[path]}>
        <ServoraAntProvider><StaffPerformanceReport /></ServoraAntProvider>
      </MemoryRouter>,
    ));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  }

  it('renders snapshot/period operational groups, mobile records, and range-aware links', async () => {
    vi.mocked(getStaffPerformance).mockResolvedValue(report);
    await render();

    expect(getStaffPerformance).toHaveBeenCalledWith({
      from: '2026-07-01',
      to: '2026-07-31',
    });
    expect(container.querySelector('h1')?.textContent).toBe('Personel Operasyon Analizi');
    expect(container.textContent).not.toContain('Europe/Istanbul');
    expect(container.textContent).toContain('Ekip görünümü — 1 Temmuz 2026 – 31 Temmuz 2026');
    for (const label of [
      'Personel', 'Şu an', 'Seçilen dönem', 'Açık işler',
      'Onay bekliyor', 'Düzeltme bekliyor', 'Gecikmiş',
      'Yönetici onaylı tamamlananlar', 'Onaya gönderme kaydı',
      'Mevcut iş yükünün tür dağılımı', 'Tamamlanan işlerin türleri',
    ]) expect(container.textContent).toContain(label);
    expect(container.querySelector('[data-staff-performance-desktop="true"]')).not.toBeNull();
    expect(container.querySelector('[data-staff-performance-mobile="true"]')).not.toBeNull();

    expect(container.textContent).toContain('Şu an');
    expect(container.textContent).toContain('Satış görüşmesi');
    expect(container.textContent).toContain('Ürün teslimi');
    expect(container.textContent).toContain('Genel görev');
    expect(container.textContent).toContain('Onaya gönderme kaydı');
    const reportLinks = Array.from(container.querySelectorAll('a'))
      .filter((link) => link.textContent?.includes('Raporu aç'));
    expect(reportLinks[0]?.getAttribute('href')).toBe(
      '/staff/11111111-1111-4111-8111-111111111111/reports?from=2026-07-01&to=2026-07-31',
    );
    expect(container.textContent).not.toMatch(/performans|puan|sıralama|liderlik|en iyi personel|zamanında/i);

    const headers = Array.from(container.querySelectorAll('thead th'))
      .map((header) => header.textContent);
    expect(headers).toContain('Tamamlanan');
    expect(headers).not.toContain('Onaya gönderme kaydı');
    const expand = container.querySelector<HTMLButtonElement>('.staff-performance-expand')!;
    // Icon-only toggle: no visible word, the name and tooltip carry it.
    expect(expand.textContent).toBe('');
    expect(expand.getAttribute('title')).toBe('Ayrıntıları göster');
    expect(expand.getAttribute('aria-expanded')).toBe('false');
    await act(async () => expand.click());
    expect(expand.getAttribute('aria-expanded')).toBe('true');
    expect(container.textContent).not.toContain('fiilen gerçekleştiren');
    expect(headers).not.toContain('İş / gün');
    expect(headers).not.toContain('Tamamlama günü');
    expect(headers).not.toContain('Düzeltme isteği');
  });

  it('marks only a quick period matching the applied URL range', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-08-15T10:00:00Z'));
      vi.mocked(getStaffPerformance).mockResolvedValue(report);
      await render();
      expect(container.querySelectorAll('.report-presets button[aria-pressed="false"]')).toHaveLength(4);
      const presets = Array.from(container.querySelectorAll<HTMLButtonElement>('.report-presets button'));
      await act(async () => presets.find((item) => item.textContent === 'Son 7 gün')!.click());
      expect(getStaffPerformance).toHaveBeenLastCalledWith({ from: '2026-08-09', to: '2026-08-15' });
      expect(presets.filter((item) => item.getAttribute('aria-pressed') === 'true')
        .map((item) => item.textContent)).toEqual(['Son 7 gün']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('filters staff without recomputing server metrics', async () => {
    vi.mocked(getStaffPerformance).mockResolvedValue(report);
    await render();
    const search = container.querySelector<HTMLInputElement>('input[name="staffSearch"]')!;

    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
        ?.set?.call(search, 'Mehmet');
      search.dispatchEvent(new Event('input', { bubbles: true }));
    });

    expect(container.textContent).not.toContain('Ayşe Yılmaz');
    expect(container.textContent).toContain('Mehmet Kaya');
    expect(getStaffPerformance).toHaveBeenCalledTimes(1);

    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
        ?.set?.call(search, 'Olmayan Personel');
      search.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const clearButton = Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent === 'Aramayı temizle');
    expect(clearButton).toBeTruthy();
    await act(async () => clearButton!.click());
    expect(container.textContent).toContain('Ayşe Yılmaz');
  });

  it('renders bounded loading, error/retry, and empty states', async () => {
    let reject!: (reason: Error) => void;
    vi.mocked(getStaffPerformance).mockReturnValue(new Promise((_resolve, rejectPromise) => {
      reject = rejectPromise;
    }));
    await render();
    expect(container.textContent).toContain('Personel operasyon analizi yükleniyor');

    await act(async () => reject(new Error('Rapor alınamadı.')));
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Rapor alınamadı.');
    vi.mocked(getStaffPerformance).mockResolvedValue({ ...report, items: [] });
    const retry = Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent === 'Tekrar dene')!;
    await act(async () => retry.click());
    await act(async () => { await Promise.resolve(); });
    expect(container.textContent).toContain('Gösterilecek personel bulunmuyor');
  });
});
