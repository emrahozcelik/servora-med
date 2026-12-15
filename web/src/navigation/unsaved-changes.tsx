import {
  createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode,
} from 'react';
import { useBlocker, type BlockerFunction } from 'react-router-dom';

import { ConfirmationAction } from '../ui/antd/ConfirmationAction';

/**
 * UI-GUARD-001: one platform-wide guard for input that exists only in this page.
 *
 * A form reports its state with `useUnsavedChanges(state, label)`; it never
 * blocks navigation itself. The provider owns the single router blocker (React
 * Router allows one per router), the browser `beforeunload` prompt and the
 * owned confirmation dialog. Only user navigations that leave the current page
 * are asked about: PUSH/POP to another pathname, and an explicit sign-out.
 * REPLACE navigations (system redirects, URL canonicalisation, access-loss
 * redirects) and session/identity loss, which reset the shell without routing,
 * are never held back. Without a provider (component tests under MemoryRouter)
 * the hook still protects reload/close with `beforeunload`.
 */
export type UnsavedChangesState = 'dirty' | 'saving' | 'unconfirmed';

type Entry = { state: UnsavedChangesState; label: string | null };
type LeaveIntent = 'navigate' | 'signOut';

type Registry = {
  set(id: string, entry: Entry | null): void;
  requestLeave(intent: LeaveIntent, proceed: () => void): void;
};

const UnsavedChangesContext = createContext<Registry | null>(null);

const SEVERITY: Record<UnsavedChangesState, number> = { dirty: 1, saving: 2, unconfirmed: 3 };

export function useUnsavedChanges(state: UnsavedChangesState | null, label: string | null = null) {
  const registry = useContext(UnsavedChangesContext);
  const id = useId();
  useEffect(() => {
    if (!registry) return;
    registry.set(id, state ? { state, label } : null);
  }, [registry, id, state, label]);
  useEffect(() => (registry ? () => registry.set(id, null) : undefined), [registry, id]);
  useEffect(() => (!registry && state ? protectUnload() : undefined), [registry, state]);
  /** Drop this form's protection synchronously, e.g. right before a post-save redirect. */
  const release = useCallback(() => registry?.set(id, null), [registry, id]);
  return { release };
}

/** Run a leave action (sign-out) through the guard; runs at once when nothing is unsaved. */
export function useConfirmLeave() {
  const registry = useContext(UnsavedChangesContext);
  return useCallback((intent: LeaveIntent, proceed: () => void) => {
    if (registry) registry.requestLeave(intent, proceed);
    else proceed();
  }, [registry]);
}

function protectUnload() {
  const handler = (event: BeforeUnloadEvent) => {
    event.preventDefault();
    event.returnValue = '';
  };
  window.addEventListener('beforeunload', handler);
  return () => window.removeEventListener('beforeunload', handler);
}

type Copy = { title: string; description: string; confirmLabel: string; cancelLabel: string };

export function unsavedChangesCopy(state: UnsavedChangesState, intent: LeaveIntent): Copy {
  const signOut = intent === 'signOut';
  if (state === 'dirty') {
    return {
      title: 'Kaydedilmemiş değişiklikler var',
      description: signOut
        ? 'Yaptığınız değişiklikler henüz kaydedilmedi. Oturumu kapatırsanız bu bilgiler kaybolacaktır.'
        : 'Yaptığınız değişiklikler henüz kaydedilmedi. Sayfadan ayrılırsanız bu bilgiler kaybolacaktır.',
      confirmLabel: signOut ? 'Kaydetmeden oturumu kapat' : 'Kaydetmeden ayrıl',
      cancelLabel: 'Düzenlemeye devam et',
    };
  }
  if (state === 'saving') {
    return {
      title: 'Kayıt devam ediyor',
      description: signOut
        ? 'Değişiklikleriniz şu anda kaydediliyor. Oturumu kapatırsanız kaydın tamamlanıp tamamlanmadığını göremezsiniz.'
        : 'Değişiklikleriniz şu anda kaydediliyor. Sayfadan ayrılırsanız kaydın tamamlanıp tamamlanmadığını göremezsiniz.',
      confirmLabel: signOut ? 'Yine de oturumu kapat' : 'Yine de ayrıl',
      cancelLabel: 'Sayfada kal',
    };
  }
  return {
    title: 'Kaydın sonucu doğrulanamadı',
    description: signOut
      ? 'Son kaydın sunucuya ulaşıp ulaşmadığı doğrulanamadı. Oturumu kapatırsanız özgün isteği bu sayfadan tekrar deneyemezsiniz.'
      : 'Son kaydın sunucuya ulaşıp ulaşmadığı doğrulanamadı. Sayfadan ayrılırsanız özgün isteği bu sayfadan tekrar deneyemezsiniz.',
    confirmLabel: signOut ? 'Yine de oturumu kapat' : 'Yine de ayrıl',
    cancelLabel: 'Sayfada kal',
  };
}

