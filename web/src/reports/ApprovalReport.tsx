import { useReportRead, ReportDenied, type ReportIdentity } from './report-read';
import { useCallback, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';

import { jobEngagementLabel, jobTypeLabels } from '../jobs/job-labels';
import { paths } from '../paths';
import { buildContextState } from '../shell/context-return';
import { useRealtimeInvalidation } from '../realtime/RealtimeProvider';
import {
  OperationalTable,
  type OperationalTableColumn,
  type OperationalTableRow,
} from '../ui/OperationalTable';
import { lastListPageOffset } from '../ui/pagination';
import { ServoraListPagination } from '../ui/antd/ServoraPagination';
import { SegmentedDistributionBar } from './report-charts';
import { formatRefreshTime, formatWaitingDuration } from './report-range';
import { getApprovalReport } from './reports-api';
import { approvalSearch, readApprovalSearch } from './report-search';
import type { ApprovalReportResponse } from './report-types';
import {
  ReportEmptyState,
  ReportErrorState,
  ReportLoadingState,
  ReportShell,
} from './report-shell';

const duration = formatWaitingDuration;

const APPROVAL_QUEUE_CAPTION = 'Onay kuyruğundaki işler';

const APPROVAL_COLUMNS: readonly OperationalTableColumn[] = [
  { key: 'type', title: 'Tür' },
  { key: 'title', title: 'İş' },
  { key: 'assignee', title: 'Personel' },
  { key: 'customer', title: 'Müşteri' },
  { key: 'waiting', title: 'Bekleme süresi' },
];

function approvalQueueRows({ items, offset }: ApprovalReportResponse): OperationalTableRow[] {
  const returnState = buildContextState({
    pathname: paths.approvalReports,
    search: '?' + approvalSearch({ offset, canonical: true }).toString(),
  });
  return items.map((item) => ({
    key: item.id,
    cells: {
      type: item.type === 'SALES_MEETING'
        ? jobEngagementLabel(item.engagementKind)
        : jobTypeLabels[item.type],
      title: (
        <Link
          to={paths.job(item.id)}
          state={returnState}
          aria-label={`${item.title} işini aç`}
        >
          {item.title}
        </Link>
      ),
      assignee: item.assignee.name,
      customer: item.customer?.name ?? '—',
      waiting: duration(item.waitingMinutes),
    },
  }));
}

export function ApprovalReportView({ report }: { report: ApprovalReportResponse }) {
  const values = [
    ['Toplam bekleyen', report.summary.pendingCount],
    ['En uzun bekleme', report.summary.oldestWaitingMinutes === null ? 'Yok' : duration(report.summary.oldestWaitingMinutes)],
    ['Ortalama bekleme', report.summary.averageWaitingMinutes === null ? 'Yok' : duration(report.summary.averageWaitingMinutes)],
    ['2 saatten kısa', report.summary.under2Hours],
    ['2–8 saat', report.summary.between2And8Hours],
    ['8–24 saat', report.summary.between8And24Hours],
    ['24 saatten uzun', report.summary.over24Hours],
  ] as const;
  const slaSegments = [
    { key: 'under2', label: '2 saatten kısa', value: report.summary.under2Hours },
    { key: 'between2And8', label: '2–8 saat', value: report.summary.between2And8Hours },
    { key: 'between8And24', label: '8–24 saat', value: report.summary.between8And24Hours },
    { key: 'over24', label: '24 saatten uzun', value: report.summary.over24Hours },
  ];
  return (
    <>
      <dl className="approval-summary">
        {values.map(([label, value]) => (
          <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
        ))}
      </dl>
      <section className="report-section" aria-labelledby="approval-sla-title">
        <h2 id="approval-sla-title">Bekleme dağılımı</h2>
        <SegmentedDistributionBar segments={slaSegments} />
      </section>
      {report.total === 0
        ? <ReportEmptyState title="Onay bekleyen iş bulunmuyor." description="Onay kuyruğu şu an boş." />
        : report.items.length === 0 ? <ReportEmptyState title="Bu sayfada gösterilecek iş kalmadı." /> : (
          <OperationalTable
            caption={APPROVAL_QUEUE_CAPTION}
            columns={APPROVAL_COLUMNS}
            rows={approvalQueueRows(report)}
            rowHeaderKey="title"
          />
        )}
    </>
  );
}

export function ApprovalReport({ onRevalidate }: ReportIdentity = {}) {
  const [search, setSearch] = useSearchParams();
  const state = readApprovalSearch(search);
  const { begin, report, loading, error, access, refreshedAt } =
    useReportRead<ApprovalReportResponse>(approvalSearch(state).toString());

  useEffect(() => {
    if (!state.canonical) setSearch(approvalSearch(state), { replace: true });
  }, [state, setSearch]);

  const load = useCallback(async () => {
    const read = begin();
    try {
      const next = await getApprovalReport({ limit: 50, offset: state.offset });
      if (!read.succeed(next)) return;
    } catch (reason) {
      read.fail(reason, 'Onay raporu yüklenemedi.');
    }
  }, [begin, state.offset]);

  useEffect(() => { void load(); }, [load]);
  useRealtimeInvalidation(['approval-queue'], () => { void load(); });

  // Only recover an expired page from the current, successfully applied read.
  const recoveryOffset = report && report.total > 0 && !report.items.length && state.offset >= report.total
    ? lastListPageOffset(report.total, report.limit)
    : null;
  useEffect(() => {
    if (recoveryOffset !== null) {
      setSearch(approvalSearch({ offset: recoveryOffset, canonical: true }), { replace: true });
    }
  }, [recoveryOffset, setSearch]);

  const refreshLabel = refreshedAt ? formatRefreshTime(refreshedAt) : null;

  if (access) return <main className="workspace">
    <ReportDenied status={access} onRevalidate={onRevalidate} onRetry={() => void load()} />
  </main>;
  return (
    <ReportShell title="Onay kuyruğu" current="approvals" refreshLabel={refreshLabel}>
      {(loading || recoveryOffset !== null) && <ReportLoadingState title="Onay raporu yükleniyor" />}
      {!loading && error && (
        <ReportErrorState title="Onay raporu yüklenemedi" message={error} onRetry={() => void load()} />
      )}
      {!loading && !error && report && recoveryOffset === null && (
        <>
          <ApprovalReportView report={report} />
          <ServoraListPagination
            label="Onay raporu sayfaları"
            itemName="iş"
            total={report.total}
            offset={state.offset}
            pageSize={report.limit}
            showSinglePageTotal
            onOffsetChange={(nextOffset) => setSearch(approvalSearch({
              offset: nextOffset,
              canonical: true,
            }))}
          />
        </>
      )}
    </ReportShell>
  );
}
