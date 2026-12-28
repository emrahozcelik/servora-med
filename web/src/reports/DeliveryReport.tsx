import { useReportRead, ReportDenied, type ReportIdentity } from './report-read';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';

import type { CurrentUser } from '../services/api';
import { listStaff, type StaffProfile } from '../services/people-api';
import { useRealtimeInvalidation } from '../realtime/RealtimeProvider';
import {
  formatRefreshTime,
  resolveDatePreset,
  type ReportDatePreset,
} from './report-range';
import { getDeliveryReport } from './reports-api';
import { deliverySearch, readDeliverySearch, validateRequestedRange } from './report-search';
import type { DeliveryReportResponse } from './report-types';
import {
  OperationalTable,
  type OperationalTableColumn,
  type OperationalTableRow,
} from '../ui/OperationalTable';
import { ServoraListPagination } from '../ui/antd/ServoraPagination';
import {
  ReportDateRangeForm,
  ReportEmptyState,
  ReportErrorState,
  ReportLoadingState,
  ReportShell,
  matchingReportPreset,
} from './report-shell';

const purposeLabels = {
  SALE: 'Satış', SAMPLE: 'Numune', CONSIGNMENT: 'Konsinye', RETURN: 'İade', OTHER: 'Diğer',
} as const;
const formatDate = (value: string) => new Intl.DateTimeFormat('tr-TR', {
  dateStyle: 'medium', timeZone: 'UTC',
}).format(new Date(`${value}T00:00:00Z`));

const DELIVERY_TABLE_CAPTION = 'Teslim miktarları (birim kırılımları birleştirilmez)';

function deliveryTableModel(report: DeliveryReportResponse): {
  columns: OperationalTableColumn[];
  rows: OperationalTableRow[];
} {
  if (report.groupBy === 'day') {
    return {
      columns: [
        { key: 'date', title: 'Tarih' },
        { key: 'unit', title: 'Birim' },
        { key: 'quantity', title: 'Miktar' },
      ],
      rows: report.items.map((item, index) => ({
        key: `day-${index}-${item.date}-${item.unit ?? ''}-${item.quantity}`,
        cells: {
          date: formatDate(item.date),
          unit: item.unit ?? 'Birim belirtilmedi',
          quantity: item.quantity,
        },
      })),
    };
  }
  if (report.groupBy === 'purpose') {
    return {
      columns: [
        { key: 'purpose', title: 'Amaç' },
        { key: 'unit', title: 'Birim' },
        { key: 'quantity', title: 'Miktar' },
      ],
      rows: report.items.map((item, index) => ({
        key: `purpose-${index}-${item.purpose}-${item.unit ?? ''}-${item.quantity}`,
        cells: {
          purpose: purposeLabels[item.purpose],
          unit: item.unit ?? 'Birim belirtilmedi',
          quantity: item.quantity,
        },
      })),
    };
  }
  if (report.groupBy === 'product') {
    return {
      columns: [
        { key: 'product', title: 'Ürün' },
        { key: 'sku', title: 'SKU' },
        { key: 'model', title: 'Model' },
        { key: 'unit', title: 'Birim' },
        { key: 'quantity', title: 'Miktar' },
      ],
      rows: report.items.map((item, index) => ({
        key: `product-${index}-${item.productId}-${item.unit ?? ''}-${item.quantity}`,
        cells: {
          product: item.productNameSnapshot,
          sku: item.productSkuSnapshot ?? 'Belirtilmedi',
          model: item.productModelSnapshot ?? 'Belirtilmedi',
          unit: item.unit ?? 'Birim belirtilmedi',
          quantity: item.quantity,
        },
      })),
    };
  }
  return {
    columns: [
      { key: 'staff', title: 'Personel' },
      { key: 'unit', title: 'Birim' },
      { key: 'quantity', title: 'Miktar' },
    ],
    rows: report.items.map((item, index) => ({
      key: `staff-${index}-${item.staff.userId}-${item.unit ?? ''}-${item.quantity}`,
      cells: {
        staff: `${item.staff.name}${item.staff.isActive ? '' : ' (Pasif)'}`,
        unit: item.unit ?? 'Birim belirtilmedi',
        quantity: item.quantity,
      },
    })),
  };
}

