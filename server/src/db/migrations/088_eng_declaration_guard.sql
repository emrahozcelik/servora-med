-- V11: v2 can update typed fields, never erase or reattribute a declaration.
-- Invoker only. The two history definers retain their separate slot authority.
DO $install$
DECLARE
  ns text := current_schema();
  guard_ns text := CASE WHEN ns='public' THEN 'servora_guard' ELSE ns END;
BEGIN
  IF EXISTS (
    SELECT FROM job_card_meeting_details d JOIN job_cards j ON j.id=d.job_card_id
    WHERE d.detail_format=1 AND (j.type<>'SALES_MEETING' OR d.declaration_customer_id IS DISTINCT FROM j.customer_id)
  ) THEN
    RAISE EXCEPTION 'ENG_DECLARATION_CONTEXT' USING ERRCODE='23514';
  END IF;
  -- A snapshot predating the first detail has no child row to lock. Let
  -- PostgreSQL enforce the full card identity across concurrent transactions.
  -- MATCH SIMPLE leaves pre-declaration rows with a NULL customer untouched.
  ALTER TABLE job_cards ADD CONSTRAINT job_cards_meeting_identity_key
    UNIQUE (organization_id, id, customer_id, type);
  -- The discriminator is fixed by the database, never supplied by runtime.
  ALTER TABLE job_card_meeting_details
    ADD COLUMN required_card_type varchar(40) NOT NULL DEFAULT 'SALES_MEETING',
    ADD CONSTRAINT meeting_details_required_type_check
      CHECK (required_card_type::text='SALES_MEETING'::text);
  ALTER TABLE job_card_meeting_details ADD CONSTRAINT meeting_details_card_identity_fk
    FOREIGN KEY (organization_id, job_card_id, declaration_customer_id, required_card_type)
    REFERENCES job_cards (organization_id, id, customer_id, type)
    MATCH SIMPLE ON UPDATE RESTRICT ON DELETE RESTRICT;

  EXECUTE format($ddl$
CREATE FUNCTION %1$I.eng_declaration_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $guard$
BEGIN
  IF TG_TABLE_NAME='job_cards' THEN
    IF (NEW.organization_id, NEW.id, NEW.customer_id, NEW.type)
        IS DISTINCT FROM (OLD.organization_id, OLD.id, OLD.customer_id, OLD.type) THEN
      -- Serialize edits of an existing detail. The FK also covers a first
      -- insert that is invisible to the editor's snapshot.
      PERFORM 1 FROM %2$I.job_card_meeting_details
        WHERE job_card_id=OLD.id AND organization_id=OLD.organization_id FOR SHARE;
      IF EXISTS (SELECT FROM %2$I.job_card_meeting_details
        WHERE job_card_id=OLD.id AND organization_id=OLD.organization_id AND detail_format=1) THEN
        RAISE EXCEPTION 'ENG_DECLARATION_PARENT' USING ERRCODE='23514';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP='UPDATE' THEN
    IF OLD.detail_format=1 AND
      (NEW.detail_format, NEW.organization_id, NEW.job_card_id, NEW.declaration_actor_id,
       NEW.declaration_customer_id, NEW.declaration_contact_id, NEW.declaration_engagement_kind, NEW.declaration_at)
      IS DISTINCT FROM
      (OLD.detail_format, OLD.organization_id, OLD.job_card_id, OLD.declaration_actor_id,
       OLD.declaration_customer_id, OLD.declaration_contact_id, OLD.declaration_engagement_kind, OLD.declaration_at) THEN
      RAISE EXCEPTION 'ENG_DECLARATION_IMMUTABLE' USING ERRCODE='23514';
    END IF;
    IF OLD.detail_format=1 THEN RETURN NEW; END IF;
  END IF;
  IF NEW.detail_format=1 THEN
    PERFORM 1 FROM %2$I.job_cards j
      WHERE j.organization_id=NEW.organization_id AND j.id=NEW.job_card_id
        AND j.type='SALES_MEETING' AND j.customer_id=NEW.declaration_customer_id
        AND j.engagement_kind=NEW.declaration_engagement_kind
        AND (NEW.declaration_contact_id IS NULL OR EXISTS (
          SELECT FROM %2$I.contacts c WHERE c.organization_id=j.organization_id
            AND c.id=NEW.declaration_contact_id AND c.customer_id=j.customer_id))
      FOR SHARE OF j;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'ENG_DECLARATION_CONTEXT' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END
$guard$;
$ddl$, guard_ns, ns);
  EXECUTE format('REVOKE ALL ON FUNCTION %I.eng_declaration_guard() FROM PUBLIC',guard_ns);
  EXECUTE format('CREATE TRIGGER eng_declaration BEFORE INSERT OR UPDATE ON %I.job_card_meeting_details FOR EACH ROW EXECUTE FUNCTION %I.eng_declaration_guard()',ns,guard_ns);
  EXECUTE format('CREATE TRIGGER eng_parent BEFORE UPDATE ON %I.job_cards FOR EACH ROW EXECUTE FUNCTION %I.eng_declaration_guard()',ns,guard_ns);
END
$install$;
