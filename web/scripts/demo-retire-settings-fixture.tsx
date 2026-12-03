/**
 * Rendered fixture for DEMO-RETIRE slice A (settings surfaces after the
 * "Demo verileri" card was removed).
 *
 * Real production components (AppShell + SettingsLandingPage /
 * DataManagementPage), the owned Ant provider, production CSS and deterministic
 * synthetic medical / dental B2B data. No server, no database: the
 * data-management summary request is answered at the fetch boundary so the
 * production `getDataManagementSummary` + `parseDataManagementSummary` path is
 * exercised, and every other `/api/` call receives an empty success payload.
 *
 * Follows the established `web/scripts/login-overview-fixture.tsx` pattern
 * (real AppShell, all API calls stubbed at the fetch boundary).
 */
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';

import { AppShell } from '../src/AppShell';
import { DataManagementPage } from '../src/settings/DataManagementPage';
import { SettingsLandingPage } from '../src/settings/SettingsPages';
import type { CurrentUser } from '../src/services/api';
import { ServoraAntProvider } from '../src/ui/antd';
import '../src/styles.css';

declare global {
  interface Window {
    __demoRetireRequests: string[];
    __demoRetireStubbed: string[];
  }
}

export const adminUser: CurrentUser = {
  id: '33333333-3333-4333-8333-333333333333',
  organizationId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  name: 'Deniz Sistem Yöneticisi',
  email: 'deniz@example.invalid',
  role: 'ADMIN',
  mustChangePassword: false,
  isActive: true,
  version: 7,
  capabilities: {
    overviewDashboard: true,
    calendar: true,
    messaging: true,
    duplicateCustomerComparison: true,
    backup: true,
  },
  support: { displayLabel: 'Destek', email: null, helpUrl: null },
};

export const summary = {
  customers: { total: 128, prospect: 14, active: 102, inactive: 12 },
  contacts: { total: 241, active: 230, inactive: 11 },
  products: { total: 86, active: 79, inactive: 7 },
  staff: { total: 9, active: 8, inactive: 1 },
};

window.__demoRetireRequests = [];
window.__demoRetireStubbed = [];
// The shell tolerates a missing realtime transport; the fixture has no server.
Object.defineProperty(window, 'EventSource', { configurable: true, value: undefined });

window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string'
    ? input
    : input instanceof URL
      ? input.toString()
      : input.url;
  const path = new URL(url, window.location.origin).pathname;
  window.__demoRetireRequests.push(path);
  window.__demoRetireStubbed.push(path);
  if (path === '/api/admin/data-management/summary') {
    return Promise.resolve(new Response(JSON.stringify(summary), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }));
  }
  // Any other request the shell or page makes (notification counts, install
  // state, ...) is answered with an empty success payload instead of touching
  // the network. Recorded so the report can list exactly what was stubbed.
  return Promise.resolve(new Response(JSON.stringify({
    items: [], total: 0, limit: 20, offset: 0, unreadCount: 0,
  }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  }));
};

const params = new URLSearchParams(window.location.search);
const surface = params.get('surface');
const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('fixture root missing');

const path = surface === 'settings-landing' ? '/settings' : '/settings/data-management';
const page = surface === 'settings-landing'
  ? <SettingsLandingPage user={adminUser} />
  : surface === 'data-management'
    ? <DataManagementPage user={adminUser} />
    : (() => { throw new Error('Unknown fixture surface: ' + String(surface)); })();

createRoot(rootElement).render(
  <ServoraAntProvider>
    <MemoryRouter initialEntries={[path]}>
      <AppShell user={adminUser} pendingSignOut={false} onSignOut={() => {}}>
        {page}
      </AppShell>
    </MemoryRouter>
  </ServoraAntProvider>,
);
