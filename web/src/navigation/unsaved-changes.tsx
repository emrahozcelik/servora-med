import {
  createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode,
} from 'react';
import { useBlocker, type BlockerFunction, type Location } from 'react-router-dom';

import { ConfirmationAction } from '../ui/antd/ConfirmationAction';

/**
 * UI-GUARD-001: one platform-wide guard for input that exists only in this page.
 *
 * A form reports its state with `useUnsavedChanges(state, label, options)`; it
 * never blocks navigation itself. The provider owns the single router blocker
 * (React Router allows one per router), the browser `beforeunload` prompt and
 * the owned confirmation dialog.
 *
 * - A navigation is held when it leaves a registered form's record. By default
 *   the record is the pathname plus search (a screen keyed by query parameters
 *   is rebuilt when they change); a form whose record is the pathname alone
 *   passes `sameRecord: samePathname`.
 * - Only navigations marked with `bypassUnsavedChanges()` pass unconditionally
 *   (system redirects such as access/module loss). REPLACE is not an exemption.
 *   The mark lives in that history entry, so a later back/forward (POP) onto
 *   it is the user's own navigation and is still held.
 * - Session or identity loss resets the shell without routing and never asks.
 * - A held navigation or sign-out continues only when every protecting form
 *   reports a successful save (`saved()`); if any of them disappears another
 *   way (unmount, read-only, access loss, release) it is cancelled and the
 *   user stays.
 *
 * Without a provider (component tests under MemoryRouter) the hook still
 * protects reload/close with `beforeunload`.
 */
export type UnsavedChangesState = 'dirty' | 'saving' | 'unconfirmed';
export type SameRecord = (current: Location, next: Location) => boolean;
type LeaveIntent = 'navigate' | 'signOut';

const BYPASS_KEY = '__unsavedChangesBypass';

/** Navigation state for a system redirect that must never be held (access/module loss). */
export function bypassUnsavedChanges(state: Record<string, unknown> = {}) {
  return { ...state, [BYPASS_KEY]: true };
}

export const samePathname: SameRecord = (current, next) => current.pathname === next.pathname;
const samePathAndSearch: SameRecord = (current, next) => current.pathname === next.pathname
  && current.search === next.search;

type Entry = { state: UnsavedChangesState; label: string | null; sameRecord: SameRecord };

type Registry = {
  set(id: string, entry: Entry | null, reason?: 'saved'): void;
  requestLeave(intent: LeaveIntent, proceed: () => void): void;
};

const UnsavedChangesContext = createContext<Registry | null>(null);

const SEVERITY: Record<UnsavedChangesState, number> = { dirty: 1, saving: 2, unconfirmed: 3 };

export function useUnsavedChanges(
  state: UnsavedChangesState | null,
  label: string | null = null,
  { sameRecord = samePathAndSearch }: { sameRecord?: SameRecord } = {},
) {
  const registry = useContext(UnsavedChangesContext);
  const id = useId();
  const sameRecordRef = useRef(sameRecord);
  sameRecordRef.current = sameRecord;
  const stableSameRecord = useCallback<SameRecord>((current, next) => sameRecordRef.current(current, next), []);
  useEffect(() => {
    if (!registry) return;
    registry.set(id, state ? { state, label, sameRecord: stableSameRecord } : null);
  }, [registry, id, state, label, stableSameRecord]);
  useEffect(() => (registry ? () => registry.set(id, null) : undefined), [registry, id]);
  useEffect(() => (!registry && state ? protectUnload() : undefined), [registry, state]);
  return useMemo(() => ({
    /** Drop protection synchronously, e.g. right before a post-save redirect. */
    release: () => registry?.set(id, null),
    /** The save succeeded: drop protection and let a held leave continue. */
    saved: () => registry?.set(id, null, 'saved'),
  }), [registry, id]);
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
  const leaving = intent === 'signOut' ? 'Oturumu kapatırsanız' : 'Sayfadan ayrılırsanız';
  const signOut = intent === 'signOut';
  if (state === 'dirty') {
    return {
      title: 'Kaydedilmemiş değişiklikler var',
      description: `${leaving} kaydedilmemiş bilgileriniz kaybolacaktır.`,
      confirmLabel: signOut ? 'Kaydetmeden oturumu kapat' : 'Kaydetmeden ayrıl',
      cancelLabel: 'Düzenlemeye devam et',
    };
  }
  if (state === 'saving') {
    return {
      title: 'Kayıt devam ediyor',
      description: `${leaving} kaydın tamamlanıp tamamlanmadığını göremezsiniz.`,
      confirmLabel: signOut ? 'Yine de oturumu kapat' : 'Yine de ayrıl',
      cancelLabel: 'Sayfada kal',
    };
  }
  return {
    title: 'Kaydın sonucu doğrulanamadı',
    description: `${leaving} özgün kayıt isteğini bu sayfadan tekrar deneyemezsiniz.`,
    confirmLabel: signOut ? 'Yine de oturumu kapat' : 'Yine de ayrıl',
    cancelLabel: 'Sayfada kal',
  };
}

