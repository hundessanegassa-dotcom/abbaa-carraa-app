-- Abbaa Carraa Ethiopia: security and reliability hardening
-- Apply this script in the Supabase SQL Editor after reviewing the preview branch.
-- This migration preserves public pool discovery and public seat availability,
-- while restricting participant, profile, payment, commission, and payout data.

BEGIN;

-- Preserve fields used by the current creator application UI. These were
-- referenced by the frontend but absent from the live pool_creators schema.
ALTER TABLE public.pool_creators
  ADD COLUMN IF NOT EXISTS full_name text,
  ADD COLUMN IF NOT EXISTS shop_banner_url text,
  ADD COLUMN IF NOT EXISTS digital_id_url text,
  ADD COLUMN IF NOT EXISTS business_license_url text,
  ADD COLUMN IF NOT EXISTS default_prize_amount numeric,
  ADD COLUMN IF NOT EXISTS default_entry_fee numeric,
  ADD COLUMN IF NOT EXISTS default_total_seats integer,
  ADD COLUMN IF NOT EXISTS fee_collection_threshold_amount numeric NOT NULL DEFAULT 100000,
  ADD COLUMN IF NOT EXISTS rejection_reason text,
  ADD COLUMN IF NOT EXISTS rejected_at timestamptz;

ALTER TABLE public.agents
  ADD COLUMN IF NOT EXISTS program_type text,
  ADD COLUMN IF NOT EXISTS city_code text,
  ADD COLUMN IF NOT EXISTS city_name text,
  ADD COLUMN IF NOT EXISTS business_address text,
  ADD COLUMN IF NOT EXISTS tin_number text,
  ADD COLUMN IF NOT EXISTS digital_id_url text,
  ADD COLUMN IF NOT EXISTS business_license_url text,
  ADD COLUMN IF NOT EXISTS referral_code text,
  ADD COLUMN IF NOT EXISTS referral_link text,
  ADD COLUMN IF NOT EXISTS description text;

ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS position text,
  ADD COLUMN IF NOT EXISTS organization_id_number text,
  ADD COLUMN IF NOT EXISTS organization_id_url text,
  ADD COLUMN IF NOT EXISTS reason text,
  ADD COLUMN IF NOT EXISTS description text;

-- Columns already used by the pool creation API and current pool cards.
ALTER TABLE public.pools
  ADD COLUMN IF NOT EXISTS title text,
  ADD COLUMN IF NOT EXISTS prize_description text,
  ADD COLUMN IF NOT EXISTS required_collection numeric,
  ADD COLUMN IF NOT EXISTS gross_commission_amount numeric,
  ADD COLUMN IF NOT EXISTS creator_commission_rate numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS charity_amount numeric,
  ADD COLUMN IF NOT EXISTS net_commission_amount numeric,
  ADD COLUMN IF NOT EXISTS cash_equivalent_value numeric,
  ADD COLUMN IF NOT EXISTS prize_fulfillment_date date,
  ADD COLUMN IF NOT EXISTS number_of_winners integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS prize_structure jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS banner_url text,
  ADD COLUMN IF NOT EXISTS city text,
  ADD COLUMN IF NOT EXISTS prize_image text;

-- ---------------------------------------------------------------------------
-- 1. Repair contribution triggers against the LIVE pools schema.
--    pools has current_amount and created_by; it does not have current_participants,
--    total_collected, creator_id, platform_fee_percentage, or updated_at.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.update_pool_progress()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $progress$
DECLARE
  v_pool_id uuid;
BEGIN
  PERFORM set_config('app.pool_aggregate_update', 'on', true);

  IF TG_OP = 'DELETE' THEN
    v_pool_id := OLD.pool_id;
  ELSE
    v_pool_id := NEW.pool_id;
  END IF;

  UPDATE public.pools p
  SET current_amount = COALESCE((
        SELECT SUM(c.amount) FROM public.contributions c
        WHERE c.pool_id = v_pool_id AND c.status = 'completed'
      ), 0),
      total_collected = COALESCE((
        SELECT SUM(c.amount) FROM public.contributions c
        WHERE c.pool_id = v_pool_id AND c.status = 'completed'
      ), 0),
      current_participants = COALESCE((
        SELECT COUNT(DISTINCT c.user_id) FROM public.contributions c
        WHERE c.pool_id = v_pool_id AND c.status = 'completed'
      ), 0)
  WHERE p.id = v_pool_id;

  IF TG_OP = 'UPDATE' AND OLD.pool_id IS DISTINCT FROM NEW.pool_id THEN
    UPDATE public.pools p
    SET current_amount = COALESCE((
          SELECT SUM(c.amount) FROM public.contributions c
          WHERE c.pool_id = OLD.pool_id AND c.status = 'completed'
        ), 0),
        total_collected = COALESCE((
          SELECT SUM(c.amount) FROM public.contributions c
          WHERE c.pool_id = OLD.pool_id AND c.status = 'completed'
        ), 0),
        current_participants = COALESCE((
          SELECT COUNT(DISTINCT c.user_id) FROM public.contributions c
          WHERE c.pool_id = OLD.pool_id AND c.status = 'completed'
        ), 0)
    WHERE p.id = OLD.pool_id;
  END IF;

  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$progress$;

-- Keep one canonical total-recalculation trigger.
DROP TRIGGER IF EXISTS update_pool_after_contribution ON public.contributions;
DROP TRIGGER IF EXISTS update_pool_stats_trigger ON public.contributions;
CREATE TRIGGER update_pool_after_contribution
AFTER INSERT OR UPDATE OR DELETE ON public.contributions
FOR EACH ROW EXECUTE FUNCTION public.update_pool_progress();

-- Creator-created pools use the configured threshold percentage (10% default).
-- Once reached, record a 2% platform fee as PENDING for manual collection.
-- It is deliberately not marked paid/collected by a database trigger.
CREATE OR REPLACE FUNCTION public.check_fee_collection_threshold()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fee$
DECLARE
  v_pool public.pools%ROWTYPE;
  v_creator public.pool_creators%ROWTYPE;
  v_total numeric;
  v_threshold_amount numeric;
  v_paid numeric;
  v_fee numeric;
BEGIN
  SELECT p.* INTO v_pool
  FROM public.pools p
  WHERE p.id = NEW.pool_id;
  IF NOT FOUND THEN RETURN NEW; END IF;

  SELECT pc.* INTO v_creator
  FROM public.pool_creators pc
  WHERE pc.user_id = v_pool.created_by
  LIMIT 1;
  -- Admin-owned pools retain their separate 20% commission rules.
  IF NOT FOUND OR EXISTS (
    SELECT 1 FROM public.admins a
    WHERE a.user_id = v_pool.created_by AND a.is_active = true
  ) OR EXISTS (
    SELECT 1 FROM public.profiles pr
    WHERE pr.id = v_pool.created_by AND pr.role = 'admin'
  ) THEN
    RETURN NEW;
  END IF;

  v_threshold_amount := COALESCE(NULLIF(v_creator.fee_collection_threshold_amount, 0), 100000);

  SELECT COALESCE(SUM(c.amount), 0) INTO v_total
  FROM public.contributions c
  WHERE c.pool_id = NEW.pool_id AND c.status = 'completed';

  IF v_total < v_threshold_amount THEN RETURN NEW; END IF;

  SELECT COALESCE(SUM(pf.fee_amount), 0) INTO v_paid
  FROM public.platform_fees pf
  WHERE pf.pool_id = NEW.pool_id
    AND pf.collection_status IN ('collected','paid');

  -- The independent-shop platform fee is 2% of cumulative collection.
  -- Any amount already collected is subtracted; later collection growth
  -- creates only the additional outstanding balance.
  v_fee := GREATEST(ROUND(v_total * 0.02, 2) - v_paid, 0);

  UPDATE public.platform_fees pf
  SET total_collected = v_total,
      fee_amount = v_fee,
      fee_percentage = 2.00,
      collection_method = 'manual',
      collection_trigger = 'threshold',
      updated_at = NOW()
  WHERE pf.id = (
    SELECT pending.id FROM public.platform_fees pending
    WHERE pending.pool_id = NEW.pool_id
      AND pending.collection_status = 'pending'
    ORDER BY pending.created_at DESC
    LIMIT 1
  );

  IF NOT FOUND AND v_fee > 0 THEN
    INSERT INTO public.platform_fees (
      pool_id, creator_id, total_collected, fee_amount,
      fee_percentage, collection_method, collection_status, collection_trigger
    ) VALUES (
      NEW.pool_id, v_creator.id, v_total, v_fee,
      2.00, 'manual', 'pending', 'threshold'
    );
  END IF;

  RETURN NEW;
END;
$fee$;

-- The existing trigger is retained but now calls the schema-compatible function.
DROP TRIGGER IF EXISTS check_fee_collection_trigger ON public.contributions;
CREATE TRIGGER check_fee_collection_trigger
AFTER INSERT OR UPDATE ON public.contributions
FOR EACH ROW EXECUTE FUNCTION public.check_fee_collection_threshold();

-- Keep creator aggregate fields aligned with actual pool columns.
CREATE OR REPLACE FUNCTION public.update_creator_stats()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_creator_id uuid;
BEGIN
  SELECT pc.id INTO v_creator_id
  FROM public.pool_creators pc
  JOIN public.pools p ON p.created_by = pc.user_id
  WHERE p.id = NEW.pool_id
  LIMIT 1;

  IF v_creator_id IS NOT NULL THEN
    UPDATE public.pool_creators pc
    SET total_collected = COALESCE((
          SELECT SUM(p.current_amount)
          FROM public.pools p
          WHERE p.created_by = pc.user_id
        ), 0),
        total_pools_created = COALESCE((
          SELECT COUNT(*)::integer
          FROM public.pools p
          WHERE p.created_by = pc.user_id
        ), 0),
        updated_at = NOW()
    WHERE pc.id = v_creator_id;
  END IF;

  RETURN NEW;
END;
$$;

