/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DeliveryReport, DeliveryReportView } from '../src/reports/DeliveryReport';
import { getDeliveryReport } from '../src/reports/reports-api';
import { listStaff } from '../src/services/people-api';
import { ApiError, type CurrentUser } from '../src/services/api';
import type { DeliveryReportResponse } from '../src/reports/report-types';

vi.mock('../src/reports/reports-api', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/reports/reports-api')>(),
  getDeliveryReport: vi.fn(),
}));
vi.mock('../src/services/people-api', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/services/people-api')>(),
  listStaff: vi.fn(),
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
Object.defineProperty(window, 'matchMedia', { configurable: true, value: vi.fn().mockReturnValue({
  matches: true, media: '(min-width: 64rem)', addEventListener: vi.fn(), removeEventListener: vi.fn(),
}) });

const manager: CurrentUser = {
  id: 'm1', organizationId: 'o1', name: 'M', email: 'm@t.local', role: 'MANAGER',
  mustChangePassword: false, isActive: true, version: 1,
};

const base = {
  range: { from: '2026-07-01', to: '2026-07-31', timezone: 'Europe/Istanbul' },
  total: 1, limit: 50, offset: 0,
};

describe('Delivery report presentation', () => {
  it.each([
    [{ ...base, groupBy: 'day', items: [{ date: '2026-07-14', unit: null, quantity: '0.500' }] }, ['Tarih', 'Birim', 'Miktar']],
    [{ ...base, groupBy: 'purpose', items: [{ purpose: 'SALE', unit: 'Kutu', quantity: '3.000' }] }, ['Amaç', 'Birim', 'Miktar']],
    [{ ...base, groupBy: 'product', items: [{ productId: 'p1', productNameSnapshot: 'İmplant Seti', productSkuSnapshot: 'SKU-1', productModelSnapshot: 'M1', unit: 'Kutu', quantity: '12.500' }] }, ['Ürün', 'SKU', 'Model', 'Birim', 'Miktar']],
    [{ ...base, groupBy: 'staff', items: [{ staff: { userId: 's1', name: 'Ayşe', isActive: false }, unit: 'Kutu', quantity: '3.000' }] }, ['Personel', 'Birim', 'Miktar']],
  ] as Array<[DeliveryReportResponse, string[]]>)('renders desktop and mobile parity for group-specific columns', (report, headings) => {
    const html = renderToStaticMarkup(<DeliveryReportView report={report} />);
    expect(html).toContain('data-servora-operational-table="true"');
    expect(html).toContain('Teslim miktarları (birim kırılımları birleştirilmez)');
    expect(html).toContain('servora-operational-table__mobile-caption');
    headings.forEach((heading) => {
      expect(html).toContain(`>${heading}</th>`);
      expect(html).toContain(`<dt>${heading}</dt>`);
    });
    expect(html).toContain(report.items[0]!.quantity);
    // Quantity appears on both surfaces as the same prepared string.
    const quantityMatches = html.match(new RegExp(report.items[0]!.quantity, 'g')) ?? [];
    expect(quantityMatches.length).toBeGreaterThanOrEqual(2);
  });

  it('explains an empty approved-delivery result', () => {
    const html = renderToStaticMarkup(<DeliveryReportView report={{ ...base, groupBy: 'day', items: [] }} />);
    expect(html).toContain('Seçilen dönemde onaylı teslim bulunmuyor.');
  });
});

describe('DeliveryReport controls and pagination', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    vi.mocked(getDeliveryReport).mockReset();
    vi.mocked(listStaff).mockResolvedValue([]);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
  });

  const staffId = '11111111-1111-4111-8111-111111111111';
  const selectedUrl = '/reports/deliveries?groupBy=day&from=2026-07-01&to=2026-07-31&offset=0&staffUserId=' + staffId;

  async function openSelected(onRevalidate = vi.fn()) {
    vi.mocked(getDeliveryReport).mockResolvedValue({ ...base, groupBy: 'day', items: [] });
    await act(async () => root.render(<MemoryRouter initialEntries={[selectedUrl]}>
      <DeliveryReport user={manager} onRevalidate={onRevalidate} />
    </MemoryRouter>));
  }

  it('resets the draft on reset and browser history but not an options-only retry', async () => {
    let navigate!: ReturnType<typeof useNavigate>;
    function Screen() {
      navigate = useNavigate();
      return <DeliveryReport user={manager} />;
    }
    vi.mocked(getDeliveryReport).mockResolvedValue({ ...base, groupBy: 'day', items: [] });
    vi.mocked(listStaff).mockRejectedValueOnce(new ApiError(503, 'UNAVAILABLE', 'Kesinti'))
      .mockResolvedValue([]);
    await act(async () => root.render(<MemoryRouter initialEntries={[selectedUrl]}>
      <Screen />
    </MemoryRouter>));
    const select = () => host.querySelector<HTMLSelectElement>('select[name=staffUserId]')!;
    const click = (label: string) => act(async () => {
      Array.from(host.querySelectorAll('button')).find(el => el.textContent === label)!.click();
    });
    expect(select().value).toBe(staffId);
    await act(async () => {
      select().value = '';
      select().dispatchEvent(new Event('change', { bubbles: true }));
    });
    const reads = vi.mocked(getDeliveryReport).mock.calls.length;
    await click('Tekrar dene');
    expect(select().value).toBe('');
    expect(getDeliveryReport).toHaveBeenCalledTimes(reads);
    await click('Filtreleri sıfırla');
    expect(select().value).toBe('');
    await act(async () => { navigate(-1); });
    expect(select().value).toBe(staffId);
    await act(async () => { navigate(1); });
    expect(select().value).toBe('');
  });

  it.each([true, false])('keeps selected staff on apply, options pending: %s', async pending => {
    let release!: () => void;
    vi.mocked(listStaff).mockReturnValue(new Promise(resolve => {
      release = () => resolve([{ user: { id: staffId, name: 'Ayşe', isActive: true } }] as Awaited<ReturnType<typeof listStaff>>);
    }));
    await openSelected();
    if (!pending) await act(async () => release());
    const select = host.querySelector<HTMLSelectElement>('select[name=staffUserId]')!;
    expect(select.disabled).toBe(pending);
    expect(select.value).toBe(staffId);
    await act(async () => {
      host.querySelector<HTMLSelectElement>('select[name=groupBy]')!.value = 'purpose';
      host.querySelector('form')!.requestSubmit();
    });
    expect(getDeliveryReport).toHaveBeenLastCalledWith(expect.objectContaining({ staffUserId: staffId, groupBy: 'purpose' }));
    if (pending) await act(async () => release());
    const ready = host.querySelector<HTMLSelectElement>('select[name=staffUserId]')!;
    expect(ready.value).toBe(staffId);
    await act(async () => {
      ready.value = '';
      ready.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await act(async () => host.querySelector('form')!.requestSubmit());
    expect(getDeliveryReport).toHaveBeenLastCalledWith(expect.objectContaining({ staffUserId: null }));
  });

  it.each([401, 403])('distinguishes staff options HTTP %i', async status => {
    vi.mocked(listStaff).mockRejectedValueOnce(new ApiError(status, 'ACCESS', 'private'));
    const revalidate = vi.fn();
    await openSelected(revalidate);
    expect(host.textContent).toContain(status === 401 ? 'Oturum doğrulanamadı' : 'Personel seçenekleri için erişim yetkiniz yok');
    expect(revalidate).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
    expect(host.querySelector('select[name=staffUserId]')).toBeNull();
  });

  it('renders ServoraListPagination and the active preset state', async () => {
    vi.mocked(getDeliveryReport).mockResolvedValue({
      ...base,
      groupBy: 'purpose',
      items: [{ purpose: 'SALE', unit: 'Kutu', quantity: '3.000' }],
      total: 60,
      limit: 50,
      offset: 0,
    });
    await act(async () => root.render(
      <MemoryRouter initialEntries={['/reports/deliveries?groupBy=purpose']}>
        <DeliveryReport user={manager} />
      </MemoryRouter>,
    ));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(host.textContent).toContain('Sayfa 1 / 2 · Toplam 60 grup');
    expect(host.querySelector('.servora-list-pagination')).not.toBeNull();
    // Grouping alone is a view choice, not a filter.
    expect(Array.from(host.querySelectorAll('button')).some((b) => b.textContent === 'Filtreleri sıfırla'))
      .toBe(false);

    const presetBtn = Array.from(host.querySelectorAll('.report-preset-button'))
      .find((b) => b.textContent === 'Son 7 gün') as HTMLButtonElement;
    await act(async () => presetBtn.click());
    expect(presetBtn.getAttribute('aria-pressed')).toBe('true');
  });

  it('offers Filtreleri sıfırla only for the Staff filter and keeps a single-page total visible', async () => {
    vi.mocked(getDeliveryReport).mockResolvedValue({
      ...base,
      groupBy: 'day',
      items: [{ date: '2026-07-14', unit: 'Kutu', quantity: '3.000' }],
      total: 1,
      limit: 50,
      offset: 0,
    });
    await act(async () => root.render(
      <MemoryRouter initialEntries={['/reports/deliveries?staffUserId=11111111-1111-4111-8111-111111111111']}>
        <DeliveryReport user={manager} />
      </MemoryRouter>,
    ));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(Array.from(host.querySelectorAll('button')).some((b) => b.textContent === 'Filtreleri sıfırla'))
      .toBe(true);
    expect(host.textContent).toContain('Toplam 1 grup');
  });
});