export function DeliveryReportView({
  report,
  onResetFilters,
}: {
  report: DeliveryReportResponse;
  onResetFilters?: () => void;
}) {
  if (report.items.length === 0) {
    return (
      <ReportEmptyState
        title="Onaylı teslim yok"
        description="Seçilen dönemde onaylı teslim bulunmuyor. Tarih aralığını veya filtreleri değiştirin."
        action={onResetFilters ? (
          <button type="button" className="secondary-button" onClick={onResetFilters}>
            Filtreleri sıfırla
          </button>
        ) : undefined}
      />
    );
  }
  const table = deliveryTableModel(report);
  return (
    <OperationalTable
      caption={DELIVERY_TABLE_CAPTION}
      columns={table.columns}
      rows={table.rows}
    />
  );
}

function StaffFilter({ applied, items, loading }: {
  applied: string | null;
  items: StaffProfile[];
  loading: boolean;
}) {
  // The parent form is keyed by applied URL criteria, not option responses.
  const [draftStaffUserId, setDraftStaffUserId] = useState(applied ?? '');
  const unavailable = draftStaffUserId && !items.some(item => item.user.id === draftStaffUserId);
  return <label>
    Personel
    <select name="staffUserId" value={draftStaffUserId} disabled={loading}
      onChange={event => setDraftStaffUserId(event.target.value)}>
      <option value="">Tüm personel</option>
      {unavailable && <option value={draftStaffUserId}>
        {loading ? 'Seçili personel yükleniyor…' : 'Seçili personel (listede yok)'}
      </option>}
      {items.map(item => <option key={item.user.id} value={item.user.id}>
        {item.user.name}{item.user.isActive ? '' : ' (Pasif)'}
      </option>)}
    </select>
    {loading && <input type="hidden" name="staffUserId" value={draftStaffUserId} />}
  </label>;
}

