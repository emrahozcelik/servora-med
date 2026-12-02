/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { interventionReportFixture, reportJobId, updatedClock } from '../scripts/fixtures/intervention-operations-report.mjs';
import { ApiError } from '../src/services/api';
import { InterventionOperationsReport } from '../src/reports/InterventionOperationsReport';
import { getInterventionReport, parseInterventionReport } from '../src/reports/intervention-report-api';
import { formatReportRate } from '../src/reports/intervention-report-presentation';

vi.mock('../src/reports/intervention-report-api', async importOriginal => ({
  ...await importOriginal<typeof import('../src/reports/intervention-report-api')>(),
  getInterventionReport: vi.fn(),
}));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const selection = { dataScope: 'BUSINESS', fromDate: '2026-11-26', toDate: '2026-12-02', metric: 'REPEAT' } as const;
const getReport = vi.mocked(getInterventionReport);
const page = (step: string) => parseInterventionReport(interventionReportFixture({ ...selection, metric: 'REPEAT', step }), selection);

describe('JOB-018 report', () => {
  let host: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    getReport.mockReset();
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
  });

  async function open(search = 'dataScope=BUSINESS&fromDate=2026-11-26&toDate=2026-12-02&metric=REPEAT') {
    await act(async () => root.render(<MemoryRouter initialEntries={[
      `/reports/interventions?${search}`,
    ]}><InterventionOperationsReport /></MemoryRouter>));
  }

  async function more() {
    const button = [...host.querySelectorAll('button')].find(element => element.textContent === 'Daha fazla yükle');
    expect(button).toBeDefined();
    await act(async () => button?.click());
  }

  it('formats a missing ratio separately from a measured zero', () => {
    expect(formatReportRate(null)).toBe('Hesaplanamadı');
    expect(formatReportRate(0)).toBe('%0');
    expect(formatReportRate(0.0001)).not.toBe('%0');
  });

  it('appends a valid continuation under the original evaluation time', async () => {
    getReport.mockResolvedValueOnce(page('first')).mockResolvedValueOnce(page('more'));
    await open();
    await more();
    expect(getReport).toHaveBeenNthCalledWith(2, selection, 'repeat-cursor', expect.any(AbortSignal));
    expect(host.querySelector(`a[href="/jobs/${reportJobId(1)}"]`)).not.toBeNull();
    expect(host.querySelector(`a[href="/jobs/${reportJobId(2)}"]`)).not.toBeNull();
    expect(host.textContent).toContain('2 kaydın 2 tanesi gösteriliyor.');
  });

  it('removes the old summary, evaluation instant, and rows before asking for page one after a 409', async () => {
    let resolve!: (next: ReturnType<typeof page>) => void;
    const fresh = new Promise<ReturnType<typeof page>>(complete => { resolve = complete; });
    getReport.mockResolvedValueOnce(page('first'))
      .mockRejectedValueOnce(new ApiError(409, 'CURSOR_RESTART_REQUIRED', 'Rapor güncel değil.'))
      .mockReturnValueOnce(fresh);
    await open('dataScope=BUSINESS&metric=REPEAT');
    expect(getReport).toHaveBeenNthCalledWith(1, { dataScope: 'BUSINESS', metric: 'REPEAT' }, null, expect.any(AbortSignal));
    expect(host.querySelector(`a[href="/jobs/${reportJobId(1)}"]`)).not.toBeNull();
    expect(host.textContent).toContain('Canlı durum');
    await more();
    expect(host.querySelector('.intervention-report-detail-list')).toBeNull();
    expect(host.querySelector('.intervention-report-period')).toBeNull();
    expect(host.textContent).not.toContain('Canlı durum');
    expect(host.textContent).toContain('İlk sayfa yeniden yükleniyor');
    expect(getReport).toHaveBeenNthCalledWith(3, selection, null, expect.any(AbortSignal));
    await act(async () => resolve(page('fresh')));
    expect(host.querySelector(`time[datetime="${updatedClock}"]`)).not.toBeNull();
    expect(host.querySelector(`a[href="/jobs/${reportJobId(1)}"]`)).toBeNull();
    expect(host.querySelector(`a[href="/jobs/${reportJobId(3)}"]`)).not.toBeNull();
    expect(host.textContent).toContain('3 kaydın 1 tanesi gösteriliyor.');
  });
});
