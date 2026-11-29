import { useId } from 'react';

import { SignalGlyph, type SignalGlyphName } from '../ui/signal-icons';
import { formatWheelDisplay } from '../ui/wheel-datetime';
import { formatScheduledSlotRange } from './assignment-transfer-helpers';
import type { AvailableSlot } from './jobs-api';
import type { AvailableSlotSearchResult } from './useAvailableSlotSearch';

export type StaffSlotComparisonRowState =
  | { kind: 'loading' }
  | { kind: 'stale' }
  | { kind: 'unavailable' }
  | { kind: 'error' }
  | { kind: 'empty' }
  | { kind: 'ready'; earliestSlot: AvailableSlot };

export type StaffSlotComparisonExpectedScope = {
  type: 'SALES_MEETING' | 'PRODUCT_DELIVERY';
  customerId: string;
  jobCardId: string;
  jobVersion: number;
  scheduledAt: string;
};

/**
 * Derive an independent comparison row state, verifying that any non-loading
 * result strictly matches the expected job, assignee, and anchor instant.
 */
export function deriveStaffSlotComparisonRowState(
  result: AvailableSlotSearchResult,
  expectedScope: StaffSlotComparisonExpectedScope & { assignedTo: string },
): StaffSlotComparisonRowState {
  if (result.versionConflict) return { kind: 'stale' };
  if (result.searching) return { kind: 'loading' };

  const validExpectedVersion =
    typeof expectedScope.jobVersion === 'number'
    && Number.isSafeInteger(expectedScope.jobVersion)
    && expectedScope.jobVersion >= 1;
  const resolved = result.resolvedScope;
  const scopeMatches = validExpectedVersion
    && resolved !== null
    && resolved.type === expectedScope.type
    && resolved.customerId === expectedScope.customerId
    && resolved.assignedTo === expectedScope.assignedTo
    && resolved.jobCardId === expectedScope.jobCardId
    && resolved.jobVersion !== null
    && resolved.jobVersion === expectedScope.jobVersion
    && resolved.scheduledAt === expectedScope.scheduledAt;

  if (!scopeMatches) {
    return result.searched || result.error !== null || result.featureDisabled || result.slots.length > 0
      ? { kind: 'stale' }
      : { kind: 'loading' };
  }

  if (result.featureDisabled) return { kind: 'unavailable' };
  if (result.error) return { kind: 'error' };
  if (!result.searched) return { kind: 'loading' };

  const earliest = result.slots[0];
  if (!earliest) return { kind: 'empty' };
  return { kind: 'ready', earliestSlot: earliest };
}

function chipPresentation(state: StaffSlotComparisonRowState): {
  className: string;
  glyph: SignalGlyphName;
  label: string;
} {
  switch (state.kind) {
    case 'ready':
      return {
        className: 'status-chip status-chip--accepted',
        glyph: 'check',
        label: '',
      };
    case 'empty':
      return {
        className: 'status-chip status-chip--waiting_approval',
        glyph: 'circle',
        label: 'Uygun saat önerisi bulunamadı',
      };
    case 'stale':
      return {
        className: 'status-chip status-chip--waiting_approval',
        glyph: 'exclamation',
        label: 'Güncel değil',
      };
    case 'error':
      return {
        className: 'status-chip status-chip--cancelled',
        glyph: 'exclamation',
        label: 'Yüklenemedi',
      };
    case 'unavailable':
      return {
        className: 'status-chip',
        glyph: 'exclamation',
        label: 'Kullanılamıyor',
      };
    case 'loading':
      return {
        className: 'status-chip',
        glyph: 'clock',
        label: 'Aranıyor…',
      };
  }
}

function safeFormatSlot(slot: AvailableSlot): string | null {
  try {
    return formatScheduledSlotRange(slot.startsAt, slot.endsAt);
  } catch {
    return null;
  }
}

