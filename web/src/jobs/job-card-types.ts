/**
 * Productive work types only. Server completion/performance/type-bucket
 * aggregates never contain weekly reports, so bucket parsers and bucket
 * displays must use this list (server parity) — never the full union below.
 */
export const PRODUCTIVE_JOB_CARD_TYPES = [
  'PRODUCT_DELIVERY', 'GENERAL_TASK', 'SALES_MEETING', 'SALE',
] as const;
/**
 * Every JobCard type the API can return, including administrative weekly
 * reports. Job-row parsers, filters and labels use this list so a
 * WEEKLY_REPORT row can never crash exact parsing.
 */
export const JOB_CARD_TYPES = [...PRODUCTIVE_JOB_CARD_TYPES, 'WEEKLY_REPORT'] as const;