-- Expired Telegram one-time links/sessions only; do not touch nonexistent profile fields.
CREATE OR REPLACE FUNCTION public.cleanup_old_telegram_sessions()
RETURNS void
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  DELETE FROM public.login_tokens WHERE expires_at < NOW();
  DELETE FROM public.bot_sessions WHERE expires_at < NOW();
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. Remove permissive policies and rebuild ownership-based RLS.
-- ---------------------------------------------------------------------------

DO $$
DECLARE
  t text;
  p record;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'profiles','pools','contributions',
    'regular_pool_participants','city_vip_participants','merkato_vip_participants',
    'pool_seats','city_vip_seats','merkato_vip_seats','vip_seat_reservations',
    'agents','vendors','organizations','commissions','withdrawals',
    'pool_creators','platform_fees','platform_earnings','bank_transfers',
    'admins','admin_notifications'
  ]
  LOOP
    FOR p IN
      SELECT policyname FROM pg_policies
      WHERE schemaname = 'public' AND tablename = t
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', p.policyname, t);
    END LOOP;
  END LOOP;
END;
$$;

-- Profiles: a user can see and edit their own profile only.
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.profiles TO authenticated;
GRANT INSERT (
  id, email, full_name, role, user_type, agreement_accepted, created_at, updated_at
) ON public.profiles TO authenticated;
GRANT UPDATE (
  full_name, full_name_am, phone, location, address, address_am,
  city, city_am, profile_image, bio, bio_am, birth_date, gender,
  occupation, occupation_am, emergency_contact, emergency_phone,
  telegram, instagram, twitter, facebook, agreement_accepted, updated_at
) ON public.profiles TO authenticated;

CREATE POLICY profiles_select_own_or_admin ON public.profiles
FOR SELECT TO authenticated
USING (id = (SELECT auth.uid()) OR public.is_admin((SELECT auth.uid())));

CREATE POLICY profiles_insert_own_individual ON public.profiles
FOR INSERT TO authenticated
WITH CHECK (
  id = (SELECT auth.uid())
  AND COALESCE(role, 'individual') = 'individual'
  AND COALESCE(user_type, 'individual') = 'individual'
  AND COALESCE(agreement_accepted, false) = false
);

CREATE POLICY profiles_update_own_or_admin ON public.profiles
FOR UPDATE TO authenticated
USING (id = (SELECT auth.uid()) OR public.is_admin((SELECT auth.uid())))
WITH CHECK (id = (SELECT auth.uid()) OR public.is_admin((SELECT auth.uid())));

-- Public pool discovery remains available; only approved owners/admins can mutate.
ALTER TABLE public.pools ENABLE ROW LEVEL SECURITY;
REVOKE INSERT, UPDATE, DELETE ON TABLE public.pools FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.pools TO anon, authenticated;
GRANT UPDATE, DELETE ON TABLE public.pools TO authenticated;

CREATE POLICY pools_public_read ON public.pools
FOR SELECT TO anon, authenticated USING (true);

-- Pool creation is performed by the authenticated server API using service role.
-- Direct client INSERT is intentionally disabled.
CREATE POLICY pools_creator_or_admin_update ON public.pools
FOR UPDATE TO authenticated
USING (
  public.is_admin((SELECT auth.uid()))
  OR (
    created_by = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.pool_creators pc
      WHERE pc.user_id = (SELECT auth.uid())
        AND pc.verification_status = 'approved'
    )
  )
)
WITH CHECK (
  public.is_admin((SELECT auth.uid()))
  OR (
    created_by = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.pool_creators pc
      WHERE pc.user_id = (SELECT auth.uid())
        AND pc.verification_status = 'approved'
    )
  )
);

CREATE POLICY pools_admin_delete ON public.pools
FOR DELETE TO authenticated
USING (public.is_admin((SELECT auth.uid())));

-- Contributions: users may create pending contributions for themselves;
-- only the owner/admin may read; payment confirmation is server-side.
ALTER TABLE public.contributions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.contributions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.contributions TO authenticated;

CREATE POLICY contributions_select_own_or_admin ON public.contributions
FOR SELECT TO authenticated
USING (user_id = (SELECT auth.uid()) OR public.is_admin((SELECT auth.uid())));

DROP POLICY IF EXISTS contributions_insert_own_pending ON public.contributions;
DROP POLICY IF EXISTS contributions_admin_insert_completed ON public.contributions;
-- Only trusted server-side RPCs can create completed contribution ledger rows.

-- Participant rows contain names, email addresses, ticket data, and payment proofs.
-- Inserts are self-service; verification and payment updates are server/admin only.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'regular_pool_participants','city_vip_participants','merkato_vip_participants'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON TABLE public.%I TO authenticated', t);
    IF t = 'city_vip_participants' THEN
      GRANT INSERT (
        user_id, user_email, user_name, city, tier, pool_type, seat_numbers,
        contribution_amount, prize_amount, ticket_number, created_at
      ) ON public.city_vip_participants TO authenticated;
    ELSIF t = 'merkato_vip_participants' THEN
      GRANT INSERT (
        user_id, user_email, user_name, tier, seat_numbers,
        contribution_amount, prize_amount, ticket_number, created_at
      ) ON public.merkato_vip_participants TO authenticated;
    END IF;
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()) OR public.is_admin((SELECT auth.uid())))',
      t || '_select_own_or_admin', t
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (user_id = (SELECT auth.uid()))',
      t || '_insert_own', t
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (public.is_admin((SELECT auth.uid()))) WITH CHECK (public.is_admin((SELECT auth.uid())))',
      t || '_admin_update', t
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (public.is_admin((SELECT auth.uid())))',
      t || '_admin_delete', t
    );
    EXECUTE format('GRANT UPDATE ON TABLE public.%I TO authenticated', t);
  END LOOP;
END;
$$;

-- Seat inventory: expose only availability fields. Reservation writes are server-side.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['pool_seats','city_vip_seats','merkato_vip_seats']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format(
      'GRANT SELECT (pool_id, seat_number, status, reserved_until) ON TABLE public.%I TO anon, authenticated',
      t
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO anon, authenticated USING (true)',
      t || '_availability_read', t
    );
  END LOOP;
END;
$$;

CREATE OR REPLACE VIEW public.pool_seat_availability
WITH (security_invoker = true)
AS SELECT pool_id, seat_number, status, reserved_until FROM public.pool_seats;

CREATE OR REPLACE VIEW public.city_vip_seat_availability
WITH (security_invoker = true)
AS SELECT pool_id, seat_number, status, reserved_until FROM public.city_vip_seats;

CREATE OR REPLACE VIEW public.merkato_vip_seat_availability
WITH (security_invoker = true)
AS SELECT pool_id, seat_number, status, reserved_until FROM public.merkato_vip_seats;

GRANT SELECT ON public.pool_seat_availability,
                public.city_vip_seat_availability,
                public.merkato_vip_seat_availability
TO anon, authenticated;

-- Administrators may reconcile seat status after manual payment review.
GRANT UPDATE ON TABLE public.pool_seats, public.city_vip_seats, public.merkato_vip_seats TO authenticated;
CREATE POLICY pool_seats_admin_update ON public.pool_seats
FOR UPDATE TO authenticated
USING (public.is_admin((SELECT auth.uid())))
WITH CHECK (public.is_admin((SELECT auth.uid())));
CREATE POLICY city_vip_seats_admin_update ON public.city_vip_seats
FOR UPDATE TO authenticated
USING (public.is_admin((SELECT auth.uid())))
WITH CHECK (public.is_admin((SELECT auth.uid())));
CREATE POLICY merkato_vip_seats_admin_update ON public.merkato_vip_seats
FOR UPDATE TO authenticated
USING (public.is_admin((SELECT auth.uid())))
WITH CHECK (public.is_admin((SELECT auth.uid())));

-- VIP reservations are private to the reserving user/admin; writes are API-only.
ALTER TABLE public.vip_seat_reservations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.vip_seat_reservations FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.vip_seat_reservations TO authenticated;
CREATE POLICY vip_reservations_select_own_or_admin ON public.vip_seat_reservations
FOR SELECT TO authenticated
USING (user_id = (SELECT auth.uid()) OR public.is_admin((SELECT auth.uid())));

-- Only admins may change pool publication/settlement controls. The trusted
-- contribution trigger uses a transaction-local flag solely for current_amount.
CREATE OR REPLACE FUNCTION public.prevent_pool_control_tampering()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $func$
BEGIN
  IF NOT public.is_admin((SELECT auth.uid())) AND
     current_setting('app.pool_aggregate_update', true) IS DISTINCT FROM 'on' AND (
       NEW.status IS DISTINCT FROM OLD.status OR
       NEW.lifecycle_status IS DISTINCT FROM OLD.lifecycle_status OR
       NEW.is_featured IS DISTINCT FROM OLD.is_featured OR
       NEW.winner_id IS DISTINCT FROM OLD.winner_id OR
       NEW.admin_commission_rate IS DISTINCT FROM OLD.admin_commission_rate OR
       NEW.current_amount IS DISTINCT FROM OLD.current_amount OR
       NEW.total_collected IS DISTINCT FROM OLD.total_collected OR
       NEW.current_participants IS DISTINCT FROM OLD.current_participants OR
       NEW.created_by IS DISTINCT FROM OLD.created_by
     ) THEN
    RAISE EXCEPTION 'Only an administrator can change pool status, winner, featured, or accounting controls';
  END IF;
  RETURN NEW;
END;
$func$;

CREATE TRIGGER protect_pool_control_fields
BEFORE UPDATE ON public.pools
FOR EACH ROW EXECUTE FUNCTION public.prevent_pool_control_tampering();

