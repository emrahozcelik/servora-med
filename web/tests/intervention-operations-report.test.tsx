/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { interventionReportFixture, reportJobId, updatedClock } from '../scripts/fixtures/intervention-operations-report.mjs';
import { ApiError } from '../src/services/api';
import { InterventionOperationsReport } from '../src/reports/InterventionOperationsReport';
import { getInterventionReport, parseInterventionReport } from '../src/reports/intervention-report-api';
import { INTERVENTION_INVALID_RANGE_NOTICE } from '../src/jobs/intervention-filters';
import { formatReportRate } from '../src/reports/intervention-report-presentation';

vi.mock('../src/reports/intervention-report-api', async importOriginal => ({
  ...await importOriginal<typeof import('../src/reports/intervention-report-api')>(),
  getInterventionReport: vi.fn(),
}));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const selection = { fromDate: '2026-11-26', toDate: '2026-12-02', metric: 'REPEAT' } as const;
const getReport = vi.mocked(getInterventionReport);
const page = (step: string) => parseInterventionReport(interventionReportFixture({ ...selection, metric: 'REPEAT', step }), selection);

function LocationProbe() {
  const location = useLocation();
  return <output data-location>{`${location.pathname}${location.search}${location.hash}`}</output>;
}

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

  async function open(search = 'fromDate=2026-11-26&toDate=2026-12-02&metric=REPEAT', onRevalidate?: () => void) {
    await act(async () => root.render(<MemoryRouter initialEntries={[
      `/reports/interventions?${search}`,
    ]}><InterventionOperationsReport onRevalidate={onRevalidate} /><LocationProbe /></MemoryRouter>));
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
    await open('metric=REPEAT');
    expect(getReport).toHaveBeenNthCalledWith(1, { metric: 'REPEAT' }, null, expect.any(AbortSignal));
    expect(host.querySelector(`a[href="/jobs/${reportJobId(1)}"]`)).not.toBeNull();
    expect(host.textContent).toContain('Güncel değerlendirme');
    await more();
    expect(host.querySelector('.intervention-report-detail-list')).toBeNull();
    expect(host.querySelector('.intervention-report-period')).toBeNull();
    expect(host.textContent).not.toContain('Güncel değerlendirme');
    expect(host.textContent).toContain('İlk sayfa yeniden yükleniyor');
    expect(getReport).toHaveBeenNthCalledWith(3, selection, null, expect.any(AbortSignal));
    await act(async () => resolve(page('fresh')));
    expect(host.querySelector(`time[datetime="${updatedClock}"]`)).not.toBeNull();
    expect(host.querySelector(`a[href="/jobs/${reportJobId(1)}"]`)).toBeNull();
    expect(host.querySelector(`a[href="/jobs/${reportJobId(3)}"]`)).not.toBeNull();
    expect(host.textContent).toContain('3 kaydın 1 tanesi gösteriliyor.');
  });

  it('treats a previous-process cursor 400 exactly like the 409 restart', async () => {
    let resolve!: (next: ReturnType<typeof page>) => void;
    const fresh = new Promise<ReturnType<typeof page>>(complete => { resolve = complete; });
    getReport.mockResolvedValueOnce(page('first'))
      .mockRejectedValueOnce(new ApiError(400, 'VALIDATION_ERROR', 'cursor geçersizdir.', false, {
        fieldErrors: { cursor: 'cursor geçersizdir.' },
      }))
      .mockReturnValueOnce(fresh);
    await open('metric=REPEAT');
    expect(getReport).toHaveBeenNthCalledWith(1, { metric: 'REPEAT' }, null, expect.any(AbortSignal));
    await more();
    expect(getReport).toHaveBeenNthCalledWith(2, selection, 'repeat-cursor', expect.any(AbortSignal));
    expect(host.querySelector('.intervention-report-detail-list')).toBeNull();
    expect(host.querySelector('.intervention-report-period')).toBeNull();
    expect(host.textContent).not.toContain('Güncel değerlendirme');
    expect(host.textContent).toContain('İlk sayfa yeniden yükleniyor');
    expect(getReport).toHaveBeenNthCalledWith(3, selection, null, expect.any(AbortSignal));
    await act(async () => resolve(page('fresh')));
    expect(host.querySelector(`a[href="/jobs/${reportJobId(1)}"]`)).toBeNull();
    expect(host.querySelector(`a[href="/jobs/${reportJobId(3)}"]`)).not.toBeNull();
    expect(host.textContent).toContain('3 kaydın 1 tanesi gösteriliyor.');
  });

  it('keeps the report and offers a retry for a non-cursor 400 on continuation', async () => {
    getReport.mockResolvedValueOnce(page('first'))
      .mockRejectedValueOnce(new ApiError(400, 'VALIDATION_ERROR', 'limit geçersizdir.', false, {
        fieldErrors: { limit: 'limit geçersizdir.' },
      }));
    await open('metric=REPEAT');
    await more();
    expect(getReport).toHaveBeenCalledTimes(2);
    expect(host.querySelector(`a[href="/jobs/${reportJobId(1)}"]`)).not.toBeNull();
    expect(host.textContent).toContain('Sonraki sayfa yüklenemedi. Yeniden deneyin.');
    expect(host.textContent).not.toContain('İlk sayfa yeniden yükleniyor');
    const retry = [...host.querySelectorAll('button')].find(element => element.textContent === 'Tekrar dene');
    expect(retry).toBeDefined();
  });

  async function refresh() {
    const button = [...host.querySelectorAll('button')].find(element => element.textContent === 'Raporu yenile');
    expect(button).toBeDefined();
    await act(async () => button?.click());
  }

  it('preserves the successful snapshot on failed refresh and replaces it on recovery', async () => {
    getReport.mockResolvedValueOnce(page('first'))
      .mockRejectedValueOnce(new ApiError(503, 'UNAVAILABLE', 'Geçici hata'))
      .mockResolvedValueOnce(page('fresh'));
    await open();

    await refresh();
    expect(host.textContent).toContain('Son başarılı değerlendirme gösteriliyor.');
    expect(host.querySelector(`a[href="/jobs/${reportJobId(1)}"]`)).not.toBeNull();
    expect(host.querySelector('.intervention-report-more')).toHaveProperty('disabled', true);

    await refresh();
    expect(host.textContent).not.toContain('Son başarılı değerlendirme gösteriliyor.');
    expect(host.querySelector(`a[href="/jobs/${reportJobId(1)}"]`)).toBeNull();
    expect(host.querySelector(`a[href="/jobs/${reportJobId(3)}"]`)).not.toBeNull();
    expect(getReport).toHaveBeenNthCalledWith(3, selection, null, expect.any(AbortSignal));
  });

  it.each(['success', 'repeat failure', 'access loss'])('keeps the stale notice until retry resolves with %s', async outcome => {
    let fail!: (error: Error) => void;
    let finish!: (value: ReturnType<typeof page>) => void;
    let rejectFirst!: (error: Error) => void;
    const first = new Promise<ReturnType<typeof page>>((_, reject) => { rejectFirst = reject; });
    const retry = new Promise<ReturnType<typeof page>>((resolve, reject) => { finish = resolve; fail = reject; });
    getReport.mockResolvedValueOnce(page('first')).mockReturnValueOnce(first).mockReturnValueOnce(retry);
    await open();
    const clock = host.querySelector('.intervention-report-period time')?.getAttribute('datetime');
    expect(clock).toBeTruthy();
    await refresh();
    expect(host.textContent).toContain('Yenileniyor');
    expect(host.textContent).not.toContain('Güncel değerlendirme');
    await act(async () => rejectFirst(new ApiError(503, 'UNAVAILABLE', 'Geçici hata')));
    const warning = host.querySelector('.intervention-report-warning');
    expect(warning).not.toBeNull();
    await refresh();
    expect(host.querySelector('.intervention-report-warning')).toBe(warning);
    expect(warning?.querySelector('time')?.getAttribute('datetime')).toBe(clock);
    expect(host.textContent).toContain('Son doğrulanan durum');
    expect(host.textContent).toContain('Tekrar deneniyor');
    expect(host.textContent).not.toContain('Güncel değerlendirme');
    expect(host.querySelector('.intervention-report-period button')).toHaveProperty('disabled', true);
    expect(host.querySelector('.intervention-report-more')).toHaveProperty('disabled', true);
    await act(async () => {
      if (outcome === 'success') finish(page('fresh'));
      else fail(new ApiError(outcome === 'access loss' ? 403 : 503, 'ERROR', 'Hata'));
    });
    expect(getReport).toHaveBeenCalledTimes(3);
    if (outcome === 'success') {
      expect(host.textContent).toContain('Güncel değerlendirme');
      expect(host.querySelector('.intervention-report-warning')).toBeNull();
    } else if (outcome === 'access loss') {
      expect(host.querySelector('.intervention-report-period, .intervention-report-metric, .intervention-report-detail-list')).toBeNull();
      expect(host.textContent).toContain('Bu rapora erişim yetkiniz yok.');
    } else {
      expect(host.textContent).toContain('Son doğrulanan durum');
      expect(host.querySelector('.intervention-report-warning')).toBe(warning);
    }
  });

  it.each([401, 403])('removes a protected report on %i and revalidates only for 401', async status => {
    const onRevalidate = vi.fn();
    getReport.mockResolvedValueOnce(page('first'))
      .mockRejectedValueOnce(new ApiError(status, 'FORBIDDEN', 'Erişim yok'));
    await open(undefined, onRevalidate);
    await refresh();
    expect(onRevalidate).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
    expect(host.textContent).toContain(status === 401 ? 'Oturum doğrulanamadı' : 'Bu rapora erişim yetkiniz yok.');
    expect(host.querySelector('.intervention-report-detail-list, .intervention-report-period')).toBeNull();
  });

  it.each([
    'fromDate=2026-02-30&toDate=2026-03-02',
    'fromDate=2026-11-26',
    'toDate=2026-12-02',
    'fromDate=&toDate=2026-12-02',
    'fromDate=2026-11-26&fromDate=2026-11-26&toDate=2026-12-02',
    'fromDate=2026-11-26&toDate=2026-12-02&toDate=2026-12-02',
    'fromDate=2026-11-01&toDate=2026-12-02',
    'fromDate=2026-12-02&toDate=2026-11-26',
  ])('reports the default-range fallback for %s', async dateQuery => {
    getReport.mockResolvedValueOnce(page('first'));
    await open(`metric=REPEAT&${dateQuery}`);
    expect(getReport).toHaveBeenCalledWith({ metric: 'REPEAT' }, null, expect.any(AbortSignal));
    expect(host.querySelector('[role="alert"]')?.textContent).toContain(INTERVENTION_INVALID_RANGE_NOTICE);
    expect(host.querySelector('.report-preset-button[aria-pressed="true"]')?.textContent).toBe('Son 7 gün');
  });

  it.each([
    '',
    '&fromDate=2026-11-26&toDate=2026-12-02',
    '&fromDate=2026-11-02&toDate=2026-12-02',
  ])('keeps an ordinary default or valid date link free of the warning (%s)', async dates => {
    getReport.mockResolvedValueOnce(page('first'));
    await open(`metric=REPEAT${dates}`);
    expect(host.textContent).not.toContain(INTERVENTION_INVALID_RANGE_NOTICE);
    expect(host.querySelector('.report-nav [aria-current="page"]')?.getAttribute('href')).toBe(
      `/reports/interventions?metric=REPEAT${dates}`,
    );
  });

  it('renders no data-scope control and drops a retired data-scope link without sending it', async () => {
    getReport.mockResolvedValue(page('first'));
    await open('dataScope=DEMO&metric=REPEAT');
    expect(getReport).toHaveBeenCalledWith({ metric: 'REPEAT' }, null, expect.any(AbortSignal));
    expect(host.querySelector('[data-location]')?.textContent).toBe('/reports/interventions?metric=REPEAT');
    expect(host.querySelectorAll('select')).toHaveLength(1);
    expect([...host.querySelectorAll('label')].some(label => label.textContent?.includes('Veri kapsamı'))).toBe(false);
  });

});
