import { describe, expect, it } from 'vitest';

import {
  authenticatedUser,
  withModuleCapabilities,
} from '../src/modules/capabilities/service.js';

const staff = {
  id: 'staff-1', organizationId: 'org-1', name: 'Ayşe',
  email: 'ayse@example.test', role: 'STAFF' as const,
  mustChangePassword: false, isActive: true, version: 1,
};

const manager = {
  id: 'manager-1', organizationId: 'org-1', name: 'Mehmet',
  email: 'mehmet@example.test', role: 'MANAGER' as const,
  mustChangePassword: false, isActive: true, version: 1,
};

const admin = {
  id: 'admin-1', organizationId: 'org-1', name: 'Admin',
  email: 'admin@example.test', role: 'ADMIN' as const,
  mustChangePassword: false, isActive: true, version: 1,
};

describe('authenticated capability contract', () => {
  it('fails every capability closed and uses neutral support when config is absent', () => {
    expect(authenticatedUser(staff, undefined, undefined)).toMatchObject({
      capabilities: {
        overviewDashboard: false,
        calendar: false,
        messaging: false,
        backup: false,
      },
      support: {
        displayLabel: 'Sistem yöneticiniz',
        email: null,
        helpUrl: null,
      },
    });
  });

  it('never exposes a demo dataset creation capability', () => {
    expect(authenticatedUser(admin, undefined, undefined).capabilities).not.toHaveProperty('demoDatasetCreation');
    expect(authenticatedUser(manager, undefined, undefined).capabilities).not.toHaveProperty('demoDatasetCreation');
    expect(authenticatedUser(staff, undefined, undefined).capabilities).not.toHaveProperty('demoDatasetCreation');
  });

  it('withModuleCapabilities spreads module values over capabilities or defaults', () => {
    expect(withModuleCapabilities(undefined, { overviewDashboard: true })).toEqual({
      overviewDashboard: true,
      calendar: false,
      messaging: false,
      backup: false,
    });

    const base = {
      duplicateCustomerComparison: true,
      overviewDashboard: true,
      calendar: false,
      messaging: true,
      backup: false,
    };
    expect(withModuleCapabilities(base, { overviewDashboard: false, calendar: true })).toEqual({
      ...base,
      overviewDashboard: false,
      calendar: true,
    });
    expect(withModuleCapabilities(base, {})).toEqual(base);
    expect(withModuleCapabilities(base, { overviewDashboard: undefined })).toEqual(base);
  });
});