export function DeliveryReport({ user, onRevalidate }: ReportIdentity & { user: CurrentUser }) {
  const [search, setSearch] = useSearchParams();
  const state = readDeliverySearch(search);
  const options = useReportRead<StaffProfile[]>(user.role);
  const readOptions = options.begin;
  const [reload, setReload] = useState(0);
  const [formError, setFormError] = useState('');
  const [resolvedTimezone, setResolvedTimezone] = useState<string | null>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const { begin, report, loading, error, access, refreshedAt } =
    useReportRead<DeliveryReportResponse>(deliverySearch(state).toString());

  useEffect(() => {
    if (!state.canonical) setSearch(deliverySearch(state), { replace: true });
  }, [state, setSearch]);

  useEffect(() => {
    const read = readOptions();
    void listStaff(user.role === 'ADMIN' ? 'all' : 'active').then(
      items => read.succeed(items),
      reason => read.fail(reason, 'Personel seçenekleri yüklenemedi.'),
    );
  }, [user.role, reload, readOptions]);

  const { from, to, groupBy, staffUserId, offset } = state;
  const load = useCallback(async () => {
    const read = begin();
    try {
      const next = await getDeliveryReport({
        groupBy,
        staffUserId,
        requestedRange: from && to ? { from, to } : null,
        limit: 50,
        offset,
      });
      if (!read.succeed(next)) return;
      setResolvedTimezone(next.range.timezone);
      if (!from || !to) {
        setSearch(deliverySearch({
          from: next.range.from,
          to: next.range.to,
          groupBy,
          staffUserId,
          offset,
          canonical: true,
        }), { replace: true });
      }
    } catch (reason) {
      read.fail(reason, 'Teslim raporu yüklenemedi.');
    }
  }, [begin, from, to, groupBy, staffUserId, offset, setSearch]);

  useEffect(() => { void load(); }, [load]);
  useRealtimeInvalidation(['reports'], () => { void load(); });

  const allowed = useMemo(
    () => new Set([
      ...(options.report ?? []).map((item) => item.user.id),
      ...(state.staffUserId ? [state.staffUserId] : []),
    ]),
    [options.report, state.staffUserId],
  );

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const fromValue = String(data.get('from') ?? '');
    const toValue = String(data.get('to') ?? '');
    const range = validateRequestedRange(fromValue, toValue);
    const nextGroup = String(data.get('groupBy') ?? '');
    const selected = String(data.get('staffUserId') ?? state.staffUserId ?? '');
    if (
      !range.ok
      || !['day', 'purpose', 'product', 'staff'].includes(nextGroup)
      || (selected && !allowed.has(selected))
    ) {
      setFormError(
        !range.ok
          ? range.errors[0]?.message ?? 'Tarih aralığı geçersiz.'
          : 'Geçerli filtreler seçin.',
      );
      requestAnimationFrame(() => errorRef.current?.focus());
      return;
    }
    setFormError('');
    setSearch(deliverySearch({
      ...range.value,
      groupBy: nextGroup as DeliveryReportResponse['groupBy'],
      staffUserId: selected || null,
      offset: 0,
      canonical: true,
    }));
  }

  function applyPreset(preset: ReportDatePreset) {
    if (!resolvedTimezone) return;
    const range = resolveDatePreset(preset, resolvedTimezone);
    setFormError('');
    setSearch(deliverySearch({
      ...range,
      groupBy: state.groupBy,
      staffUserId: state.staffUserId,
      offset: 0,
      canonical: true,
    }));
  }

  function resetFilters() {
    setFormError('');
    setSearch(deliverySearch({
      from: state.from,
      to: state.to,
      groupBy: 'day',
      staffUserId: null,
      offset: 0,
      canonical: true,
    }));
  }

  // Grouping is a view choice, not a filter: only the Staff filter narrows the data.
  const filtersActive = state.staffUserId !== null;
  const selectedPreset = matchingReportPreset(state.from, state.to, resolvedTimezone);
  const refreshLabel = refreshedAt && resolvedTimezone
    ? formatRefreshTime(refreshedAt, resolvedTimezone)
    : null;
  const rangeContext = { from: state.from, to: state.to };

  if (access) return <main className="workspace">
    <ReportDenied status={access} onRevalidate={onRevalidate} onRetry={() => void load()} />
  </main>;
  return (
    <ReportShell
      title="Teslim raporu"
      current="deliveries"
      refreshLabel={refreshLabel}
      range={rangeContext}
    >
      <ReportDateRangeForm
        formKey={JSON.stringify([state.from, state.to, state.groupBy, state.staffUserId, state.offset])}
        from={state.from ?? ''}
        to={state.to ?? ''}
        filterError={formError}
        errorRef={errorRef}
        onSubmit={submit}
        onPreset={applyPreset}
        presetsDisabled={!resolvedTimezone}
        selectedPreset={selectedPreset}
        wide
      >
        <label>
          Gruplama
          <select name="groupBy" defaultValue={state.groupBy}>
            <option value="day">Gün</option>
            <option value="purpose">Amaç</option>
            <option value="product">Ürün</option>
            <option value="staff">Personel</option>
          </select>
        </label>
        {!options.access && <StaffFilter applied={state.staffUserId} items={options.report ?? []} loading={options.loading} />}
      </ReportDateRangeForm>
      {filtersActive && (
        <div className="report-active-filters">
          <button type="button" className="secondary-button" onClick={resetFilters}>
            Filtreleri sıfırla
          </button>
        </div>
      )}
      {options.access && <ReportDenied status={options.access} onRevalidate={onRevalidate}
        resource="Personel seçenekleri" onRetry={() => setReload(value => value + 1)} />}
      {!options.access && options.error && (
        <div className="inline-report-error" role="alert">
          Personel seçenekleri yüklenemedi.
          {' '}
          <button type="button" onClick={() => setReload((value) => value + 1)}>Tekrar dene</button>
        </div>
      )}
      {loading && <ReportLoadingState title="Teslim raporu yükleniyor" />}
      {!loading && error && (
        <ReportErrorState title="Teslim raporu yüklenemedi" message={error} onRetry={() => void load()} />
      )}
      {!loading && !error && report && (
        <>
          <DeliveryReportView report={report} onResetFilters={resetFilters} />
          <ServoraListPagination
            label="Teslim raporu sayfaları"
            itemName="grup"
            total={report.total}
            offset={state.offset}
            pageSize={report.limit}
            showSinglePageTotal
            onOffsetChange={(nextOffset) => setSearch(deliverySearch({
              ...state,
              offset: nextOffset,
              canonical: true,
            }))}
          />
        </>
      )}
    </ReportShell>
  );
}
