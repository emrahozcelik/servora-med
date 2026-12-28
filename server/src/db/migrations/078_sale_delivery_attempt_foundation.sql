-- SALE-003.1A (M1): sale delivery attempt foundation.
--
-- Additive only: no DML, no backfill, no snapshot fabrication, no triggers.
-- The predecessor link and the write-once delivery evidence marker are the
-- storage half of the accepted SALE-003.1 slice A
-- (docs/backlog/2026-12-02-flow-c-sale-003/SALE-003.1-uygulama-mimarisi.md §2.1).
--
-- 071 and `job_cards_one_delivery_per_sale_idx` are NOT touched here. M2
-- replaces that index and belongs to slice C.
--
-- Legacy data is NOT filled by this migration. The re-runnable verification
-- job (`npm run sale-delivery-evidence:verify`) derives the marker from the
-- card's own history and fills only NULL markers, so a migration timestamp can
-- never become a physical delivery time.
--
-- The marker is a one-way fact: it is written only by the repository's single
-- `markDeliveryEvidence` statement, guarded by `WHERE delivery_evidence IS
-- NULL`; no other query writes these four columns.

ALTER TABLE job_cards
  ADD COLUMN delivery_predecessor_id UUID,
  ADD CONSTRAINT job_cards_delivery_predecessor_fk
    FOREIGN KEY (organization_id, delivery_predecessor_id)
    REFERENCES job_cards (organization_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT job_cards_delivery_predecessor_shape_check
    CHECK (delivery_predecessor_id IS NULL
      OR (type = 'PRODUCT_DELIVERY' AND delivery_source_sale_id IS NOT NULL)),
  ADD CONSTRAINT job_cards_delivery_predecessor_self_check
    CHECK (delivery_predecessor_id IS DISTINCT FROM id),
  ADD COLUMN delivery_evidence VARCHAR(20),
  ADD COLUMN delivery_evidence_source VARCHAR(30),
  ADD COLUMN delivery_evidence_occurred_at TIMESTAMPTZ,
  ADD COLUMN delivery_evidence_recorded_at TIMESTAMPTZ,
  ADD CONSTRAINT job_cards_delivery_evidence_shape_check CHECK (
    (delivery_evidence IS NULL
      AND delivery_evidence_source IS NULL
      AND delivery_evidence_occurred_at IS NULL
      AND delivery_evidence_recorded_at IS NULL)
    OR (delivery_evidence IS NOT NULL
      AND delivery_evidence_source IS NOT NULL
      AND delivery_evidence_recorded_at IS NOT NULL
      AND type = 'PRODUCT_DELIVERY'
      AND (
        (delivery_evidence = 'DECLARED'
          AND delivery_evidence_source IN ('ITEM_DELIVERED', 'SUBMITTED')
          AND delivery_evidence_occurred_at IS NOT NULL)
        OR (delivery_evidence = 'DECLARED'
          AND delivery_evidence_source = 'LEGACY_DERIVED')
        OR (delivery_evidence = 'UNVERIFIABLE'
          AND delivery_evidence_source = 'LEGACY_UNVERIFIABLE'
          AND delivery_evidence_occurred_at IS NULL))));

-- No fork: a delivery can be the predecessor of at most one successor.
CREATE UNIQUE INDEX job_cards_one_successor_per_delivery_idx
  ON job_cards (organization_id, delivery_predecessor_id)
  WHERE delivery_predecessor_id IS NOT NULL;

-- One root: at most one attempt per sale has no predecessor link.
CREATE UNIQUE INDEX job_cards_one_root_delivery_per_sale_idx
  ON job_cards (organization_id, delivery_source_sale_id)
  WHERE delivery_source_sale_id IS NOT NULL AND delivery_predecessor_id IS NULL;

-- Dictionary widening: the complete 073 vocabulary plus the new reason. No
-- existing value is dropped or renamed; no producer writes it in slice A.
ALTER TABLE job_card_assignment_offers
  DROP CONSTRAINT job_card_assignment_offers_opened_reason_check,
  ADD CONSTRAINT job_card_assignment_offers_opened_reason_check CHECK (opened_reason IN (
    'CREATE',
    'REASSIGN',
    'RESCHEDULE',
    'FOLLOW_UP_CREATE',
    'APPROVE_FOLLOW_UP',
    'CANCEL_REPLACEMENT',
    'OFFBOARDING_TRANSFER',
    'REOFFER',
    'SALE_APPROVAL',
    'PROPOSAL_ACCEPTED',
    'SALE_DELIVERY_ATTEMPT'
  ));