function settledRowSummary(
  roleLabel: string,
  staffName: string,
  state: StaffSlotComparisonRowState,
  formattedSlot: string | null,
): string | null {
  switch (state.kind) {
    case 'loading':
      return null;
    case 'ready':
      return formattedSlot ? `${roleLabel} ${staffName}: en erken öneri ${formattedSlot}` : null;
    case 'empty':
      return `${roleLabel} ${staffName}: uygun saat önerisi bulunamadı`;
    case 'error':
      return `${roleLabel} ${staffName}: uygun saat önerileri yüklenemedi`;
    case 'unavailable':
      return `${roleLabel} ${staffName}: uygun saat önerisi araması kullanılamıyor`;
    case 'stale':
      return `${roleLabel} ${staffName}: öneri sonucu güncel seçimle eşleşmiyor`;
  }
}

/**
 * Advisory flattened comparison of the earliest returned slot suggestion on
 * the same schedule anchor for the current Staff and the selected replacement.
 */
export function StaffSlotComparison({
  anchorLocal,
  anchorIso,
  expectedScope,
  currentStaff,
  selectedStaff,
  conflictInvalidated = false,
}: {
  anchorLocal: string;
  anchorIso: string;
  expectedScope: StaffSlotComparisonExpectedScope;
  currentStaff: {
    id: string;
    name: string;
    result: AvailableSlotSearchResult;
  };
  selectedStaff: {
    id: string;
    name: string;
    result: AvailableSlotSearchResult;
  };
  conflictInvalidated?: boolean;
}) {
  const anchorId = useId();
  const anchorLabel = formatWheelDisplay('datetime', anchorLocal) || anchorLocal;
  const anyConflict = Boolean(
    conflictInvalidated
    || currentStaff.result.versionConflict
    || selectedStaff.result.versionConflict,
  );

  const rows = [
    {
      role: 'current' as const,
      roleLabel: 'Mevcut sorumlu',
      staffName: currentStaff.name,
      state: anyConflict
        ? ({ kind: 'stale' } as const)
        : deriveStaffSlotComparisonRowState(currentStaff.result, {
            ...expectedScope,
            assignedTo: currentStaff.id,
          }),
    },
    {
      role: 'selected' as const,
      roleLabel: 'Seçilen personel',
      staffName: selectedStaff.name,
      state: anyConflict
        ? ({ kind: 'stale' } as const)
        : deriveStaffSlotComparisonRowState(selectedStaff.result, {
            ...expectedScope,
            assignedTo: selectedStaff.id,
          }),
    },
  ].map((row) => {
    const formattedSlot =
      row.state.kind === 'ready' ? safeFormatSlot(row.state.earliestSlot) : null;
    const effectiveState: StaffSlotComparisonRowState =
      row.state.kind === 'ready' && formattedSlot === null
        ? { kind: 'error' }
        : row.state;
    return {
      ...row,
      formattedSlot,
      effectiveState,
      chip: chipPresentation(effectiveState),
    };
  });

  const statusAnnouncement = rows
    .map((row) => settledRowSummary(row.roleLabel, row.staffName, row.effectiveState, row.formattedSlot))
    .filter((item): item is string => item !== null)
    .join('. ');

  return (
    <div
      className="field-group manager-recovery-slot-comparison"
      data-recovery-slot-comparison="true"
    >
      <p className="sr-only" role="status" data-slot-comparison-status="true">
        {statusAnnouncement}
      </p>
      <p className="form-help" id={anchorId} data-slot-comparison-anchor="true">
        En erken uygun saat önerisi (aynı başlangıç: <time dateTime={anchorIso}>{anchorLabel}</time>)
      </p>
      <dl
        className="job-row-facts manager-recovery-slot-comparison-list"
        aria-describedby={anchorId}
      >
        {rows.map((row) => (
          <div
            key={row.role}
            data-slot-comparison-role={row.role}
            data-slot-comparison-state={row.effectiveState.kind}
          >
            <dt>{row.roleLabel} · {row.staffName}</dt>
            <dd>
              <span className={row.chip.className} data-slot-comparison-chip={row.effectiveState.kind}>
                <span className="status-chip-shape" aria-hidden="true">
                  <SignalGlyph name={row.chip.glyph} className="status-chip-icon" size={14} />
                </span>
                {row.effectiveState.kind === 'ready' && row.formattedSlot ? (
                  <time dateTime={row.effectiveState.earliestSlot.startsAt}>{row.formattedSlot}</time>
                ) : (
                  row.chip.label
                )}
              </span>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
