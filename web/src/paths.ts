const encoded = (value: string) => encodeURIComponent(value);

export const paths = {
  overview: '/overview',
  calendar: '/calendar',
  messages: '/messages',
  jobs: '/jobs',
  interventions: '/jobs/interventions',
  docs: '/docs',
  help: '/help',
  settings: '/settings',
  settingsProfile: '/settings/profile',
  settingsSecurity: '/settings/security',
  settingsNotifications: '/settings/notifications',
  settingsApplication: '/settings/application',
  settingsDataManagement: '/settings/data-management',
  settingsDemoData: '/settings/data-management/demo-data',
  settingsBackupRecovery: '/settings/data-management/backup-recovery',
  newSale: (visitId: string) => `/jobs/${encoded(visitId)}/new-sale`,
  /** SALE-002 standalone create: no source visit. */
  newStandaloneSale: '/jobs/new-sale',
  newDelivery: '/jobs/new-delivery',
  newTask: '/jobs/new-task',
  newMeeting: '/jobs/new-meeting',
  newWeeklyReport: '/jobs/new-weekly-report',
  followUpCreate: (sourceJobCardId: string) =>
    `/jobs/new-follow-up?source=${encoded(sourceJobCardId)}`,
  users: '/users',
  newUser: '/users/new',
  user: (id: string) => `/users/${encoded(id)}`,
  staff: '/staff',
  reports: '/reports',
  staffPerformanceReports: '/reports/staff',
  customerReports: '/reports/customers',
  deliveryReports: '/reports/deliveries',
  approvalReports: '/reports/approvals',
  interventionReports: '/reports/interventions',
  salesFollowUpReports: '/reports/sales-follow-up',
  customers: '/customers',
  duplicateCustomers: '/customers/duplicate-candidates',
  duplicateReviewRegister: '/customers/duplicate-reviews',
  duplicateComparison: (a: string, b: string) => `/customers/duplicate-review-pairs/${encoded(a)}/${encoded(b)}`,
  newCustomer: '/customers/new',
  products: '/products',
  newProduct: '/products/new',
  job: (id: string) => `/jobs/${encoded(id)}`,
  staffProfile: (id: string) => `/staff/${encoded(id)}`,
  staffReport: (id: string, range?: { from: string; to: string } | null) => {
    const base = `/staff/${encoded(id)}/reports`;
    if (!range) return base;
    const search = new URLSearchParams({ from: range.from, to: range.to });
    return `${base}?${search.toString()}`;
  },
  customer: (id: string) => `/customers/${encoded(id)}`,
  product: (id: string) => `/products/${encoded(id)}`,
  contact: (customerId: string, contactId: string) =>
    `/customers/${encoded(customerId)}/contacts/${encoded(contactId)}`,
} as const;
