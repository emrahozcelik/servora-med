import { useEffect, useRef, useState } from 'react';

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
  enabled: boolean;
};

export type AvailableSlotSearchInputs = {
  type: AvailableSlotsInput['type'];
  customerId: string | null;
  assignedTo: string | null;
  scheduledStartLocal: string;
  jobCardId?: string | null;
  jobVersion?: number | null;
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
    enabled,
    preserveSlotsWhenAnchorMatches = true,
  } = inputs;

  useEffect(() => () => {
    requestSeq.current += 1;
  }, []);

  useEffect(() => {
    const normalizedJobCardId = jobCardId ?? null;
    const normalizedJobVersion = jobVersion ?? null;
    const prevScope = lastScopeRef.current;
    const scopeUnchanged = prevScope !== null
      && prevScope.type === type
      && prevScope.customerId === customerId
      && prevScope.assignedTo === assignedTo
      && prevScope.jobCardId === normalizedJobCardId
      && prevScope.jobVersion === normalizedJobVersion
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
      enabled,
    };
    requestSeq.current += 1;
    slotsRef.current = [];
    setSlots([]);
    setSearched(false);
    setError(null);
    setFeatureDisabled(false);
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
    const timer = setTimeout(() => {
      void findAvailableSlots({
        type,
        customerId,
        assignedTo,
        scheduledAt,
        jobCardId: normalizedJobCardId,
      }).then((result) => {
        if (requestSeq.current !== sequence) return;
        slotsRef.current = result.slots;
        setSlots(result.slots);
        setResolvedScope(nextScope);
        setSearched(true);
        setSearching(false);
      }).catch((caught: unknown) => {
        if (requestSeq.current !== sequence) return;
        slotsRef.current = [];
        setSlots([]);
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
    jobCardId,
    jobVersion,
    preserveSlotsWhenAnchorMatches,
    scheduledStartLocal,
    type,
  ]);

  return { slots, searching, searched, error, featureDisabled, anchor, resolvedScope };
}
