-- DEMO-RETIRE slice B: retire the managed demo data schema.
--
--   DECISIONS.md "DATA-001 — Managed demo data retirement (DEMO-RETIRE)"
--   docs/backlog/2026-12-03-demo-retire/inventory.md ("DB objects", "Catalog verification")
--
-- Fail-closed: the migration first locks every affected table, then aborts
-- without any change unless there are zero DEMO-classified rows, zero rows
-- with a demo_dataset_id, zero demo_datasets rows and zero purge receipts.
-- It never deletes, updates or reclassifies a row. No DROP ... CASCADE: every
-- dependent object is named and dropped explicitly.
--
-- Historical migrations 034/035/038/040/041/057/059 are NOT edited. The audit
-- vocabulary (DEMO_DATASET, DEMO_DATASET_CREATED, DEMO_DATASET_PURGED) in the
-- audit_events checks stays: historical audit rows keep their meaning.
--
-- Forward-only: once applied, a release older than this migration cannot run
-- against the database (it reads the dropped columns).

LOCK TABLE
  users, customers, products, job_cards, conversations, calendar_events,
  demo_datasets, demo_dataset_purge_operations
  IN ACCESS EXCLUSIVE MODE;

DO $$
DECLARE
  demo_roots BIGINT;
  dataset_rows BIGINT;
  receipt_rows BIGINT;
BEGIN
  SELECT
      (SELECT count(*) FROM users WHERE data_class <> 'BUSINESS' OR demo_dataset_id IS NOT NULL)
    + (SELECT count(*) FROM customers WHERE data_class <> 'BUSINESS' OR demo_dataset_id IS NOT NULL)
    + (SELECT count(*) FROM products WHERE data_class <> 'BUSINESS' OR demo_dataset_id IS NOT NULL)
    + (SELECT count(*) FROM job_cards WHERE data_class <> 'BUSINESS' OR demo_dataset_id IS NOT NULL)
    + (SELECT count(*) FROM conversations WHERE data_class <> 'BUSINESS' OR demo_dataset_id IS NOT NULL)
    + (SELECT count(*) FROM calendar_events WHERE data_class <> 'BUSINESS' OR demo_dataset_id IS NOT NULL)
    INTO demo_roots;
  SELECT count(*) INTO dataset_rows FROM demo_datasets;
  SELECT count(*) INTO receipt_rows FROM demo_dataset_purge_operations;

  IF demo_roots <> 0 OR dataset_rows <> 0 OR receipt_rows <> 0 THEN
    RAISE EXCEPTION
      'DEMO_RETIREMENT_PRECONDITION_FAILED: demo_roots=%, demo_datasets=%, purge_receipts=%',
      demo_roots, dataset_rows, receipt_rows
      USING HINT = 'DATA-001: no demo data may exist. Nothing was changed. '
        'A local development database is recreated with db:seed:dev; any other '
        'environment needs a separate owner decision.';
  END IF;
END
$$;

-- SALE check (057): same predicates without the classification one.
ALTER TABLE job_cards DROP CONSTRAINT job_cards_sale_fields_check;
ALTER TABLE job_cards ADD CONSTRAINT job_cards_sale_fields_check CHECK (type <> 'SALE' OR (
  customer_id IS NOT NULL
  AND contact_id IS NULL
  AND engagement_kind IS NULL
  AND scheduled_at IS NULL
  AND scheduled_ends_at IS NULL
  AND due_date IS NULL
  AND source_job_card_id IS NULL
  AND follow_up_instructions IS NULL
  AND follow_up_proposed_at IS NULL
  AND follow_up_proposed_type IS NULL
  AND follow_up_proposed_assignee IS NULL
  AND follow_up_proposal_instructions IS NULL
  AND follow_up_proposal_origin IS NULL
  AND follow_up_proposed_by IS NULL
));

-- CRM duplicate source index (059): without its predicate it would equal the
-- existing unique customers_organization_id_id_key, so it is dropped.
DROP INDEX customers_duplicate_source_idx;

-- Per classified root: partial index, FK to demo_datasets, class check, columns.
DROP INDEX users_demo_dataset_idx;
ALTER TABLE users DROP CONSTRAINT users_demo_dataset_fk;
ALTER TABLE users DROP CONSTRAINT users_data_class_check;
ALTER TABLE users DROP COLUMN demo_dataset_id, DROP COLUMN data_class;

DROP INDEX customers_demo_dataset_idx;
ALTER TABLE customers DROP CONSTRAINT customers_demo_dataset_fk;
ALTER TABLE customers DROP CONSTRAINT customers_data_class_check;
ALTER TABLE customers DROP COLUMN demo_dataset_id, DROP COLUMN data_class;

DROP INDEX products_demo_dataset_idx;
ALTER TABLE products DROP CONSTRAINT products_demo_dataset_fk;
ALTER TABLE products DROP CONSTRAINT products_data_class_check;
ALTER TABLE products DROP COLUMN demo_dataset_id, DROP COLUMN data_class;

DROP INDEX job_cards_demo_dataset_idx;
ALTER TABLE job_cards DROP CONSTRAINT job_cards_demo_dataset_fk;
ALTER TABLE job_cards DROP CONSTRAINT job_cards_data_class_check;
ALTER TABLE job_cards DROP COLUMN demo_dataset_id, DROP COLUMN data_class;

DROP INDEX conversations_demo_dataset_idx;
ALTER TABLE conversations DROP CONSTRAINT conversations_demo_dataset_fk;
ALTER TABLE conversations DROP CONSTRAINT conversations_data_class_check;
ALTER TABLE conversations DROP COLUMN demo_dataset_id, DROP COLUMN data_class;

DROP INDEX calendar_events_demo_dataset_idx;
ALTER TABLE calendar_events DROP CONSTRAINT calendar_events_demo_dataset_fk;
ALTER TABLE calendar_events DROP CONSTRAINT calendar_events_data_class_check;
ALTER TABLE calendar_events DROP COLUMN demo_dataset_id, DROP COLUMN data_class;

-- Registry and receipt tables (no incoming FK remains).
DROP TABLE demo_dataset_purge_operations;
DROP TABLE demo_datasets;
