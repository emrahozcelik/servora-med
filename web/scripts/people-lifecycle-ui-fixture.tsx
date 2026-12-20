import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';

import { StaffDirectoryView } from '../src/StaffProfiles';
import { UserDetailView, UserListView } from '../src/UserManagement';
import type { ManagedUser, StaffProfile } from '../src/services/people-api';
import type { PeopleStatusFilter } from '../src/ui/PeopleStatusFilter';
import { ServoraAntProvider } from '../src/ui/antd/ServoraAntProvider';
import '../src/styles.css';

declare global {
  interface Window {
    __peopleRequests: string[];
    __releasePeopleAction: () => void;
  }
}

const params = new URLSearchParams(window.location.search);
const view = params.get('view') ?? 'users';
const admin = { id: 'admin-1', organizationId: 'org-1', role: 'ADMIN' } as const;

function makeUser(index: number, active: boolean, role: ManagedUser['role'] = 'STAFF'): ManagedUser {
  return {
    id: 'person-' + index, organizationId: 'org-1',
    name: 'Sentetik Personel ' + index, email: 'person' + index + '@example.test',
    role, mustChangePassword: false, isActive: active, version: 1,
    lastLoginAt: null, createdAt: '2026-11-01T10:00:00.000Z', updatedAt: '2026-11-01T10:00:00.000Z',
  };
}

const activeUsers = Array.from({ length: 8 }, (_, index) => makeUser(index + 1, true));
const inactiveStaff = makeUser(90, false);
const inactiveManager = makeUser(91, false, 'MANAGER');
const activeManager = makeUser(92, true, 'MANAGER');
const users = [...activeUsers, inactiveStaff, inactiveManager];
const staffExamples = [
  ['Selin Kaya', 'Saha satış uzmanı', 'Ankara'],
  ['Barış Yıldız', 'Saha servis teknisyeni', 'İzmir'],
  ['Elif Aydın', 'Bölge operasyon uzmanı', 'Ankara'],
  ['Murat Koç', 'Saha satış uzmanı', 'Bursa'],
  ['Zeynep Arslan', 'Medikal ürün uzmanı', 'İstanbul'],
  ['Deniz Akın', 'Satış temsilcisi', 'Eskişehir'],
];
const profiles: StaffProfile[] = users.filter((user) => user.role === 'STAFF').map((user, index) => {
  const [name, title, region] = staffExamples[index] ?? [user.name, 'Saha uzmanı', 'Ankara'];
  return {
    id: 'profile-' + user.id, user: { ...user, name }, title, phone: null, region,
    managerUserId: index === 5 ? null : activeManager.id, managerName: index === 5 ? null : 'Mert Yılmaz', version: 1,
    counters: { open: 4 - (index % 4), waitingApproval: index % 3, revisionRequested: 0, completedThisMonth: 0, overdue: index % 3 === 0 ? 1 : 0 },
  };
});

window.__peopleRequests = [];
let releaseAction: (() => void) | undefined;
window.__releasePeopleAction = () => {
  const release = releaseAction;
  releaseAction = undefined;
  release?.();
};

Object.defineProperty(window, 'fetch', {
  configurable: true,
  value: async (input: RequestInfo | URL) => {
    const url = new URL(typeof input === 'string' ? input : input.toString(), window.location.origin);
    if (url.pathname === '/api/users/' + activeManager.id + '/deactivate') {
      window.__peopleRequests.push(url.pathname);
      await new Promise<void>((resolve) => { releaseAction = resolve; });
      return new Response(JSON.stringify({ ...activeManager, isActive: false, version: 2 }), {
        status: 200, headers: { 'content-type': 'application/json' },
      });
    }
    if (url.pathname === '/api/users/' + inactiveManager.id + '/activate') {
      window.__peopleRequests.push(url.pathname);
      await new Promise<void>((resolve) => { releaseAction = resolve; });
      return new Response(JSON.stringify({ ...inactiveManager, isActive: true, version: 2 }), {
        status: 200, headers: { 'content-type': 'application/json' },
      });
    }
    throw new Error('Unmocked people fixture request: ' + url.pathname);
  },
});

function Fixture() {
  const [pageOffset, setPageOffset] = useState(0);
  const [staffFilter, setStaffFilter] = useState<PeopleStatusFilter>('active');
  const [isFiltering, setIsFiltering] = useState(false);
  const filteredProfiles = profiles.filter((profile) =>
    staffFilter === 'all' || profile.user.isActive === (staffFilter === 'active'));

  function switchStaffFilter(next: PeopleStatusFilter) {
    setIsFiltering(true);
    setStaffFilter(next);
    window.setTimeout(() => setIsFiltering(false), 350);
  }

  if (view === 'users' || view === 'users-empty') {
    return <UserListView users={view === 'users-empty' ? [inactiveStaff] : users}
      onCreate={() => {}} onOpen={() => {}} />;
  }
  if (view === 'staff' || view === 'staff-manager' || view === 'staff-loading') {
    return <StaffDirectoryView profiles={view === 'staff-loading' ? profiles : filteredProfiles}
      pageOffset={pageOffset} onPageChange={setPageOffset}
      statusFilter={staffFilter}
      isFiltering={isFiltering || view === 'staff-loading'}
      onStatusFilterChange={view === 'staff-manager' ? undefined : switchStaffFilter}
      onOpen={() => {}} />;
  }
  if (view === 'detail-staff') {
    return <UserDetailView user={inactiveStaff} viewer={admin} onChanged={() => {}} />;
  }
  if (view === 'detail-manager') {
    return <UserDetailView user={inactiveManager} viewer={admin} onChanged={() => {}} />;
  }
  if (view === 'detail-manager-active') {
    return <UserDetailView user={activeManager} viewer={admin} onChanged={() => {}} />;
  }
  throw new Error('Unknown people fixture view: ' + view);
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ServoraAntProvider>
      <MemoryRouter><Fixture /></MemoryRouter>
    </ServoraAntProvider>
  </React.StrictMode>,
);