-- Partner records: owner/admin access only; no public exposure of identity documents.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['agents','vendors','organizations']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON TABLE public.%I TO authenticated', t);
    -- Grant INSERT only on non-privileged owner-submitted columns. Approval,
    -- verification, status, and accounting fields retain their safe defaults.
    IF t = 'agents' THEN
      GRANT INSERT (user_id, full_name, email, phone, experience, motivation,
        digital_id_front_url, digital_id_back_url, digital_id_url, business_license_url,
        program_type, city_code, city_name, business_address, tin_number, referral_code,
        referral_link, description, city, region, business_name, business_type, created_at)
      ON public.agents TO authenticated;
    ELSIF t = 'vendors' THEN
      GRANT INSERT (user_id, full_name, email, phone, business_name, business_type,
        business_address, address, tin_number, tin, description, id_url,
        business_license_url, city, region, created_at)
      ON public.vendors TO authenticated;
    ELSE
      GRANT INSERT (user_id, full_name, email, phone, business_name, organization_name,
        organization_type, registration_number, registration_document_url, position, organization_id_number, organization_id_url, reason, city, region, created_at)
      ON public.organizations TO authenticated;
    END IF;
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()) OR public.is_admin((SELECT auth.uid())))', t || '_select_owner_admin', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (user_id = (SELECT auth.uid()))', t || '_insert_owner', t);
    EXECUTE format('GRANT UPDATE ON TABLE public.%I TO authenticated', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (user_id = (SELECT auth.uid()) OR public.is_admin((SELECT auth.uid()))) WITH CHECK (user_id = (SELECT auth.uid()) OR public.is_admin((SELECT auth.uid())))', t || '_update_owner_admin', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (public.is_admin((SELECT auth.uid())))', t || '_admin_delete', t);
  END LOOP;
END;
$$;

-- Creator profiles: owners can manage their business/contact/payment details;
-- verification flags and financial totals are not client-editable.
ALTER TABLE public.pool_creators ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.pool_creators FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.pool_creators TO authenticated;
GRANT INSERT (
  user_id, full_name, business_name, business_type, phone, email, location, city, bio,
  profile_image, shop_banner_url, digital_id_url, business_license_url,
  default_prize_amount, default_entry_fee, default_total_seats,
  bank_name, bank_account_number, bank_account_name,
  telebirr_number, auto_fee_deduction, fee_collection_threshold,
  fee_collection_threshold_amount, created_at, updated_at
) ON public.pool_creators TO authenticated;
GRANT UPDATE ON TABLE public.pool_creators TO authenticated;

CREATE POLICY pool_creators_select_owner_admin ON public.pool_creators
FOR SELECT TO authenticated
USING (user_id = (SELECT auth.uid()) OR public.is_admin((SELECT auth.uid())));
CREATE POLICY pool_creators_insert_owner ON public.pool_creators
FOR INSERT TO authenticated
WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY pool_creators_update_owner_admin ON public.pool_creators
FOR UPDATE TO authenticated
USING (user_id = (SELECT auth.uid()) OR public.is_admin((SELECT auth.uid())))
WITH CHECK (user_id = (SELECT auth.uid()) OR public.is_admin((SELECT auth.uid())));

-- Permit owner edits and admin review while blocking self-approval and ledger tampering.
CREATE OR REPLACE FUNCTION public.prevent_partner_privilege_escalation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $func$
BEGIN
  IF NOT public.is_admin((SELECT auth.uid())) THEN
    IF TG_TABLE_NAME = 'pool_creators' AND (
      to_jsonb(NEW)->'verification_status' IS DISTINCT FROM to_jsonb(OLD)->'verification_status' OR
      to_jsonb(NEW)->'verified_at' IS DISTINCT FROM to_jsonb(OLD)->'verified_at' OR
      to_jsonb(NEW)->'payment_details_verified' IS DISTINCT FROM to_jsonb(OLD)->'payment_details_verified' OR
      to_jsonb(NEW)->'rating' IS DISTINCT FROM to_jsonb(OLD)->'rating' OR
      to_jsonb(NEW)->'total_pools_created' IS DISTINCT FROM to_jsonb(OLD)->'total_pools_created' OR
      to_jsonb(NEW)->'total_collected' IS DISTINCT FROM to_jsonb(OLD)->'total_collected' OR
      to_jsonb(NEW)->'total_earnings' IS DISTINCT FROM to_jsonb(OLD)->'total_earnings' OR
      to_jsonb(NEW)->'total_platform_fee_paid' IS DISTINCT FROM to_jsonb(OLD)->'total_platform_fee_paid' OR
      to_jsonb(NEW)->'rejection_reason' IS DISTINCT FROM to_jsonb(OLD)->'rejection_reason' OR
      to_jsonb(NEW)->'rejected_at' IS DISTINCT FROM to_jsonb(OLD)->'rejected_at'
    ) THEN
      RAISE EXCEPTION 'Only an administrator can change creator approval or accounting fields';
    ELSIF TG_TABLE_NAME IN ('agents','vendors','organizations') AND (
      to_jsonb(NEW)->'is_approved' IS DISTINCT FROM to_jsonb(OLD)->'is_approved' OR
      to_jsonb(NEW)->'verified' IS DISTINCT FROM to_jsonb(OLD)->'verified' OR
      to_jsonb(NEW)->'status' IS DISTINCT FROM to_jsonb(OLD)->'status'
    ) THEN
      RAISE EXCEPTION 'Only an administrator can change partner approval fields';
    END IF;
  END IF;
  RETURN NEW;
END;
$func$;

CREATE TRIGGER protect_pool_creator_privileges
BEFORE UPDATE ON public.pool_creators
FOR EACH ROW EXECUTE FUNCTION public.prevent_partner_privilege_escalation();
CREATE TRIGGER protect_agent_privileges
BEFORE UPDATE ON public.agents
FOR EACH ROW EXECUTE FUNCTION public.prevent_partner_privilege_escalation();
CREATE TRIGGER protect_vendor_privileges
BEFORE UPDATE ON public.vendors
FOR EACH ROW EXECUTE FUNCTION public.prevent_partner_privilege_escalation();
CREATE TRIGGER protect_organization_privileges
BEFORE UPDATE ON public.organizations
FOR EACH ROW EXECUTE FUNCTION public.prevent_partner_privilege_escalation();

GRANT UPDATE ON TABLE public.pool_creators, public.agents, public.vendors, public.organizations TO authenticated;

-- Financial ledgers: private to the owner/admin; no direct client-side mutation.
ALTER TABLE public.commissions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.commissions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.commissions TO authenticated;
-- Referral attribution and agent commission fields used by the agent dashboard.
ALTER TABLE public.agent_referrals
  ADD COLUMN IF NOT EXISTS referral_record_id uuid REFERENCES public.referrals(id) ON DELETE SET NULL;

