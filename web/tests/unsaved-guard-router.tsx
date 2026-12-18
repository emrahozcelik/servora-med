/** @vitest-environment jsdom */
import { act } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';

import { UnsavedChangesProvider } from '../src/navigation/unsaved-changes';

/** The page a guarded leave goes to in the UI-GUARD-001 form tests. */
export const GUARD_ELSEWHERE = '/guard-elsewhere';

/**
 * Mounts `ui` at `pathname` inside the production router shape (one splat
 * data route wrapped by `UnsavedChangesProvider`, as in `main.tsx`), so a
 * form's `useUnsavedChanges` registers with the real guard and `useBlocker`.
 */
export async function renderInGuardedRouter(
  root: { render: (node: React.ReactNode) => void },
  pathname: string,
  ui: React.ReactNode,
) {
  const router = createMemoryRouter([{
    path: '*',
    element: <UnsavedChangesProvider>{ui}</UnsavedChangesProvider>,
  }], { initialEntries: [pathname] });
  await act(async () => root.render(<RouterProvider router={router} />));
  return router;
}

export const guardDialog = () => document.querySelector<HTMLElement>('.unsaved-changes-guard [role="dialog"]');

/** Starts an in-app leave; the guard either holds it (dialog) or lets it through. */
export async function leave(router: ReturnType<typeof createMemoryRouter>) {
  await act(async () => { void router.navigate(GUARD_ELSEWHERE); });
}

export async function clickGuard(label: string) {
  const target = Array.from(document.querySelectorAll<HTMLButtonElement>('.unsaved-changes-guard button'))
    .find((button) => button.textContent?.trim() === label);
  if (!target) throw new Error(`guard button not found: ${label}`);
  await act(async () => target.click());
}

export function unloadBlocked() {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}
