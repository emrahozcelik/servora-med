-- SALE-003.1C (M2): the delivery-attempt writer's slot index.
--
-- Replaces 071's `job_cards_one_delivery_per_sale_idx` (at most one linked
-- delivery, ever) with the attempt rule of the accepted SALE-003 decision:
-- at most one live attempt and no new attempt after a completed one.
--
--   docs/backlog/2026-12-02-flow-c-sale-003/SALE-003.1-uygulama-mimarisi.md §2.2
--   DECISIONS.md "SALE-003 — Late delivery and delivery attempts for an
--   approved sale" (amends SALE-002 §6/Q4 on "at most one delivery per sale")
--
-- 071 and 078 are NOT edited. This migration is data-neutral except for the
-- index swap: no DML, no backfill, no snapshot fabrication, no triggers.
--
-- M2 is deliberately separate from M1 (078) so slices A and B stayed
-- independently revertible while 071's index was still in place. From here a
-- second attempt cannot be undone by restoring an older release.
--
-- `DROP INDEX` and `CREATE UNIQUE INDEX` run in the migration runner's single
-- transaction and NOT `CONCURRENTLY`: the linked-delivery row count is small
-- (one per approved sale) and the runner owns the transaction.

-- Preflight: the new index would fail on any sale that already carries more
-- than one non-terminal linked delivery. Fail with an explicit, readable error
-- instead of a bare unique-violation during index creation, and write nothing.
DO $$
DECLARE
  conflicting_sales INTEGER;
BEGIN
  SELECT count(*) INTO conflicting_sales
    FROM (
      SELECT organization_id, delivery_source_sale_id
        FROM job_cards
       WHERE delivery_source_sale_id IS NOT NULL
         AND status NOT IN ('CANCELLED', 'INVALIDATED')
       GROUP BY organization_id, delivery_source_sale_id
      HAVING count(*) > 1
    ) AS conflicting;

  IF conflicting_sales > 0 THEN
    RAISE EXCEPTION
      'SALE-003.1C preflight failed: % sale(s) have more than one open or completed linked delivery; reconcile them before applying 079',
      conflicting_sales;
  END IF;
END $$;

DROP INDEX job_cards_one_delivery_per_sale_idx;

-- One partial index protects both rules at once: a sale has at most one live
-- attempt, and a completed attempt closes the sale to new attempts. Cancelled
-- and invalidated attempts keep their history and free the slot.
CREATE UNIQUE INDEX job_cards_one_open_or_completed_delivery_per_sale_idx
  ON job_cards (organization_id, delivery_source_sale_id)
  WHERE delivery_source_sale_id IS NOT NULL
    AND status NOT IN ('CANCELLED', 'INVALIDATED');
