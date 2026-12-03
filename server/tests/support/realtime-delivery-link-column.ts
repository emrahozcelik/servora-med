import type { Pool } from 'pg';

/**
 * SALE-003.1B P2-01b: the shared realtime insert reads
 * `job_cards.delivery_source_sale_id` to decide whether a job-card event needs
 * the hidden 'sale-delivery-context' hint. Migration 071 owns that column, but
 * several suites build a hand-picked partial schema. Those fixtures must carry
 * the column so the insert can parse; no row links a sale there, so the hint is
 * never added. This is fixture schema completion, not a migration substitute.
 */
export async function addRealtimeDeliveryLinkColumn(pool: Pick<Pool, 'query'>): Promise<void> {
  await pool.query(
    'ALTER TABLE job_cards ADD COLUMN IF NOT EXISTS delivery_source_sale_id UUID',
  );
}
