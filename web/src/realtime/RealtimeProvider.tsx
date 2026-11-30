import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

const REALTIME_EVENT_NAME = 'servora.change';
const FALLBACK_RECONCILIATION_MS = 60_000;

// Canonical server entity types (server/src/modules/realtime/types.ts).
// The parser is an explicit allowlist, not permissive.
const REALTIME_ENTITY_TYPES = new Set([
  'job-card',
  'calendar-event',
  'conversation',
  'confidential-note',
  'notification-center',
]);

type RealtimeEntityType = 'job-card' | 'calendar-event' | 'conversation' | 'confidential-note' | 'notification-center';

function isRealtimeEntityType(value: unknown): value is RealtimeEntityType {
  return typeof value === 'string' && REALTIME_ENTITY_TYPES.has(value as RealtimeEntityType);
}

const CHANGE_TYPES = new Set([
  'job.created',
  'job.assignment_changed',
  'job.accepted',
  'job.started',
  'job.submitted_for_approval',
  'job.approved',
  'job.revision_requested',
  'job.cancelled',
  'job.invalidated',
  'job.updated',
  'calendar.created',
  'calendar.updated',
  'calendar.cancelled',
  'calendar.reminder_due',
  'conversation.created',
  'message.sent',
  'confidential-note.created',
  'notification.state_changed',
]);

type RealtimeChangeEnvelope = Readonly<{
  id: string;
  type: string;
  entity: Readonly<{ type: RealtimeEntityType; id: string }>;
  resourceKeys: readonly string[];
  occurredAt: string;
}>;

type RealtimeSyncRequiredEnvelope = Readonly<{
  id: string;
  type: 'sync.required';
  resourceKeys: readonly ['workspace'];
  occurredAt: string;
}>;

type RealtimeEnvelope = RealtimeChangeEnvelope | RealtimeSyncRequiredEnvelope;

export type RealtimeConnectionState = 'connecting' | 'connected' | 'disconnected';
export type RealtimeInvalidationReason = 'change' | 'initial' | 'reconcile' | 'fallback';

export type RealtimeEventSource = Readonly<{
  addEventListener(type: string, listener: EventListener): void;
  removeEventListener(type: string, listener: EventListener): void;
  close(): void;
}>;

export type RealtimeEventSourceFactory = (url: string) => RealtimeEventSource | null;

type RealtimeContextValue = Readonly<{
  connectionState: RealtimeConnectionState;
  subscribe(resourceKeys: readonly string[], callback: () => void): () => void;
  subscribeWithReason(resourceKeys: readonly string[], callback: (reason: RealtimeInvalidationReason) => void): () => void;
}>;

const inertRealtimeContext: RealtimeContextValue = {
  connectionState: 'disconnected',
  subscribe: () => () => {},
  subscribeWithReason: () => () => {},
};

const RealtimeContext = createContext<RealtimeContextValue>(inertRealtimeContext);

function isCursor(value: unknown): value is string {
  return typeof value === 'string' && /^(0|[1-9]\d*)$/.test(value);
}