type Held = { intent: LeaveIntent; proceed: () => void } | null;

/** Must render inside a data router (`createBrowserRouter` / `createMemoryRouter`). */
export function UnsavedChangesProvider({ children }: { children: ReactNode }) {
  const entries = useRef(new Map<string, Entry>());
  const [, setRevision] = useState(0);
  const [pendingSignOut, setPendingSignOut] = useState<Held>(null);
  // A form left without a successful save since the current leave was held.
  // Sticky until the next hold, so a later save by another form cannot undo it.
  const leftUnsaved = useRef(false);

  const set = useCallback((id: string, entry: Entry | null, reason?: 'saved') => {
    const current = entries.current.get(id);
    if (entry === null) {
      if (current === undefined) return;
      entries.current.delete(id);
      if (reason !== 'saved') leftUnsaved.current = true;
    } else {
      if (current?.state === entry.state && current.label === entry.label && current.sameRecord === entry.sameRecord) return;
      entries.current.set(id, entry);
    }
    setRevision((value) => value + 1);
  }, []);

  const requestLeave = useCallback((intent: LeaveIntent, proceed: () => void) => {
    if (entries.current.size === 0) { proceed(); return; }
    leftUnsaved.current = false;
    setPendingSignOut({ intent, proceed });
  }, []);

  const shouldBlock = useCallback<BlockerFunction>(({ currentLocation, nextLocation, historyAction }) => {
    // The mark only exempts the redirect itself, never a POP back onto its entry.
    const state = nextLocation.state as Record<string, unknown> | null;
    if (historyAction !== 'POP' && state && state[BYPASS_KEY] === true) return false;
    for (const entry of entries.current.values()) {
      if (!entry.sameRecord(currentLocation, nextLocation)) {
        leftUnsaved.current = false;
        return true;
      }
    }
    return false;
  }, []);
  const blocker = useBlocker(shouldBlock);

  const protecting = entries.current.size > 0;
  useEffect(() => (protecting ? protectUnload() : undefined), [protecting]);

  // Protection disappeared while a leave was held: continue only when every
  // form left with a reported successful save; otherwise stay.
  useLayoutEffect(() => {
    if (protecting) return;
    const allSaved = !leftUnsaved.current;
    if (blocker.state === 'blocked') {
      if (allSaved) blocker.proceed(); else blocker.reset();
    }
    if (pendingSignOut) {
      setPendingSignOut(null);
      if (allSaved) pendingSignOut.proceed();
    }
  }, [protecting, blocker, pendingSignOut]);

  const registry = useMemo(() => ({ set, requestLeave }), [set, requestLeave]);

  const held = blocker.state === 'blocked' ? 'navigate' : pendingSignOut?.intent ?? null;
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
            else if (pendingSignOut) { setPendingSignOut(null); pendingSignOut.proceed(); }
          }}
          onCancel={() => {
            if (held === 'navigate') blocker.reset?.();
            else setPendingSignOut(null);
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
