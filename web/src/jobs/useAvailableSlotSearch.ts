import { useEffect, useRef, useState } from 'react';

import { ApiError } from '../services/api';
import { parseWheelValue } from '../ui/wheel-datetime';
import {
  findAvailableSlots,
  type AvailableSlot,
  type AvailableSlotsInput,
} from './jobs-api';
import { isoInstantToLocalDateTime, localDateTimeToIso } from './scheduling';

export type AvailableSlotSearchScope = {
  type: AvailableSlotsInput['type'];
  customerId: string;
  assignedTo: string;
  jobCardId: string | null;
  jobVersion: number | null;
  scheduledStartLocal: string;
  scheduledAt: string;
};

type SearchScope = {
  type: AvailableSlotsInput['type'];
  customerId: string | null;
  assignedTo: string | null;
  jobCardId: string | null;
  jobVersion: number | null;
  expectedJobVersion: number | null;
  enabled: boolean;
};

export type AvailableSlotSearchInputs = {
  type: AvailableSlotsInput['type'];
  customerId: string | null;
  assignedTo: string | null;
  scheduledStartLocal: string;
  jobCardId?: string | null;
  jobVersion?: number | null;
  /**
   * When set, sends `expectedJobVersion` to `POST /api/job-cards/available-slots`
   * and requires the server response to echo the exact matching `jobVersion` receipt.
   */
  expectedJobVersion?: number | null;
  enabled: boolean;
  /**
   * Keep previously returned slots without re-querying when `scheduledStartLocal`
   * moves to one of those returned slots inside the same scope. Callers that must
   * stay aligned to an external anchor (e.g. side-by-side comparison) pass `false`.
   */
  preserveSlotsWhenAnchorMatches?: boolean;
};

export type AvailableSlotSearchResult = {
  slots: AvailableSlot[];
  searching: boolean;
  searched: boolean;
  error: Error | null;
  featureDisabled: boolean;
  /**
   * The versioned comparison cannot be trusted (server `409 VERSION_CONFLICT`
   * or a missing/mismatched `jobVersion` receipt). Callers must invalidate both
   * sides and reload shared state; ordinary request errors stay row-local.
   */
  versionConflict?: boolean;
  anchor: AvailableSlotSearchScope | null;
  resolvedScope: AvailableSlotSearchScope | null;
};

const SEARCH_DEBOUNCE_MS = 250;

/**
 * Advisory Staff slot search. It is deliberately separate
 * from create/patch authority: stale responses are discarded and failures do
 * not block the authoritative submit path.
 */
