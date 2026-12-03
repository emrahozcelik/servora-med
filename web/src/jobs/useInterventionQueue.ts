import { useCallback } from 'react';

import { getInterventionPage, type InterventionFilter } from './intervention-queue-api';
import { useInterventionFeed } from './useInterventionFeed';

import type { InterventionDataScope } from './intervention-filters';

export type { InterventionQueuePhase } from './useInterventionFeed';

export function useInterventionQueue(filter: InterventionFilter, scope: InterventionDataScope = 'ALL') {
  const read = useCallback(
    (cursor: string | undefined, signal: AbortSignal) => getInterventionPage(filter, cursor, signal, scope),
    [filter, scope],
  );
  return useInterventionFeed(read, 'Müdahale listesi yenilenemedi.');
}
