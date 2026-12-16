/**
 * Productive-work aggregate guard. Completion/execution/performance measures
 * must not count weekly reports as performed service work. Status counters
 * (open/waiting/revision) intentionally still include them: an outstanding
 * weekly report is outstanding assigned work.
 */
export const productiveWorkOnly = (alias: string) => `${alias}.type <> 'WEEKLY_REPORT'`;