/** Must render inside a data router (`createBrowserRouter` / `createMemoryRouter`). */
export function UnsavedChangesProvider({ children }: { children: ReactNode }) {
  const entries = useRef(new Map<string, Entry>());
  const [, setRevision] = useState(0);
  const [pendingLeave, setPendingLeave] = useState<{ intent: LeaveIntent; proceed: () => void } | null>(null);

  const set = useCallback((id: string, entry: Entry | null) => {
    const current = entries.current.get(id);
    if (entry === null ? current === undefined : current?.state === entry.state && current.label === entry.label) return;
    if (entry === null) entries.current.delete(id); else entries.current.set(id, entry);
    setRevision((value) => value + 1);
  }, []);

  const requestLeave = useCallback((intent: LeaveIntent, proceed: () => void) => {
    if (entries.current.size === 0) proceed();
    else setPendingLeave({ intent, proceed });
  }, []);

  const shouldBlock = useCallback<BlockerFunction>(({ currentLocation, nextLocation, historyAction }) => (
    entries.current.size > 0
    && historyAction !== 'REPLACE'
    && currentLocation.pathname !== nextLocation.pathname
  ), []);
  const blocker = useBlocker(shouldBlock);

  const protecting = entries.current.size > 0;
  useEffect(() => (protecting ? protectUnload() : undefined), [protecting]);
  // A form that settled while a navigation was held no longer needs the question.
  useEffect(() => {
    if (protecting) return;
    if (blocker.state === 'blocked') blocker.proceed();
    if (pendingLeave) { setPendingLeave(null); pendingLeave.proceed(); }
  }, [protecting, blocker, pendingLeave]);

  const registry = useMemo(() => ({ set, requestLeave }), [set, requestLeave]);

  const held = blocker.state === 'blocked' ? 'navigate' : pendingLeave?.intent ?? null;
  let dialog: ReactNode = null;
  if (held && protecting) {
    const all = [...entries.current.values()];
    const strongest = all.reduce((top, entry) => (SEVERITY[entry.state] > SEVERITY[top] ? entry.state : top), all[0].state);
    const labels = [...new Set(all.filter((entry) => entry.state === strongest && entry.label).map((entry) => entry.label))];
    const copy = unsavedChangesCopy(strongest, held);
    // The guard can open over a modal form drawer (z-index 100) or another
    // dialog, so its own layer is the top one (see .unsaved-changes-guard).
    dialog = (
      <div className="unsaved-changes-guard">
      <ConfirmationAction
        open
        title={copy.title}
        context={labels.length > 0 ? labels.join(', ') : undefined}
        description={copy.description}
        confirmLabel={copy.confirmLabel}
        cancelLabel={copy.cancelLabel}
        destructive
        pending={false}
        onConfirm={() => {
          if (held === 'navigate') blocker.proceed?.();
          else if (pendingLeave) { setPendingLeave(null); pendingLeave.proceed(); }
        }}
        onCancel={() => {
          if (held === 'navigate') blocker.reset?.();
          else setPendingLeave(null);
        }}
      />
      </div>
    );
  }

  return (
    <UnsavedChangesContext.Provider value={registry}>
      {children}
      {dialog}
    </UnsavedChangesContext.Provider>
  );
}