ALTER TABLE public.commissions
  ADD COLUMN IF NOT EXISTS agent_id uuid REFERENCES public.agents(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS participant_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS program_type text,
  ADD COLUMN IF NOT EXISTS city_code text,
  ADD COLUMN IF NOT EXISTS contribution_amount numeric,
  ADD COLUMN IF NOT EXISTS referral_id uuid REFERENCES public.referrals(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS source_participant_id uuid,
  ADD COLUMN IF NOT EXISTS amount numeric,
  ADD COLUMN IF NOT EXISTS net_amount numeric,
  ADD COLUMN IF NOT EXISTS commission_type text,
  ADD COLUMN IF NOT EXISTS vendor_id uuid REFERENCES public.vendors(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES public.organizations(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.sync_commission_amount_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $commissionfields$
BEGIN
  NEW.commission_amount := COALESCE(NEW.commission_amount,NEW.amount,0);
  NEW.amount := COALESCE(NEW.amount,NEW.commission_amount,0);
  NEW.net_amount := COALESCE(NEW.net_amount,NEW.commission_amount,NEW.amount,0);
  NEW.commission_type := COALESCE(NEW.commission_type,NEW.role,'agent');
  RETURN NEW;
END;
$commissionfields$;

DROP TRIGGER IF EXISTS sync_commission_amount_fields_before_write ON public.commissions;
CREATE TRIGGER sync_commission_amount_fields_before_write
BEFORE INSERT OR UPDATE ON public.commissions
FOR EACH ROW EXECUTE FUNCTION public.sync_commission_amount_fields();
REVOKE ALL ON FUNCTION public.sync_commission_amount_fields() FROM PUBLIC, anon, authenticated;

UPDATE public.commissions c
SET commission_amount=COALESCE(c.commission_amount,c.amount,c.net_amount,0),
    amount=COALESCE(c.amount,c.commission_amount,c.net_amount,0),
    net_amount=COALESCE(c.net_amount,c.commission_amount,c.amount,0),
    commission_type=COALESCE(c.commission_type,c.role,'agent');

UPDATE public.commissions c
SET agent_id=a.id
FROM public.agents a
WHERE c.user_id=a.user_id AND c.agent_id IS NULL
  AND COALESCE(c.role,c.commission_type)='agent';
UPDATE public.commissions c
SET vendor_id=v.id
FROM public.vendors v
WHERE c.user_id=v.user_id AND c.vendor_id IS NULL
  AND COALESCE(c.role,c.commission_type)='vendor';
UPDATE public.commissions c
SET organization_id=o.id
FROM public.organizations o
WHERE c.user_id=o.user_id AND c.organization_id IS NULL
  AND COALESCE(c.role,c.commission_type)='organization';

CREATE OR REPLACE FUNCTION public.ensure_agent_referral_code()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $agentcode$
BEGIN
  IF NEW.referral_code IS NULL OR btrim(NEW.referral_code) = '' THEN
    LOOP
      NEW.referral_code := substr(upper(replace(gen_random_uuid()::text,'-','')),1,8);
      EXIT WHEN NOT EXISTS (
        SELECT 1 FROM public.agents a WHERE a.referral_code=NEW.referral_code
      );
    END LOOP;
  END IF;
  RETURN NEW;
END;
$agentcode$;

DROP TRIGGER IF EXISTS ensure_agent_referral_code_before_write ON public.agents;
CREATE TRIGGER ensure_agent_referral_code_before_write
BEFORE INSERT OR UPDATE OF referral_code ON public.agents
FOR EACH ROW EXECUTE FUNCTION public.ensure_agent_referral_code();

UPDATE public.agents
SET referral_code=substr(upper(replace(gen_random_uuid()::text,'-','')),1,8)
WHERE referral_code IS NULL OR btrim(referral_code)='';

REVOKE ALL ON FUNCTION public.ensure_agent_referral_code() FROM PUBLIC, anon, authenticated;

CREATE UNIQUE INDEX IF NOT EXISTS agents_referral_code_unique
  ON public.agents(referral_code)
  WHERE referral_code IS NOT NULL AND referral_code <> '';

CREATE UNIQUE INDEX IF NOT EXISTS commissions_agent_source_unique
  ON public.commissions(agent_id,program_type,source_participant_id)
  WHERE agent_id IS NOT NULL AND source_participant_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS agent_referrals_customer_program_idx
  ON public.agent_referrals(customer_id,program_type,is_active,assigned_at DESC);
CREATE INDEX IF NOT EXISTS commissions_agent_created_idx
  ON public.commissions(agent_id,created_at DESC);

ALTER TABLE public.agent_referrals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.agent_referrals FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.agent_referrals TO authenticated;
CREATE POLICY agent_referrals_select_owner_admin ON public.agent_referrals
FOR SELECT TO authenticated
USING (
  public.is_admin((SELECT auth.uid()))
  OR EXISTS (
    SELECT 1 FROM public.agents a
    WHERE a.id=agent_referrals.agent_id AND a.user_id=(SELECT auth.uid())
  )
);

ALTER TABLE public.customer_agent_assignments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.customer_agent_assignments FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.customer_agent_assignments TO authenticated;
CREATE POLICY customer_agent_assignments_select_related ON public.customer_agent_assignments
FOR SELECT TO authenticated
USING (
  customer_id=(SELECT auth.uid())
  OR public.is_admin((SELECT auth.uid()))
  OR EXISTS (
    SELECT 1 FROM public.agents a
    WHERE a.id=customer_agent_assignments.agent_id AND a.user_id=(SELECT auth.uid())
  )
);

ALTER TABLE public.referrals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.referrals FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.referrals TO authenticated;
CREATE POLICY referrals_select_participants_admin ON public.referrals
FOR SELECT TO authenticated
USING (
  referrer_id=(SELECT auth.uid())
  OR referred_user_id=(SELECT auth.uid())
  OR public.is_admin((SELECT auth.uid()))
);

ALTER TABLE public.referral_earnings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.referral_earnings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.referral_earnings TO authenticated;
CREATE POLICY referral_earnings_select_owner_admin ON public.referral_earnings
FOR SELECT TO authenticated
USING (user_id=(SELECT auth.uid()) OR public.is_admin((SELECT auth.uid())));

CREATE POLICY commissions_select_owner_admin ON public.commissions
FOR SELECT TO authenticated
USING (user_id = (SELECT auth.uid()) OR public.is_admin((SELECT auth.uid())));
GRANT UPDATE ON TABLE public.commissions TO authenticated;
CREATE POLICY commissions_admin_update ON public.commissions
FOR UPDATE TO authenticated
USING (public.is_admin((SELECT auth.uid())))
WITH CHECK (public.is_admin((SELECT auth.uid())));

ALTER TABLE public.platform_fees ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.platform_fees FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.platform_fees TO authenticated;
CREATE POLICY platform_fees_select_creator_admin ON public.platform_fees
FOR SELECT TO authenticated
USING (
  public.is_admin((SELECT auth.uid()))
  OR EXISTS (
    SELECT 1 FROM public.pool_creators pc
    WHERE pc.id = platform_fees.creator_id
      AND pc.user_id = (SELECT auth.uid())
  )
);
GRANT UPDATE ON TABLE public.platform_fees TO authenticated;
CREATE POLICY platform_fees_admin_update ON public.platform_fees
FOR UPDATE TO authenticated
USING (public.is_admin((SELECT auth.uid())))
WITH CHECK (public.is_admin((SELECT auth.uid())));

ALTER TABLE public.platform_earnings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.platform_earnings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.platform_earnings TO authenticated;
CREATE POLICY platform_earnings_admin_read ON public.platform_earnings
FOR SELECT TO authenticated
USING (public.is_admin((SELECT auth.uid())));

ALTER TABLE public.bank_transfers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bank_transfers FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE ON TABLE public.bank_transfers TO authenticated;
CREATE POLICY bank_transfers_admin_all ON public.bank_transfers
FOR ALL TO authenticated
USING (public.is_admin((SELECT auth.uid())))
WITH CHECK (public.is_admin((SELECT auth.uid())));

ALTER TABLE public.admins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.admins FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.admins TO authenticated;
CREATE POLICY admins_admin_read ON public.admins
FOR SELECT TO authenticated
USING (public.is_admin((SELECT auth.uid())));

ALTER TABLE public.admin_notifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.admin_notifications FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.admin_notifications TO authenticated;
CREATE POLICY admin_notifications_admin_all ON public.admin_notifications
FOR ALL TO authenticated
USING (public.is_admin((SELECT auth.uid())))
WITH CHECK (public.is_admin((SELECT auth.uid())));

-- Public agent statistic exposes only one aggregate count, never agent records.
CREATE OR REPLACE VIEW public.agent_public_stats
WITH (security_invoker = false)
AS
SELECT COUNT(*)::integer AS total_agents
FROM public.agents
WHERE is_approved = true OR status IN ('approved','active');
GRANT SELECT ON public.agent_public_stats TO anon, authenticated;

-- User notifications are private to their recipient; only admins may create
-- notifications for other accounts.
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.notifications FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE ON TABLE public.notifications TO authenticated;
GRANT INSERT ON TABLE public.notifications TO authenticated;
CREATE POLICY notifications_select_own_or_admin ON public.notifications
FOR SELECT TO authenticated
USING (user_id = (SELECT auth.uid()) OR public.is_admin((SELECT auth.uid())));
CREATE POLICY notifications_update_own_or_admin ON public.notifications
FOR UPDATE TO authenticated
USING (user_id = (SELECT auth.uid()) OR public.is_admin((SELECT auth.uid())))
WITH CHECK (user_id = (SELECT auth.uid()) OR public.is_admin((SELECT auth.uid())));
CREATE POLICY notifications_insert_admin ON public.notifications
FOR INSERT TO authenticated
WITH CHECK (public.is_admin((SELECT auth.uid())));

-- Withdrawals are private to the agent who owns the agent record; admin controls payout.
ALTER TABLE public.withdrawals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.withdrawals FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.withdrawals TO authenticated;
GRANT UPDATE ON TABLE public.withdrawals TO authenticated;
CREATE POLICY withdrawals_select_owner_admin ON public.withdrawals
FOR SELECT TO authenticated
USING (
  public.is_admin((SELECT auth.uid()))
  OR EXISTS (
    SELECT 1 FROM public.agents a
    WHERE a.id = withdrawals.agent_id
      AND a.user_id = (SELECT auth.uid())
  )
);
REVOKE INSERT ON TABLE public.withdrawals FROM authenticated;
GRANT INSERT (agent_id, amount, payment_method, account_number, account_name, created_at)
ON public.withdrawals TO authenticated;
CREATE POLICY withdrawals_insert_owner ON public.withdrawals
FOR INSERT TO authenticated
WITH CHECK (
  amount > 0
  AND EXISTS (
    SELECT 1 FROM public.agents a
    WHERE a.id = withdrawals.agent_id
      AND a.user_id = (SELECT auth.uid())
      AND (a.is_approved = true OR a.status IN ('approved','active'))
  )
);
CREATE POLICY withdrawals_admin_update ON public.withdrawals
FOR UPDATE TO authenticated
USING (public.is_admin((SELECT auth.uid())))
WITH CHECK (public.is_admin((SELECT auth.uid())));

-- Regular pool inventory and reservation are service-role-only RPC workflows.
CREATE OR REPLACE FUNCTION public.ensure_regular_pool_seat_inventory(p_pool_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $inventory$
DECLARE
  v_total integer;
  v_inserted integer;
BEGIN
  SELECT total_seats INTO v_total
  FROM public.pools
  WHERE id = p_pool_id AND status = 'active';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pool is not active or does not exist';
  END IF;
  IF v_total IS NULL OR v_total < 1 OR v_total > 100000 THEN
    RAISE EXCEPTION 'Invalid seat count for this pool';
  END IF;

  INSERT INTO public.pool_seats(pool_id,seat_number,status)
  SELECT p_pool_id,n,'available'
  FROM generate_series(1,v_total) AS n
  ON CONFLICT (pool_id,seat_number) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN v_inserted;
END;
$inventory$;

CREATE OR REPLACE FUNCTION public.reserve_regular_pool_seats(
  p_pool_id uuid,
  p_user_id uuid,
  p_seat_numbers integer[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $reserve_regular$
DECLARE
  v_pool public.pools%ROWTYPE;
  v_user_email text;
  v_user_name text;
  v_participant_id uuid;
  v_amount numeric;
  v_reserved integer;
BEGIN
  IF p_pool_id IS NULL OR p_user_id IS NULL OR p_seat_numbers IS NULL
     OR cardinality(p_seat_numbers) < 1 OR cardinality(p_seat_numbers) > 50
     OR cardinality(p_seat_numbers) <> (
       SELECT count(DISTINCT n) FROM unnest(p_seat_numbers) AS n
     ) THEN
    RETURN jsonb_build_object('success',false,'error','Choose between 1 and 50 unique seats');
  END IF;

  SELECT * INTO v_pool
  FROM public.pools
  WHERE id=p_pool_id AND status='active'
    AND (end_date IS NULL OR end_date > NOW())
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success',false,'error','Pool is not open for participation');
  END IF;

  IF EXISTS (SELECT 1 FROM unnest(p_seat_numbers) n WHERE n < 1 OR n > v_pool.total_seats) THEN
    RETURN jsonb_build_object('success',false,'error','One or more selected seats are outside this pool');
  END IF;

  PERFORM public.ensure_regular_pool_seat_inventory(p_pool_id);

  PERFORM 1 FROM public.pool_seats
  WHERE pool_id=p_pool_id AND seat_number=ANY(p_seat_numbers)
  FOR UPDATE;

  UPDATE public.pool_seats
  SET status='reserved', user_id=p_user_id, reserved_by=p_user_id,
      reserved_at=NOW(), reserved_until=NOW()+INTERVAL '30 minutes',
      updated_at=NOW()
  WHERE pool_id=p_pool_id
    AND seat_number=ANY(p_seat_numbers)
    AND (status='available' OR (status='reserved' AND reserved_until < NOW()));

  GET DIAGNOSTICS v_reserved = ROW_COUNT;
  IF v_reserved <> cardinality(p_seat_numbers) THEN
    RAISE EXCEPTION 'One or more selected seats are not available';
  END IF;

  SELECT email INTO v_user_email FROM auth.users WHERE id=p_user_id;
  SELECT full_name INTO v_user_name FROM public.profiles WHERE id=p_user_id;
  v_amount := COALESCE(v_pool.contribution_amount,v_pool.entry_fee,v_pool.ticket_price,0) * cardinality(p_seat_numbers);

  IF v_amount <= 0 THEN
    RAISE EXCEPTION 'Pool contribution amount is not configured';
  END IF;

  INSERT INTO public.regular_pool_participants(
    user_id,user_email,user_name,pool_id,pool_name,seat_numbers,
    contribution_amount,prize_amount,ticket_number,payment_status,status,created_at
  ) VALUES (
    p_user_id,COALESCE(v_user_email,''),COALESCE(v_user_name,'Participant'),
    p_pool_id,COALESCE(v_pool.name,v_pool.prize_name,'Prize Pool'),
    p_seat_numbers,v_amount,v_pool.target_amount,
    'RP-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,14)),
    'pending','active',NOW()
  )
  RETURNING id INTO v_participant_id;

  RETURN jsonb_build_object(
    'success',true,
    'participant_id',v_participant_id,
    'amount',v_amount,
    'seat_numbers',p_seat_numbers
  );
EXCEPTION WHEN OTHERS THEN
  RAISE;
END;
$reserve_regular$;

REVOKE ALL ON FUNCTION public.ensure_regular_pool_seat_inventory(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.reserve_regular_pool_seats(uuid,uuid,integer[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ensure_regular_pool_seat_inventory(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.reserve_regular_pool_seats(uuid,uuid,integer[]) TO service_role;

CREATE OR REPLACE FUNCTION public.cleanup_expired_reservations()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $cleanup_regular$
BEGIN
  UPDATE public.pool_seats
  SET status='available',user_id=NULL,reserved_by=NULL,
      reserved_at=NULL,reserved_until=NULL,updated_at=NOW()
  WHERE status='reserved' AND reserved_until < NOW();
END;
$cleanup_regular$;

-- Payment-proof metadata is private. No transaction reference is required;
-- the user submits a screenshot and selects bank transfer or TeleBirr.
ALTER TABLE public.regular_pool_participants
  ADD COLUMN IF NOT EXISTS payment_method text;
ALTER TABLE public.city_vip_participants
  ADD COLUMN IF NOT EXISTS payment_method text;
ALTER TABLE public.merkato_vip_participants
  ADD COLUMN IF NOT EXISTS payment_method text;

CREATE OR REPLACE FUNCTION public.submit_manual_pool_payment_proof(
  p_program_type text,
  p_participant_id uuid,
  p_user_id uuid,
  p_payment_method text,
  p_reference text,
  p_proof_url text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $payment$
DECLARE
  v_rows integer := 0;
  v_message text;
  v_seat_numbers integer[];
  v_pool_id text;
  v_reserved integer;
BEGIN
  IF p_program_type NOT IN ('regular','city','merkato')
     OR p_user_id IS NULL
     OR p_participant_id IS NULL
     OR p_payment_method NOT IN ('telebirr','bank_transfer')
     OR p_proof_url IS NULL
     OR length(p_proof_url) > 1000 THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invalid payment proof submission');
  END IF;

  -- Confirm every seat is still reserved by this account before accepting proof.
  IF p_program_type = 'regular' THEN
    SELECT seat_numbers INTO v_seat_numbers
    FROM public.regular_pool_participants
    WHERE id=p_participant_id AND user_id=p_user_id
      AND payment_status IN ('pending','rejected');
    IF NOT FOUND OR v_seat_numbers IS NULL OR cardinality(v_seat_numbers)=0 THEN
      RETURN jsonb_build_object('success',false,'error','Participation not found or no seats are reserved');
    END IF;
    UPDATE public.pool_seats
    SET reserved_until=NOW()+INTERVAL '48 hours',updated_at=NOW()
    WHERE pool_id=(SELECT pool_id FROM public.regular_pool_participants WHERE id=p_participant_id)
      AND seat_number=ANY(v_seat_numbers)
      AND reserved_by=p_user_id AND status='reserved' AND reserved_until>NOW();
  ELSIF p_program_type = 'city' THEN
    SELECT seat_numbers,
      'city_' || trim(both '-' from regexp_replace(lower(trim(city)), '[^a-z0-9]+', '-', 'g')) || '_' || tier
    INTO v_seat_numbers,v_pool_id
    FROM public.city_vip_participants
    WHERE id=p_participant_id AND user_id=p_user_id
      AND payment_status IN ('pending','rejected');
    IF NOT FOUND OR v_seat_numbers IS NULL OR cardinality(v_seat_numbers)=0 THEN
      RETURN jsonb_build_object('success',false,'error','Participation not found or no seats are reserved');
    END IF;
    UPDATE public.city_vip_seats
    SET reserved_until=NOW()+INTERVAL '48 hours'
    WHERE pool_id=v_pool_id AND seat_number=ANY(v_seat_numbers)
      AND reserved_by=p_user_id AND status='reserved' AND reserved_until>NOW();
  ELSE
    SELECT seat_numbers,'merkato_' || tier
    INTO v_seat_numbers,v_pool_id
    FROM public.merkato_vip_participants
    WHERE id=p_participant_id AND user_id=p_user_id
      AND payment_status IN ('pending','rejected');
    IF NOT FOUND OR v_seat_numbers IS NULL OR cardinality(v_seat_numbers)=0 THEN
      RETURN jsonb_build_object('success',false,'error','Participation not found or no seats are reserved');
    END IF;
    UPDATE public.merkato_vip_seats
    SET reserved_until=NOW()+INTERVAL '48 hours',updated_at=NOW()
    WHERE pool_id=v_pool_id AND seat_number=ANY(v_seat_numbers)
      AND reserved_by=p_user_id AND status='reserved' AND reserved_until>NOW();
  END IF;

  GET DIAGNOSTICS v_reserved = ROW_COUNT;
  IF v_reserved <> cardinality(v_seat_numbers) THEN
    RETURN jsonb_build_object('success',false,'error','Your seat reservation expired. Please select the seats again');
  END IF;

  IF p_program_type = 'regular' THEN
    UPDATE public.regular_pool_participants
    SET payment_status = 'pending_verification',
        payment_method = p_payment_method,
        payment_proof_url = p_proof_url,
        payment_submitted_at = NOW()
    WHERE id = p_participant_id
      AND user_id = p_user_id
      AND payment_status IN ('pending','rejected');
  ELSIF p_program_type = 'city' THEN
    UPDATE public.city_vip_participants
    SET payment_status = 'pending_verification',
        payment_method = p_payment_method,
        payment_proof_url = p_proof_url,
        payment_submitted_at = NOW()
    WHERE id = p_participant_id
      AND user_id = p_user_id
      AND payment_status IN ('pending','rejected');
  ELSE
    UPDATE public.merkato_vip_participants
    SET payment_status = 'pending_verification',
        payment_method = p_payment_method,
        payment_proof_url = p_proof_url,
        payment_submitted_at = NOW()
    WHERE id = p_participant_id
      AND user_id = p_user_id
      AND payment_status IN ('pending','rejected');
  END IF;

  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN
    RETURN jsonb_build_object('success', false, 'error', 'Participation not found, not owned by this account, or payment is not awaiting proof');
  END IF;

  IF p_program_type = 'regular' THEN
    SELECT COALESCE(user_name,'A participant') || ' submitted payment proof for ' ||
      COALESCE(pool_name,'a regular pool') || '. Amount: ETB ' || contribution_amount::text
    INTO v_message FROM public.regular_pool_participants WHERE id=p_participant_id;
  ELSIF p_program_type = 'city' THEN
    SELECT COALESCE(user_name,'A participant') || ' submitted payment proof for ' ||
      COALESCE(city,'a city') || ' City VIP. Amount: ETB ' || contribution_amount::text
    INTO v_message FROM public.city_vip_participants WHERE id=p_participant_id;
  ELSE
    SELECT COALESCE(user_name,'A participant') || ' submitted payment proof for Merkato VIP. Amount: ETB ' ||
      contribution_amount::text
    INTO v_message FROM public.merkato_vip_participants WHERE id=p_participant_id;
  END IF;

  INSERT INTO public.admin_notifications(type,title,message,reference_id)
  VALUES ('payment_pending','Payment proof awaiting verification',v_message,p_participant_id);

  RETURN jsonb_build_object('success', true);
END;
$payment$;

-- VIP participant creation locks the selected seats atomically. Tier prices and
-- prize values are calculated server-side; browser-submitted totals are ignored.
CREATE OR REPLACE FUNCTION public.reserve_vip_participant_seats()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $reserve$
DECLARE
  v_pool_id text;
  v_seat_count integer;
  v_contribution numeric;
  v_prize numeric;
  v_reserved integer;
  v_email text;
  v_name text;
BEGIN
  IF NEW.seat_numbers IS NULL OR cardinality(NEW.seat_numbers) < 1
     OR cardinality(NEW.seat_numbers) > 5
     OR cardinality(NEW.seat_numbers) <> (
       SELECT count(DISTINCT x) FROM unnest(NEW.seat_numbers) AS x
     ) THEN
    RAISE EXCEPTION 'Choose between 1 and 5 unique seats';
  END IF;

  IF TG_TABLE_NAME = 'city_vip_participants' THEN
    v_pool_id := 'city_' ||
      trim(both '-' from regexp_replace(lower(trim(NEW.city)), '[^a-z0-9]+', '-', 'g')) ||
      '_' || NEW.tier;
  ELSE
    v_pool_id := 'merkato_' || NEW.tier;
  END IF;

  CASE NEW.tier
    WHEN 'silver' THEN v_contribution := 100; v_prize := 100000; v_seat_count := 1200;
    WHEN 'gold' THEN v_contribution := 500; v_prize := 500000; v_seat_count := 1200;
    WHEN 'platinum' THEN v_contribution := 1000; v_prize := 2000000; v_seat_count := 2400;
    WHEN 'diamond' THEN v_contribution := 2500; v_prize := 5000000; v_seat_count := 2400;
    WHEN 'royal' THEN v_contribution := 5000; v_prize := 10000000; v_seat_count := 2400;
    ELSE RAISE EXCEPTION 'Invalid VIP tier';
  END CASE;

  IF EXISTS (SELECT 1 FROM unnest(NEW.seat_numbers) n WHERE n < 1 OR n > v_seat_count) THEN
    RAISE EXCEPTION 'One or more selected seats are outside this tier inventory';
  END IF;

  SELECT email INTO v_email FROM auth.users WHERE id = NEW.user_id;
  SELECT full_name INTO v_name FROM public.profiles WHERE id = NEW.user_id;
  NEW.user_email := COALESCE(v_email, NEW.user_email);
  NEW.user_name := COALESCE(v_name, NEW.user_name);
  NEW.contribution_amount := v_contribution * cardinality(NEW.seat_numbers);
  NEW.prize_amount := v_prize;
  NEW.pool_type := CASE
    WHEN NEW.tier IN ('silver','gold') THEN 'daily'
    WHEN NEW.tier IN ('platinum','diamond') THEN 'weekly'
    ELSE 'monthly'
  END;
  NEW.ticket_number := CASE
    WHEN TG_TABLE_NAME = 'city_vip_participants' THEN 'CT-'
    ELSE 'MK-'
  END || upper(NEW.tier) || '-' || substr(replace(gen_random_uuid()::text,'-',''),1,12);
  NEW.payment_status := 'pending';
  NEW.status := 'active';

  IF TG_TABLE_NAME = 'city_vip_participants' THEN
    INSERT INTO public.city_vip_seats(pool_id,seat_number,status)
    SELECT v_pool_id, n, 'available'
    FROM generate_series(1,v_seat_count) AS n
    ON CONFLICT (pool_id,seat_number) DO NOTHING;

    PERFORM 1 FROM public.city_vip_seats
    WHERE pool_id=v_pool_id AND seat_number=ANY(NEW.seat_numbers)
    FOR UPDATE;

    UPDATE public.city_vip_seats
    SET status='reserved', user_id=NEW.user_id, reserved_by=NEW.user_id,
        reserved_at=NOW(), reserved_until=NOW()+INTERVAL '30 minutes'
    WHERE pool_id=v_pool_id
      AND seat_number=ANY(NEW.seat_numbers)
      AND (
        status='available'
        OR (status='reserved' AND reserved_until < NOW())
      );
  ELSE
    INSERT INTO public.merkato_vip_seats(pool_id,seat_number,status)
    SELECT v_pool_id, n, 'available'
    FROM generate_series(1,v_seat_count) AS n
    ON CONFLICT (pool_id,seat_number) DO NOTHING;

    PERFORM 1 FROM public.merkato_vip_seats
    WHERE pool_id=v_pool_id AND seat_number=ANY(NEW.seat_numbers)
    FOR UPDATE;

    UPDATE public.merkato_vip_seats
    SET status='reserved', user_id=NEW.user_id, reserved_by=NEW.user_id,
        reserved_at=NOW(), reserved_until=NOW()+INTERVAL '30 minutes',
        updated_at=NOW()
    WHERE pool_id=v_pool_id
      AND seat_number=ANY(NEW.seat_numbers)
      AND (
        status='available'
        OR (status='reserved' AND reserved_until < NOW())
      );
  END IF;

  GET DIAGNOSTICS v_reserved = ROW_COUNT;
  IF v_reserved <> cardinality(NEW.seat_numbers) THEN
    RAISE EXCEPTION 'One or more selected seats have already been reserved';
  END IF;

  RETURN NEW;
END;
$reserve$;

DROP TRIGGER IF EXISTS reserve_city_vip_seats_before_insert ON public.city_vip_participants;
CREATE TRIGGER reserve_city_vip_seats_before_insert
BEFORE INSERT ON public.city_vip_participants
FOR EACH ROW EXECUTE FUNCTION public.reserve_vip_participant_seats();

DROP TRIGGER IF EXISTS reserve_merkato_vip_seats_before_insert ON public.merkato_vip_participants;
CREATE TRIGGER reserve_merkato_vip_seats_before_insert
BEFORE INSERT ON public.merkato_vip_participants
FOR EACH ROW EXECUTE FUNCTION public.reserve_vip_participant_seats();

-- After manual admin review, lock verified seats permanently or release rejected seats.
CREATE OR REPLACE FUNCTION public.sync_vip_seat_payment_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $sync$
DECLARE
  v_pool_id text;
BEGIN
  IF NEW.payment_status IS NOT DISTINCT FROM OLD.payment_status THEN
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'city_vip_participants' THEN
    v_pool_id := 'city_' ||
      trim(both '-' from regexp_replace(lower(trim(NEW.city)), '[^a-z0-9]+', '-', 'g')) ||
      '_' || NEW.tier;
    IF NEW.payment_status = 'verified' THEN
      UPDATE public.city_vip_seats SET status='taken', reserved_until=NULL,
        user_id=NEW.user_id, reserved_by=NEW.user_id
      WHERE pool_id=v_pool_id AND seat_number=ANY(NEW.seat_numbers) AND reserved_by=NEW.user_id;
    ELSIF NEW.payment_status = 'rejected' THEN
      UPDATE public.city_vip_seats SET status='available', user_id=NULL,
        reserved_by=NULL, reserved_at=NULL, reserved_until=NULL
      WHERE pool_id=v_pool_id AND seat_number=ANY(NEW.seat_numbers) AND reserved_by=NEW.user_id;
    END IF;
  ELSE
    v_pool_id := 'merkato_' || NEW.tier;
    IF NEW.payment_status = 'verified' THEN
      UPDATE public.merkato_vip_seats SET status='taken', reserved_until=NULL,
        user_id=NEW.user_id, reserved_by=NEW.user_id, updated_at=NOW()
      WHERE pool_id=v_pool_id AND seat_number=ANY(NEW.seat_numbers) AND reserved_by=NEW.user_id;
    ELSIF NEW.payment_status = 'rejected' THEN
      UPDATE public.merkato_vip_seats SET status='available', user_id=NULL,
        reserved_by=NULL, reserved_at=NULL, reserved_until=NULL, updated_at=NOW()
      WHERE pool_id=v_pool_id AND seat_number=ANY(NEW.seat_numbers) AND reserved_by=NEW.user_id;
    END IF;
  END IF;

  RETURN NEW;
END;
$sync$;

DROP TRIGGER IF EXISTS sync_city_vip_seat_payment_status ON public.city_vip_participants;
CREATE TRIGGER sync_city_vip_seat_payment_status
AFTER UPDATE OF payment_status ON public.city_vip_participants
FOR EACH ROW EXECUTE FUNCTION public.sync_vip_seat_payment_status();

DROP TRIGGER IF EXISTS sync_merkato_vip_seat_payment_status ON public.merkato_vip_participants;
CREATE TRIGGER sync_merkato_vip_seat_payment_status
AFTER UPDATE OF payment_status ON public.merkato_vip_participants
FOR EACH ROW EXECUTE FUNCTION public.sync_vip_seat_payment_status();

-- Admin verification is one atomic transaction: seat state, participant status,
-- contribution ledger, pool total, and threshold fee trigger move together.
-- A verified referred contribution creates a pending 10% agent commission.
-- This is recorded once per source participant/payment, never for unverified proof.
CREATE OR REPLACE FUNCTION public.record_agent_referral_commission(
  p_customer_id uuid,
  p_program_type text,
  p_pool_id uuid,
  p_amount numeric,
  p_source_participant_id uuid,
  p_city_code text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $agentcommission$
DECLARE
  v_referral_id uuid;
  v_agent_id uuid;
  v_agent_user_id uuid;
  v_referral_row_id uuid;
BEGIN
  IF p_customer_id IS NULL OR p_amount IS NULL OR p_amount <= 0
     OR p_source_participant_id IS NULL
     OR p_program_type NOT IN ('regular','city_vip','merkato_vip') THEN
    RETURN;
  END IF;

  SELECT ar.id,ar.referral_record_id,ar.agent_id,a.user_id
  INTO v_referral_row_id,v_referral_id,v_agent_id,v_agent_user_id
  FROM public.agent_referrals ar
  JOIN public.agents a ON a.id=ar.agent_id AND a.is_approved=true
  WHERE ar.customer_id=p_customer_id
    AND ar.is_active=true
    AND ar.program_type IN ('all',p_program_type)
    AND (ar.pool_id IS NULL OR ar.pool_id IS NOT DISTINCT FROM p_pool_id)
    AND (ar.city_code IS NULL OR p_city_code IS NULL OR ar.city_code=p_city_code)
  ORDER BY ar.assigned_at DESC
  LIMIT 1
  FOR UPDATE OF ar;

  IF NOT FOUND OR v_agent_user_id IS NULL THEN
    RETURN;
  END IF;

  UPDATE public.agent_referrals
  SET first_contribution_amount=COALESCE(first_contribution_amount,p_amount),
      total_contribution_amount=COALESCE(total_contribution_amount,0)+p_amount,
      last_activity_at=NOW()
  WHERE id=v_referral_row_id;

  IF v_referral_id IS NOT NULL THEN
    UPDATE public.referrals
    SET status='confirmed',
        amount=COALESCE(amount,0)+p_amount,
        confirmed_at=COALESCE(confirmed_at,NOW())
    WHERE id=v_referral_id;
  END IF;

  INSERT INTO public.commissions(
    user_id,agent_id,pool_id,commission_amount,role,status,
    participant_id,program_type,city_code,contribution_amount,
    referral_id,source_participant_id,created_at
  ) VALUES (
    v_agent_user_id,v_agent_id,p_pool_id,ROUND(p_amount*0.10,2),'agent','pending',
    p_customer_id,p_program_type,p_city_code,p_amount,
    v_referral_id,p_source_participant_id,NOW()
  )
  ON CONFLICT (agent_id,program_type,source_participant_id)
  WHERE agent_id IS NOT NULL AND source_participant_id IS NOT NULL
  DO NOTHING;
END;
$agentcommission$;

REVOKE ALL ON FUNCTION public.record_agent_referral_commission(uuid,text,uuid,numeric,uuid,text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_agent_referral_commission(uuid,text,uuid,numeric,uuid,text)
TO service_role;

CREATE OR REPLACE FUNCTION public.verify_manual_pool_payment(
  p_program_type text,
  p_participant_id uuid,
  p_admin_id uuid,
  p_approved boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $verify$
DECLARE
  v_user_id uuid;
  v_pool_id uuid;
  v_seats integer[];
  v_amount numeric;
  v_status text;
  v_updated integer;
  v_city_name text;
  v_city_code text;
  v_program_code text;
BEGIN
  IF p_program_type NOT IN ('regular','city','merkato')
     OR p_participant_id IS NULL OR p_admin_id IS NULL
     OR p_approved IS NULL THEN
    RETURN jsonb_build_object('success',false,'error','Invalid payment verification request');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.admins a
    WHERE a.user_id=p_admin_id AND a.is_active=true
  ) AND NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id=p_admin_id AND p.role='admin'
  ) THEN
    RAISE EXCEPTION 'Administrator access required';
  END IF;

  IF p_program_type='regular' THEN
    SELECT user_id,pool_id,seat_numbers,contribution_amount,payment_status
    INTO v_user_id,v_pool_id,v_seats,v_amount,v_status
    FROM public.regular_pool_participants
    WHERE id=p_participant_id
    FOR UPDATE;
  ELSIF p_program_type='city' THEN
    SELECT user_id,seat_numbers,contribution_amount,payment_status,city
    INTO v_user_id,v_seats,v_amount,v_status,v_city_name
    FROM public.city_vip_participants
    WHERE id=p_participant_id
    FOR UPDATE;
  ELSE
    SELECT user_id,seat_numbers,contribution_amount,payment_status
    INTO v_user_id,v_seats,v_amount,v_status
    FROM public.merkato_vip_participants
    WHERE id=p_participant_id
    FOR UPDATE;
  END IF;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success',false,'error','Participant was not found');
  END IF;
  IF v_status <> 'pending_verification' THEN
    RETURN jsonb_build_object('success',false,'error','Only a payment awaiting verification can be reviewed');
  END IF;
  IF v_user_id IS NULL OR v_seats IS NULL OR cardinality(v_seats)=0 THEN
    RETURN jsonb_build_object('success',false,'error','Participant seat reservation is invalid');
  END IF;

  IF p_program_type='regular' THEN
    IF p_approved THEN
      UPDATE public.pool_seats
      SET status='taken',reserved_until=NULL,user_id=v_user_id,
          reserved_by=v_user_id,updated_at=NOW()
      WHERE pool_id=v_pool_id AND seat_number=ANY(v_seats)
        AND status='reserved' AND reserved_by=v_user_id
        AND reserved_until>NOW();
      GET DIAGNOSTICS v_updated=ROW_COUNT;
      IF v_updated <> cardinality(v_seats) THEN
        RAISE EXCEPTION 'Regular seat reservation mismatch; payment cannot be approved';
      END IF;

      INSERT INTO public.contributions(user_id,pool_id,amount,status,created_at)
      VALUES (v_user_id,v_pool_id,v_amount,'completed',NOW());
    ELSE
      UPDATE public.pool_seats
      SET status='available',user_id=NULL,reserved_by=NULL,
          reserved_at=NULL,reserved_until=NULL,updated_at=NOW()
      WHERE pool_id=v_pool_id AND seat_number=ANY(v_seats)
        AND reserved_by=v_user_id AND status='reserved';
    END IF;

    UPDATE public.regular_pool_participants
    SET payment_status=CASE WHEN p_approved THEN 'verified' ELSE 'rejected' END,
        status=CASE WHEN p_approved THEN 'active' ELSE 'cancelled' END
    WHERE id=p_participant_id;
  ELSIF p_program_type='city' THEN
    UPDATE public.city_vip_participants
    SET payment_status=CASE WHEN p_approved THEN 'verified' ELSE 'rejected' END,
        status=CASE WHEN p_approved THEN 'active' ELSE 'cancelled' END
    WHERE id=p_participant_id;
  ELSE
    UPDATE public.merkato_vip_participants
    SET payment_status=CASE WHEN p_approved THEN 'verified' ELSE 'rejected' END,
        status=CASE WHEN p_approved THEN 'active' ELSE 'cancelled' END
    WHERE id=p_participant_id;
  END IF;

  IF p_approved THEN
    v_program_code := CASE p_program_type
      WHEN 'regular' THEN 'regular'
      WHEN 'city' THEN 'city_vip'
      ELSE 'merkato_vip'
    END;
    IF p_program_type='city' THEN
      v_city_code := trim(both '-' from regexp_replace(lower(trim(v_city_name)), '[^a-z0-9]+', '-', 'g'));
    END IF;
    PERFORM public.record_agent_referral_commission(
      v_user_id,v_program_code,v_pool_id,v_amount,p_participant_id,v_city_code
    );
  END IF;

  INSERT INTO public.admin_notifications(type,title,message,reference_id)
  VALUES (
    'payment_reviewed',
    CASE WHEN p_approved THEN 'Payment approved' ELSE 'Payment rejected' END,
    'Admin reviewed participant payment ' || p_participant_id::text,
    p_participant_id
  );

  RETURN jsonb_build_object(
    'success',true,
    'participant_id',p_participant_id,
    'payment_status',CASE WHEN p_approved THEN 'verified' ELSE 'rejected' END
  );
END;
$verify$;

CREATE OR REPLACE FUNCTION public.verify_manual_bank_transfer(
  p_transfer_id uuid,
  p_admin_id uuid,
  p_approved boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $bankverify$
DECLARE
  v_transfer public.bank_transfers%ROWTYPE;
  v_available integer;
  v_pool_name text;
BEGIN
  IF p_transfer_id IS NULL OR p_admin_id IS NULL OR p_approved IS NULL THEN
    RETURN jsonb_build_object('success',false,'error','Invalid bank transfer review request');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.admins a WHERE a.user_id=p_admin_id AND a.is_active=true
  ) AND NOT EXISTS (
    SELECT 1 FROM public.profiles p WHERE p.id=p_admin_id AND p.role='admin'
  ) THEN
    RAISE EXCEPTION 'Administrator access required';
  END IF;

  SELECT * INTO v_transfer
  FROM public.bank_transfers
  WHERE id=p_transfer_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success',false,'error','Bank transfer was not found');
  END IF;
  IF v_transfer.status <> 'pending' THEN
    RETURN jsonb_build_object('success',false,'error','Only pending bank transfers can be reviewed');
  END IF;
  IF v_transfer.user_id IS NULL OR v_transfer.pool_id IS NULL
     OR v_transfer.amount IS NULL OR v_transfer.amount <= 0
     OR v_transfer.seat_numbers IS NULL OR cardinality(v_transfer.seat_numbers)=0 THEN
    RAISE EXCEPTION 'Bank transfer does not contain a valid pool and seat selection';
  END IF;

  PERFORM 1 FROM public.pool_seats
  WHERE pool_id=v_transfer.pool_id AND seat_number=ANY(v_transfer.seat_numbers)
  FOR UPDATE;

  IF p_approved THEN
    SELECT COUNT(*) INTO v_available
    FROM public.pool_seats
    WHERE pool_id=v_transfer.pool_id
      AND seat_number=ANY(v_transfer.seat_numbers)
      AND (
        status='available'
        OR (status='reserved' AND reserved_by=v_transfer.user_id AND reserved_until>NOW())
      );

    IF v_available <> cardinality(v_transfer.seat_numbers) THEN
      RAISE EXCEPTION 'One or more selected seats are no longer available';
    END IF;

    UPDATE public.pool_seats
    SET status='taken',user_id=v_transfer.user_id,reserved_by=v_transfer.user_id,
        reserved_until=NULL,updated_at=NOW()
    WHERE pool_id=v_transfer.pool_id AND seat_number=ANY(v_transfer.seat_numbers);

    INSERT INTO public.contributions(user_id,pool_id,amount,status,created_at)
    VALUES (v_transfer.user_id,v_transfer.pool_id,v_transfer.amount,'completed',NOW());

    PERFORM public.record_agent_referral_commission(
      v_transfer.user_id,'regular',v_transfer.pool_id,v_transfer.amount,p_transfer_id,NULL
    );

    UPDATE public.bank_transfers
    SET status='verified',verified_at=NOW(),verified_by=p_admin_id
    WHERE id=p_transfer_id;

    SELECT COALESCE(name,prize_name,'Pool') INTO v_pool_name
    FROM public.pools WHERE id=v_transfer.pool_id;

    INSERT INTO public.notifications(user_id,type,title,message,metadata)
    VALUES (
      v_transfer.user_id,'payment_verified','Payment verified',
      'Your payment of ETB ' || v_transfer.amount::text ||
      ' has been verified. Seats ' || array_to_string(v_transfer.seat_numbers,', ') || ' are confirmed.',
      jsonb_build_object('pool_id',v_transfer.pool_id,'seat_numbers',v_transfer.seat_numbers)
    );

    INSERT INTO public.admin_notifications(type,title,message,reference_id)
    VALUES (
      'payment_verified','Bank transfer verified',
      'ETB ' || v_transfer.amount::text || ' verified for ' || COALESCE(v_pool_name,'Pool'),
      p_transfer_id
    );
  ELSE
    UPDATE public.bank_transfers
    SET status='rejected'
    WHERE id=p_transfer_id;

    UPDATE public.pool_seats
    SET status='available',user_id=NULL,reserved_by=NULL,
        reserved_at=NULL,reserved_until=NULL,updated_at=NOW()
    WHERE pool_id=v_transfer.pool_id AND seat_number=ANY(v_transfer.seat_numbers)
      AND status='reserved' AND reserved_by=v_transfer.user_id;

    INSERT INTO public.notifications(user_id,type,title,message,metadata)
    VALUES (
      v_transfer.user_id,'payment_rejected','Payment rejected',
      'Your bank transfer screenshot could not be verified. Please contact support before submitting another payment.',
      jsonb_build_object('pool_id',v_transfer.pool_id,'seat_numbers',v_transfer.seat_numbers)
    );

    INSERT INTO public.admin_notifications(type,title,message,reference_id)
    VALUES (
      'payment_rejected','Bank transfer rejected',
      'Bank transfer ' || p_transfer_id::text || ' was rejected',
      p_transfer_id
    );
  END IF;

  RETURN jsonb_build_object(
    'success',true,
    'transfer_id',p_transfer_id,
    'status',CASE WHEN p_approved THEN 'verified' ELSE 'rejected' END
  );
END;
$bankverify$;

REVOKE ALL ON FUNCTION public.verify_manual_bank_transfer(uuid,uuid,boolean)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_manual_bank_transfer(uuid,uuid,boolean)
TO service_role;

REVOKE ALL ON FUNCTION public.verify_manual_pool_payment(text,uuid,uuid,boolean)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_manual_pool_payment(text,uuid,uuid,boolean)
TO service_role;

CREATE OR REPLACE FUNCTION public.cleanup_expired_vip_reservations()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $cleanup$
BEGIN
  UPDATE public.city_vip_seats
  SET status='available', user_id=NULL, reserved_by=NULL,
      reserved_at=NULL, reserved_until=NULL
  WHERE status='reserved' AND reserved_until < NOW();

  UPDATE public.merkato_vip_seats
  SET status='available', user_id=NULL, reserved_by=NULL,
      reserved_at=NULL, reserved_until=NULL, updated_at=NOW()
  WHERE status='reserved' AND reserved_until < NOW();
END;
$cleanup$;

REVOKE ALL ON FUNCTION public.submit_manual_pool_payment_proof(text,uuid,uuid,text,text,text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_manual_pool_payment_proof(text,uuid,uuid,text,text,text)
TO service_role;

-- Payment screenshots must not be publicly readable or globally writable.
UPDATE storage.buckets
SET public = false,
    file_size_limit = 5242880,
    allowed_mime_types = ARRAY['image/jpeg','image/png','image/webp']::text[]
WHERE id = 'payment-proofs';

-- Government ID and verification documents must never be public assets.
UPDATE storage.buckets
SET public = false,
    file_size_limit = 10485760,
    allowed_mime_types = ARRAY['image/jpeg','image/png','image/webp','application/pdf']::text[]
WHERE id IN ('agent-documents','verification-docs');

DROP POLICY IF EXISTS "Allow authenticated users to upload payment proofs" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users upload payment proofs" ON storage.objects;
DROP POLICY IF EXISTS "Allow public to view payment proofs" ON storage.objects;
DROP POLICY IF EXISTS "Payment proofs are readable" ON storage.objects;
DROP POLICY IF EXISTS "Allow users to update their own uploads" ON storage.objects;
DROP POLICY IF EXISTS "Allow users to view their own uploads" ON storage.objects;
DROP POLICY IF EXISTS "Public storage access" ON storage.objects;
DROP POLICY IF EXISTS "Public storage delete" ON storage.objects;
DROP POLICY IF EXISTS "Public storage update" ON storage.objects;
DROP POLICY IF EXISTS "Public storage upload" ON storage.objects;
DROP POLICY IF EXISTS "payment_proofs_insert" ON storage.objects;
DROP POLICY IF EXISTS "payment_proofs_select_admin" ON storage.objects;
DROP POLICY IF EXISTS "payment_proofs_select_owner" ON storage.objects;

CREATE POLICY payment_proofs_upload_own ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'payment-proofs'
  AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
);

CREATE POLICY payment_proofs_select_owner_admin ON storage.objects
FOR SELECT TO authenticated
USING (
  bucket_id = 'payment-proofs'
  AND (
    (storage.foldername(name))[1] = (SELECT auth.uid())::text
    OR public.is_admin((SELECT auth.uid()))
  )
);

DROP POLICY IF EXISTS agent_docs_insert ON storage.objects;
DROP POLICY IF EXISTS agent_docs_select_admin ON storage.objects;
DROP POLICY IF EXISTS agent_docs_select_owner ON storage.objects;
CREATE POLICY agent_documents_upload_own ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'agent-documents'
  AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
);
CREATE POLICY agent_documents_select_owner_admin ON storage.objects
FOR SELECT TO authenticated
USING (
  bucket_id = 'agent-documents'
  AND (
    (storage.foldername(name))[1] = (SELECT auth.uid())::text
    OR public.is_admin((SELECT auth.uid()))
  )
);
CREATE POLICY verification_documents_upload_own ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'verification-docs'
  AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
);
CREATE POLICY verification_documents_select_owner_admin ON storage.objects
FOR SELECT TO authenticated
USING (
  bucket_id = 'verification-docs'
  AND (
    (storage.foldername(name))[1] = (SELECT auth.uid())::text
    OR public.is_admin((SELECT auth.uid()))
  )
);

-- ---------------------------------------------------------------------------
-- 3. Harden callable helper functions and remove unsafe public RPCs.
-- ---------------------------------------------------------------------------

REVOKE ALL ON FUNCTION public.get_user_by_telegram_id(bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.update_telegram_auth(bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.reserve_vip_participant_seats() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_vip_seat_payment_status() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.prevent_partner_privilege_escalation() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.prevent_pool_control_tampering() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.increment_wins(uuid) FROM PUBLIC, anon, authenticated;

-- Trigger/maintenance functions are not public RPC endpoints.
CREATE OR REPLACE FUNCTION public.auto_create_pool_creator()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $autocreator$
BEGIN
  -- Only explicitly registered creator accounts receive a placeholder.
  -- Ordinary individual users apply through the creator form.
  IF lower(COALESCE(NEW.raw_user_meta_data->>'role','')) IN ('creator','pool_creator')
     OR lower(COALESCE(NEW.raw_user_meta_data->>'user_type','')) IN ('creator','pool_creator') THEN
    INSERT INTO public.pool_creators(user_id,business_name,email)
    VALUES (NEW.id,NEW.raw_user_meta_data->>'full_name',NEW.email)
    ON CONFLICT (user_id) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$autocreator$;

REVOKE ALL ON FUNCTION public.auto_create_pool_creator() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.check_fee_collection_threshold() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cleanup_expired_reservations() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cleanup_expired_vip_reservations() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cleanup_old_telegram_sessions() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.deduct_withdrawal_from_agent() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.generate_pool_seats() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.generate_pool_seats(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.log_activity_trigger() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notify_admin_on_payment() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_telegram_id_on_participants() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.trigger_generate_pool_seats() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.update_agent_commission_totals() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.update_creator_stats() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.update_pool_progress() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.update_pool_stats() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.update_telegram_auth(bigint) FROM PUBLIC, anon, authenticated;

-- Pin search_path on every function identified by the Supabase linter.
ALTER FUNCTION public.check_fee_collection_threshold() SET search_path = pg_catalog, public;
ALTER FUNCTION public.cleanup_expired_reservations() SET search_path = pg_catalog, public;
ALTER FUNCTION public.cleanup_expired_vip_reservations() SET search_path = pg_catalog, public;
ALTER FUNCTION public.cleanup_old_telegram_sessions() SET search_path = pg_catalog, public;
ALTER FUNCTION public.deduct_withdrawal_from_agent() SET search_path = pg_catalog, public;
ALTER FUNCTION public.generate_pool_seats() SET search_path = pg_catalog, public;
ALTER FUNCTION public.generate_pool_seats(uuid) SET search_path = pg_catalog, public;
ALTER FUNCTION public.get_ticket_stats(uuid) SET search_path = pg_catalog, public;
ALTER FUNCTION public.get_user_by_telegram_id(bigint) SET search_path = pg_catalog, public;
ALTER FUNCTION public.get_user_tickets(uuid) SET search_path = pg_catalog, public;
ALTER FUNCTION public.increment_wins(uuid) SET search_path = pg_catalog, public;
ALTER FUNCTION public.log_activity_trigger() SET search_path = pg_catalog, public;
ALTER FUNCTION public.notify_admin_on_payment() SET search_path = pg_catalog, public;
ALTER FUNCTION public.set_telegram_id_on_participants() SET search_path = pg_catalog, public;
ALTER FUNCTION public.trigger_generate_pool_seats() SET search_path = pg_catalog, public;
ALTER FUNCTION public.update_agent_commission_totals() SET search_path = pg_catalog, public;
ALTER FUNCTION public.update_creator_stats() SET search_path = pg_catalog, public;
ALTER FUNCTION public.update_pool_progress() SET search_path = pg_catalog, public;
ALTER FUNCTION public.update_pool_stats() SET search_path = pg_catalog, public;
ALTER FUNCTION public.update_telegram_auth(bigint) SET search_path = pg_catalog, public;

-- Drop the redundant duplicate unique index; user_settings_user_id_key remains.
DROP INDEX IF EXISTS public.idx_user_settings_user_id;

COMMIT;