export function useAvailableSlotSearch(
  inputs: AvailableSlotSearchInputs,
): AvailableSlotSearchResult {
  const [slots, setSlots] = useState<AvailableSlot[]>([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [featureDisabled, setFeatureDisabled] = useState(false);
  const [versionConflict, setVersionConflict] = useState(false);
  const [anchor, setAnchor] = useState<AvailableSlotSearchScope | null>(null);
  const [resolvedScope, setResolvedScope] = useState<AvailableSlotSearchScope | null>(null);
  const requestSeq = useRef(0);
  const slotsRef = useRef<AvailableSlot[]>([]);
  const lastScopeRef = useRef<SearchScope | null>(null);
  const {
    type,
    customerId,
    assignedTo,
    scheduledStartLocal,
    jobCardId,
    jobVersion,
    expectedJobVersion,
    enabled,
    preserveSlotsWhenAnchorMatches = true,
  } = inputs;

  useEffect(() => () => {
    requestSeq.current += 1;
  }, []);

  useEffect(() => {
    const normalizedJobCardId = jobCardId ?? null;
    const normalizedJobVersion = jobVersion ?? null;
    const normalizedExpectedJobVersion = expectedJobVersion ?? null;
    const prevScope = lastScopeRef.current;
    const scopeUnchanged = prevScope !== null
      && prevScope.type === type
      && prevScope.customerId === customerId
      && prevScope.assignedTo === assignedTo
      && prevScope.jobCardId === normalizedJobCardId
      && prevScope.jobVersion === normalizedJobVersion
      && prevScope.expectedJobVersion === normalizedExpectedJobVersion
      && prevScope.enabled === enabled;

    if (
      preserveSlotsWhenAnchorMatches
      && scopeUnchanged
      && scheduledStartLocal
      && slotsRef.current.some((slot) => {
        try {
          return isoInstantToLocalDateTime(slot.startsAt) === scheduledStartLocal;
        } catch {
          return false;
        }
      })
    ) {
      return;
    }

    lastScopeRef.current = {
      type,
      customerId,
      assignedTo,
      jobCardId: normalizedJobCardId,
      jobVersion: normalizedJobVersion,
      expectedJobVersion: normalizedExpectedJobVersion,
      enabled,
    };
    requestSeq.current += 1;
    slotsRef.current = [];
    setSlots([]);
    setSearched(false);
    setError(null);
    setFeatureDisabled(false);
    setVersionConflict(false);
    setResolvedScope(null);
    if (
      !enabled
      || !customerId
      || !assignedTo
      || !scheduledStartLocal
      || parseWheelValue('datetime', scheduledStartLocal) === null
    ) {
      setAnchor(null);
      setSearching(false);
      return;
    }

    if (
      normalizedExpectedJobVersion !== null
      && (
        typeof normalizedExpectedJobVersion !== 'number'
        || !Number.isSafeInteger(normalizedExpectedJobVersion)
        || normalizedExpectedJobVersion < 1
        || typeof normalizedJobCardId !== 'string'
        || normalizedJobCardId.trim().length === 0
      )
    ) {
      setAnchor(null);
      setSearching(false);
      setError(new Error('Geçersiz iş sürümü veya iş kartı kimliği.'));
      setSearched(true);
      return;
    }

    let scheduledAt: string;
    try {
      scheduledAt = localDateTimeToIso(scheduledStartLocal);
    } catch {
      setAnchor(null);
      setSearching(false);
      return;
    }

    const nextScope: AvailableSlotSearchScope = {
      type,
      customerId,
      assignedTo,
      jobCardId: normalizedJobCardId,
      jobVersion: normalizedJobVersion,
      scheduledStartLocal,
      scheduledAt,
    };
    const sequence = requestSeq.current;
    setAnchor(nextScope);
    setSearching(true);
    const payload: AvailableSlotsInput = {
      type,
      customerId,
      assignedTo,
      scheduledAt,
      jobCardId: normalizedJobCardId,
      ...(normalizedExpectedJobVersion !== null
        ? { expectedJobVersion: normalizedExpectedJobVersion }
        : {}),
    };
    const timer = setTimeout(() => {
      void findAvailableSlots(payload).then((result) => {
        if (requestSeq.current !== sequence) return;
        if (normalizedExpectedJobVersion !== null) {
          if (
            typeof result.jobVersion !== 'number'
            || !Number.isSafeInteger(result.jobVersion)
            || result.jobVersion !== normalizedExpectedJobVersion
          ) {
            slotsRef.current = [];
            setSlots([]);
            setResolvedScope(null);
            // A missing/mismatched receipt invalidates the whole versioned
            // comparison, not only this row: callers must reload shared state.
            setVersionConflict(true);
            setFeatureDisabled(false);
            setError(new Error('Uygun saat önerileri doğrulanamadı.'));
            setSearched(true);
            setSearching(false);
            return;
          }
          const confirmedScope: AvailableSlotSearchScope = {
            ...nextScope,
            jobVersion: result.jobVersion,
          };
          slotsRef.current = result.slots;
          setSlots(result.slots);
          setAnchor(confirmedScope);
          setVersionConflict(false);
          setResolvedScope(confirmedScope);
          setSearched(true);
          setSearching(false);
          return;
        }
        slotsRef.current = result.slots;
        setSlots(result.slots);
        setVersionConflict(false);
        setResolvedScope(nextScope);
        setSearched(true);
        setSearching(false);
      }).catch((caught: unknown) => {
        if (requestSeq.current !== sequence) return;
        slotsRef.current = [];
        setSlots([]);
        const isConflict = caught instanceof ApiError && caught.code === 'VERSION_CONFLICT';
        const isInvalidReceipt = normalizedExpectedJobVersion !== null
          && caught instanceof ApiError
          && caught.code === 'INVALID_RESPONSE';
        if (isConflict || isInvalidReceipt) {
          setResolvedScope(null);
          // `versionConflict` marks the versioned comparison as untrustworthy:
          // both a 409 and an absent/wrong receipt require a shared reload.
          setVersionConflict(true);
          setFeatureDisabled(false);
          setError(caught);
          setSearched(true);
          setSearching(false);
          return;
        }
        setVersionConflict(false);
        setResolvedScope(nextScope);
        setSearched(true);
        setSearching(false);
        setFeatureDisabled(caught instanceof Error && 'code' in caught
          && (caught as Error & { code?: unknown }).code === 'NOT_FOUND');
        setError(caught instanceof Error ? caught : new Error('Uygun saatler yüklenemedi.'));
      });
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [
    assignedTo,
    customerId,
    enabled,
    expectedJobVersion,
    jobCardId,
    jobVersion,
    preserveSlotsWhenAnchorMatches,
    scheduledStartLocal,
    type,
  ]);

  return {
    slots,
    searching,
    searched,
    error,
    featureDisabled,
    versionConflict,
    anchor,
    resolvedScope,
  };
}