function isOccurredAt(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function isResourceKeys(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((key) => typeof key === 'string' && key.length > 0);
}

function parseEnvelope(input: string): RealtimeEnvelope | null {
  let value: unknown;
  try {
    value = JSON.parse(input);
  } catch {
    return null;
  }
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (!isCursor(record.id) || !isOccurredAt(record.occurredAt) || !isResourceKeys(record.resourceKeys)) return null;
  if (record.type === 'sync.required') {
    if (record.resourceKeys.length !== 1 || record.resourceKeys[0] !== 'workspace') return null;
    return {
      id: record.id,
      type: 'sync.required',
      resourceKeys: ['workspace'],
      occurredAt: record.occurredAt,
    };
  }
  if (typeof record.type !== 'string' || !CHANGE_TYPES.has(record.type)) return null;
  if (!record.entity || typeof record.entity !== 'object') return null;
  const entity = record.entity as Record<string, unknown>;
  if (
    !isRealtimeEntityType(entity.type)
    || typeof entity.id !== 'string' || entity.id.length === 0
  ) {
    return null;
  }
  return {
    id: record.id,
    type: record.type,
    entity: { type: entity.type, id: entity.id },
    resourceKeys: record.resourceKeys,
    occurredAt: record.occurredAt,
  };
}

function defaultEventSourceFactory(url: string): RealtimeEventSource | null {
  return typeof EventSource === 'function' ? new EventSource(url) : null;
}

export function RealtimeProvider({
  children,
  eventSourceFactory = defaultEventSourceFactory,
}: {
  children: ReactNode;
  eventSourceFactory?: RealtimeEventSourceFactory;
}) {
  const subscriptions = useRef(new Map<string, Set<(reason: RealtimeInvalidationReason) => void>>());
  const queuedCallbacks = useRef(new Map<(reason: RealtimeInvalidationReason) => void, RealtimeInvalidationReason>());
  const flushQueued = useRef(false);
  const lastCursor = useRef<bigint | null>(null);
  const hasConnected = useRef(false);
  const [connectionState, setConnectionState] = useState<RealtimeConnectionState>('connecting');

  const queueCallbacks = useCallback((callbacks: Iterable<(reason: RealtimeInvalidationReason) => void>, reason: RealtimeInvalidationReason) => {
    for (const callback of callbacks) {
      const queued = queuedCallbacks.current.get(callback);
      const priority = { change: 0, initial: 1, fallback: 2, reconcile: 3 } as const;
      if (!queued || priority[reason] > priority[queued]) queuedCallbacks.current.set(callback, reason);
    }
    if (flushQueued.current || queuedCallbacks.current.size === 0) return;
    flushQueued.current = true;
    queueMicrotask(() => {
      flushQueued.current = false;
      const pending = [...queuedCallbacks.current.entries()];
      queuedCallbacks.current.clear();
      pending.forEach(([callback, callbackReason]) => callback(callbackReason));
    });
  }, []);

  const reconcileAll = useCallback((reason: RealtimeInvalidationReason = 'reconcile') => {
    const callbacks = new Set<(reason: RealtimeInvalidationReason) => void>();
    subscriptions.current.forEach((registered) => registered.forEach((callback) => callbacks.add(callback)));
    queueCallbacks(callbacks, reason);
  }, [queueCallbacks]);

  const subscribeWithReason = useCallback((resourceKeys: readonly string[], callback: (reason: RealtimeInvalidationReason) => void) => {
    resourceKeys.forEach((resourceKey) => {
      const registered = subscriptions.current.get(resourceKey) ?? new Set<(reason: RealtimeInvalidationReason) => void>();
      registered.add(callback);
      subscriptions.current.set(resourceKey, registered);
    });
    return () => {
      resourceKeys.forEach((resourceKey) => {
        const registered = subscriptions.current.get(resourceKey);
        if (!registered) return;
        registered.delete(callback);
        if (registered.size === 0) subscriptions.current.delete(resourceKey);
      });
    };
  }, []);
  const subscribe = useCallback((resourceKeys: readonly string[], callback: () => void) =>
    subscribeWithReason(resourceKeys, () => callback()), [subscribeWithReason]);

  useEffect(() => {
    const eventSource = eventSourceFactory('/api/realtime/events');
    if (!eventSource) {
      setConnectionState('disconnected');
      return;
    }
    const onOpen: EventListener = () => {
      setConnectionState('connected');
      const reason = hasConnected.current ? 'reconcile' : 'initial';
      hasConnected.current = true;
      reconcileAll(reason);
    };
    const onError: EventListener = () => setConnectionState('disconnected');
    const onChange: EventListener = (event) => {
      if (!(event instanceof MessageEvent) || typeof event.data !== 'string') return;
      const envelope = parseEnvelope(event.data);
      if (!envelope) return;
      const cursor = BigInt(envelope.id);
      if (lastCursor.current !== null && cursor <= lastCursor.current) return;
      lastCursor.current = cursor;
      if (envelope.type === 'sync.required') {
        reconcileAll();
        return;
      }
      const callbacks = new Set<(reason: RealtimeInvalidationReason) => void>();
      envelope.resourceKeys.forEach((resourceKey) => {
        subscriptions.current.get(resourceKey)?.forEach((callback) => callbacks.add(callback));
      });
      queueCallbacks(callbacks, 'change');
    };
    eventSource.addEventListener('open', onOpen);
    eventSource.addEventListener('error', onError);
    eventSource.addEventListener(REALTIME_EVENT_NAME, onChange);
    return () => {
      eventSource.removeEventListener('open', onOpen);
      eventSource.removeEventListener('error', onError);
      eventSource.removeEventListener(REALTIME_EVENT_NAME, onChange);
      eventSource.close();
    };
  }, [eventSourceFactory, queueCallbacks, reconcileAll]);

  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') reconcileAll(); };
    const onFocus = () => reconcileAll();
    const onOnline = () => reconcileAll();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onOnline);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onOnline);
    };
  }, [reconcileAll]);

  useEffect(() => {
    if (connectionState !== 'disconnected') return;
    const timer = window.setInterval(() => reconcileAll('fallback'), FALLBACK_RECONCILIATION_MS);
    return () => window.clearInterval(timer);
  }, [connectionState, reconcileAll]);

  const context = useMemo<RealtimeContextValue>(() => ({ connectionState, subscribe, subscribeWithReason }), [connectionState, subscribe, subscribeWithReason]);
  return <RealtimeContext.Provider value={context}>{children}</RealtimeContext.Provider>;
}

export function useRealtimeConnectionState() {
  return useContext(RealtimeContext).connectionState;
}

export function useRealtimeInvalidation(resourceKeys: readonly string[], onInvalidate: () => void) {
  const { subscribe } = useContext(RealtimeContext);
  const callback = useRef(onInvalidate);
  callback.current = onInvalidate;
  const key = resourceKeys.join('\u001f');
  const stableResourceKeys = useMemo(() => key ? key.split('\u001f') : [], [key]);
  useEffect(() => subscribe(stableResourceKeys, () => callback.current()), [stableResourceKeys, subscribe]);
}

export function useRealtimeInvalidationWithReason(
  resourceKeys: readonly string[],
  onInvalidate: (reason: RealtimeInvalidationReason) => void,
) {
  const { subscribeWithReason } = useContext(RealtimeContext);
  const callback = useRef(onInvalidate);
  callback.current = onInvalidate;
  const key = resourceKeys.join('\u001f');
  const stableResourceKeys = useMemo(() => key ? key.split('\u001f') : [], [key]);
  useEffect(() => subscribeWithReason(stableResourceKeys, (reason) => callback.current(reason)), [stableResourceKeys, subscribeWithReason]);
}
