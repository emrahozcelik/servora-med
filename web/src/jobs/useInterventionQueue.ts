import { useCallback } from 'react';

import { getInterventionPage, type InterventionFilter } from './intervention-queue-api';
import { useInterventionFeed } from './useInterventionFeed';

export type { InterventionQueuePhase } from './useInterventionFeed';

export function useInterventionQueue(filter: InterventionFilter) {
  const read = useCallback(
    (cursor: string | undefined, signal: AbortSignal) => getInterventionPage(filter, cursor, signal),
    [filter],
  );
  return useInterventionFeed(read, 'Müdahale listesi yenilenemedi.');
}
