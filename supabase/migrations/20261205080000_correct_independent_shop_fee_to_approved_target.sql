-- Independent Shop fee policy correction.
-- One-time 5% of the Super Admin-approved collection target.
-- The full fee becomes payable when verified collections reach the locked fee amount.
-- Existing participant and payment history is not rewritten.

begin;

alter table public.shops
  alter column platform_fee_threshold set default 0,
  alter column status set default 'pending_approval';

alter table public.shop_fee_ledger
  alter column fee_rate set default 5;

alter table public.shops
  add column if not exists approved_by uuid references auth.users(id),
  add column if not exists approved_at timestamptz,
  add column if not exists rejection_reason text;

alter table public.shops
  drop constraint if exists shops_status_check;
alter table public.shops
  add constraint shops_status_check
  check (status = any (array['active','inactive','suspended','pending_approval','rejected']::text[]));

alter table public.shops
  drop constraint if exists shops_platform_fee_status_check;
alter table public.shops
  add constraint shops_platform_fee_status_check
  check (platform_fee_status = any (array['not_due','due','pending','paid','rejected']::text[]));

create table if not exists public.shop_approval_events (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete restrict,
  acted_by uuid not null references auth.users(id),
  decision text not null check (decision in ('approved','rejected')),
  previous_status text not null,
  new_status text not null,
  approved_target numeric(14,2),
  locked_platform_fee numeric(14,2),
  reason text,
  created_at timestamptz not null default now()
);

alter table public.shop_approval_events enable row level security;
revoke all on public.shop_approval_events from public, anon, authenticated;
grant select, insert on public.shop_approval_events to service_role;

alter table public.legal_acceptances
  add column if not exists shop_id uuid references public.shops(id) on delete set null;

create index if not exists legal_acceptances_shop_rules_lookup_idx
  on public.legal_acceptances(user_id, shop_id, agreement_type, version)
  where accepted is true;

-- Participants must accept the current rules before a seat can be reserved
-- or a payment screenshot can be submitted. This is enforced in the database,
-- not only by a browser checkbox.
create or replace function public.enforce_independent_shop_rules_acceptance()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
begin
  if new.status in ('reserved','pending_payment') and not exists (
    select 1 from public.legal_acceptances la
    where la.user_id = new.user_id
      and la.shop_id = new.shop_id
      and la.agreement_type = 'independent_shop_rules'
      and la.version = '2026-12-05-v1'
      and la.accepted is true
  ) then
    raise exception 'Read and accept the current Independent Shop Rules before reserving seats or submitting payment';
  end if;
  return new;
end;
$function$;

revoke all on function public.enforce_independent_shop_rules_acceptance() from public, anon, authenticated;

drop trigger if exists shop_tickets_rules_acceptance_insert on public.shop_tickets;
create trigger shop_tickets_rules_acceptance_insert
before insert on public.shop_tickets
for each row
when (new.status in ('reserved','pending_payment'))
execute function public.enforce_independent_shop_rules_acceptance();

drop trigger if exists shop_tickets_rules_acceptance_update on public.shop_tickets;
create trigger shop_tickets_rules_acceptance_update
before update of status on public.shop_tickets
for each row
when (new.status in ('reserved','pending_payment'))
execute function public.enforce_independent_shop_rules_acceptance();

create or replace function public.create_shop_with_agreement(
  p_user_id uuid,
  p_shop_name text,
  p_shop_username text,
  p_description text,
  p_prize_type text,
  p_prize_value numeric,
  p_prize_description text,
  p_city text,
  p_category text,
  p_shop_image_url text,
  p_offer_type text,
  p_contribution_amount numeric,
  p_total_seats integer,
  p_number_of_winners integer,
  p_banner_url text,
  p_cash_equivalent_value numeric,
  p_prize_fulfillment_date date,
  p_merkato_area text,
  p_agreement_version text,
  p_user_agent text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_shop public.shops%rowtype;
  v_target numeric;
  v_fee numeric;
begin
  if p_user_id is null or length(trim(coalesce(p_shop_name,''))) < 2
     or p_shop_username !~ '^[a-z0-9-]{3,30}$'
     or p_offer_type not in ('regular','city_vip','merkato_vip')
     or p_prize_value is null or p_prize_value <= 0
     or p_contribution_amount is null or p_contribution_amount <= 0
     or p_total_seats is null or p_total_seats < 1 or p_total_seats > 10000
     or p_number_of_winners is null or p_number_of_winners < 1
     or p_number_of_winners > 50 or p_number_of_winners > p_total_seats
     or p_cash_equivalent_value is null or p_cash_equivalent_value <= 0
     or p_prize_fulfillment_date is null
     or p_prize_fulfillment_date < (now() at time zone 'Africa/Addis_Ababa')::date
     or coalesce(trim(p_agreement_version),'') = '' then
    raise exception 'Invalid shop offer or agreement details';
  end if;

  if exists (select 1 from public.shops where lower(shop_username) = lower(p_shop_username)) then
    raise exception 'Shop username is already taken';
  end if;

  if p_offer_type = 'city_vip' and not exists (
    select 1 from public.city_vip_config
    where city_name = p_city and is_active is true
  ) then
    raise exception 'Select a city enabled by the Platform Admin';
  end if;

  if p_offer_type = 'merkato_vip' and not exists (
    select 1 from public.merkato_vip_pools
    where name = p_merkato_area and status = 'active'
  ) then
    raise exception 'Select an active admin-configured Merkato offer';
  end if;

  -- The owner submits a proposed target. The Super Admin locks the fee only
  -- after reviewing and approving this shop offer.
  v_target := round(p_contribution_amount * p_total_seats, 2);
  v_fee := round(v_target * 0.05, 2);

  insert into public.shops(
    owner_id, name, shop_name, shop_username, description,
    prize_type, prize_value, prize_name, prize_description,
    city, category, image_url, shop_image_url, banner_url,
    offer_type, contribution_amount, ticket_price, total_seats,
    number_of_winners, cash_equivalent_value, prize_fulfillment_date,
    merkato_area, status, total_participants, total_winners, rating,
    platform_fee_rate, platform_fee_threshold, platform_fee_amount,
    platform_fee_status, platform_fee_due, platform_fee_paid,
    fee_cycle_collected, total_collected, offers_paused,
    created_at, updated_at
  )
  values (
    p_user_id, trim(p_shop_name), trim(p_shop_name), lower(p_shop_username), left(coalesce(p_description,''),3000),
    p_prize_type, p_prize_value, trim(p_prize_description), left(coalesce(p_prize_description,''),3000),
    trim(p_city), trim(p_category), nullif(p_shop_image_url,''), nullif(p_shop_image_url,''), nullif(p_banner_url,''),
    p_offer_type, p_contribution_amount, p_contribution_amount, p_total_seats,
    p_number_of_winners, p_cash_equivalent_value, p_prize_fulfillment_date,
    nullif(p_merkato_area,''), 'pending_approval', 0, 0, 0,
    5, 0, 0, 'not_due', 0, 0, 0, 0, true, now(), now()
  )
  returning * into v_shop;

  insert into public.shop_owner_agreements(shop_id, owner_id, agreement_version, accepted, accepted_at, user_agent)
  values (v_shop.id, p_user_id, p_agreement_version, true, now(), left(coalesce(p_user_agent,''),500));

  insert into public.shop_seats(shop_id, seat_number, status)
  select v_shop.id, seats.seat_number, 'available'
  from generate_series(1, p_total_seats) as seats(seat_number)
  on conflict (shop_id, seat_number) do nothing;

  return jsonb_build_object(
    'success', true,
    'shop', to_jsonb(v_shop),
    'agreement', jsonb_build_object('version', p_agreement_version, 'accepted', true)
  );
end;
$function$;

create or replace function public.review_shop_approval(
  p_shop_id uuid,
  p_admin_id uuid,
  p_decision text,
  p_rejection_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_shop public.shops%rowtype;
  v_target numeric(14,2);
  v_fee numeric(14,2);
  v_new_status text;
begin
  if p_admin_id is null or not exists (
    select 1 from public.admins
    where user_id = p_admin_id and is_active is true and role = 'super_admin'
  ) then
    raise exception 'Super Admin authorization required';
  end if;
  if p_shop_id is null or p_decision is null or p_decision not in ('approve','reject') then
    raise exception 'Invalid shop approval decision';
  end if;

  select * into v_shop from public.shops where id = p_shop_id for update;
  if not found or v_shop.status <> 'pending_approval' then
    raise exception 'Shop is no longer awaiting approval';
  end if;

  v_target := round(coalesce(v_shop.contribution_amount,0) * coalesce(v_shop.total_seats,0), 2);
  if p_decision = 'approve' then
    if v_target <= 0 then raise exception 'Shop collection target must be positive'; end if;
    v_fee := round(v_target * 0.05, 2);
    v_new_status := 'active';
    update public.shops
    set status = 'active',
        approved_by = p_admin_id,
        approved_at = now(),
        rejection_reason = null,
        platform_fee_rate = 5,
        platform_fee_threshold = v_fee,
        platform_fee_amount = v_fee,
        platform_fee_due = 0,
        platform_fee_status = 'not_due',
        offers_paused = false,
        updated_at = now()
    where id = p_shop_id;
  else
    if length(trim(coalesce(p_rejection_reason,''))) < 5 then
      raise exception 'Provide a clear reason for rejecting this shop';
    end if;
    v_fee := 0;
    v_new_status := 'rejected';
    update public.shops
    set status = 'rejected',
        approved_by = p_admin_id,
        approved_at = now(),
        rejection_reason = left(trim(p_rejection_reason),1000),
        offers_paused = true,
        updated_at = now()
    where id = p_shop_id;
  end if;

  insert into public.shop_approval_events(
    shop_id, acted_by, decision, previous_status, new_status,
    approved_target, locked_platform_fee, reason
  ) values (
    p_shop_id, p_admin_id, case when p_decision = 'approve' then 'approved' else 'rejected' end,
    v_shop.status, v_new_status, case when p_decision = 'approve' then v_target else null end,
    case when p_decision = 'approve' then v_fee else null end,
    nullif(left(trim(coalesce(p_rejection_reason,'')),1000),'')
  );

  return jsonb_build_object(
    'success', true,
    'shop_id', p_shop_id,
    'status', v_new_status,
    'approved_target', case when p_decision = 'approve' then v_target else null end,
    'locked_platform_fee', case when p_decision = 'approve' then v_fee else null end
  );
end;
$function$;

revoke all on function public.review_shop_approval(uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.review_shop_approval(uuid,uuid,text,text) to service_role;

create or replace function public.record_shop_collection_and_platform_fee()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_shop public.shops%rowtype;
  v_verified_total numeric;
  v_locked_fee numeric;
  v_trigger_amount numeric;
begin
  if new.payment_status is distinct from 'verified' then return new; end if;
  if tg_op = 'UPDATE' and old.payment_status is not distinct from 'verified' then return new; end if;

  select * into v_shop from public.shops where id = new.shop_id for update;
  if not found then raise exception 'Shop not found for verified ticket'; end if;

  v_verified_total := coalesce(v_shop.total_collected, 0) + coalesce(new.contribution_amount, 0);
  v_locked_fee := coalesce(v_shop.platform_fee_amount, v_shop.platform_fee_due, 0);
  v_trigger_amount := coalesce(nullif(v_shop.platform_fee_threshold, 0), v_locked_fee);

  update public.shops
  set total_collected = v_verified_total,
      fee_cycle_collected = v_verified_total,
      updated_at = now()
  where id = new.shop_id;

  -- Charge this approved shop offer once. Existing pending tickets may still
  -- verify after the fee is due, but must not create a second fee.
  if v_shop.platform_fee_status in ('paid', 'due', 'pending') then
    return new;
  end if;

  if v_locked_fee > 0 and v_trigger_amount > 0 and v_verified_total >= v_trigger_amount then
    update public.shops
    set platform_fee_due = v_locked_fee,
        platform_fee_amount = v_locked_fee,
        platform_fee_status = 'due',
        offers_paused = true,
        updated_at = now()
    where id = new.shop_id;

    insert into public.shop_fee_ledger(
      shop_id, fee_amount, fee_rate, fee_threshold, collection_amount, status
    )
    values (
      new.shop_id, v_locked_fee, 5, v_trigger_amount, v_verified_total, 'due'
    )
    on conflict do nothing;
  end if;

  return new;
end;
$function$;

create or replace function public.submit_shop_fee_payment_proof(
  p_shop_id uuid,
  p_user_id uuid,
  p_payment_method text,
  p_proof_path text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_shop public.shops%rowtype;
  v_ledger public.shop_fee_ledger%rowtype;
  v_locked_fee numeric;
  v_collection numeric;
  v_trigger numeric;
begin
  if p_shop_id is null or p_user_id is null
     or p_payment_method not in ('bank_transfer','telebirr')
     or p_proof_path is null
     or split_part(p_proof_path, '/', 1) <> p_user_id::text
     or position('/shop-fees/' || p_shop_id::text || '/' in p_proof_path) = 0
     or p_proof_path like '%..%'
     or position(chr(92) in p_proof_path) > 0 then
    raise exception 'Invalid shop platform fee proof';
  end if;

  select * into v_shop from public.shops where id = p_shop_id for update;
  if not found or v_shop.owner_id <> p_user_id then
    raise exception 'Shop owner authorization required';
  end if;
  if v_shop.platform_fee_status not in ('due','rejected') then
    raise exception 'No unpaid platform fee is due';
  end if;

  v_locked_fee := coalesce(v_shop.platform_fee_amount, v_shop.platform_fee_due, 0);
  v_collection := coalesce(v_shop.total_collected, v_shop.fee_cycle_collected, 0);
  v_trigger := coalesce(nullif(v_shop.platform_fee_threshold, 0), v_locked_fee);
  if v_locked_fee <= 0 then raise exception 'No platform fee is due'; end if;

  select * into v_ledger from public.shop_fee_ledger
  where shop_id = p_shop_id and status in ('due','rejected')
  order by created_at desc limit 1 for update;
  if not found then raise exception 'No unpaid platform fee ledger entry was found'; end if;

  update public.shop_fee_ledger
  set fee_amount = v_locked_fee,
      fee_rate = 5,
      fee_threshold = v_trigger,
      collection_amount = v_collection,
      status = 'pending',
      payment_method = p_payment_method,
      payment_proof_path = p_proof_path,
      submitted_at = now(),
      updated_at = now()
  where id = v_ledger.id;

  update public.shops
  set platform_fee_status = 'pending',
      platform_fee_due = v_locked_fee,
      platform_fee_amount = v_locked_fee,
      offers_paused = true,
      updated_at = now()
  where id = p_shop_id;

  return jsonb_build_object(
    'success', true,
    'fee_id', v_ledger.id,
    'status', 'pending',
    'fee_amount', v_locked_fee,
    'collection_snapshot', v_collection
  );
end;
$function$;

create or replace function public.verify_shop_fee_payment(
  p_fee_id uuid,
  p_admin_id uuid,
  p_approved boolean
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_fee public.shop_fee_ledger%rowtype;
  v_shop public.shops%rowtype;
  v_locked_fee numeric;
begin
  if p_admin_id is null or p_approved is null or not exists (
    select 1 from public.admins where user_id = p_admin_id and is_active is true
  ) then
    raise exception 'Administrator authorization required';
  end if;

  select * into v_fee from public.shop_fee_ledger where id = p_fee_id for update;
  if not found or v_fee.status <> 'pending' then
    raise exception 'Shop fee payment is no longer pending';
  end if;

  select * into v_shop from public.shops where id = v_fee.shop_id for update;
  if not found then raise exception 'Shop was not found'; end if;
  v_locked_fee := coalesce(v_shop.platform_fee_amount, v_shop.platform_fee_due, v_fee.fee_amount);

  if p_approved then
    update public.shop_fee_ledger
    set status = 'paid', verified_by = p_admin_id, verified_at = now(), updated_at = now()
    where id = p_fee_id;

    update public.shops
    set platform_fee_status = 'paid',
        platform_fee_paid = coalesce(platform_fee_paid, 0) + v_fee.fee_amount,
        platform_fee_due = 0,
        platform_fee_amount = 0,
        offers_paused = false,
        updated_at = now()
    where id = v_fee.shop_id;
  else
    update public.shop_fee_ledger
    set status = 'rejected', verified_by = p_admin_id, verified_at = now(), updated_at = now()
    where id = p_fee_id;

    update public.shops
    set platform_fee_status = 'due',
        platform_fee_due = v_locked_fee,
        platform_fee_amount = v_locked_fee,
        offers_paused = true,
        updated_at = now()
    where id = v_fee.shop_id;
  end if;

  return jsonb_build_object(
    'success', true,
    'status', case when p_approved then 'paid' else 'rejected' end,
    'remaining_fee_due', case when p_approved then 0 else v_locked_fee end,
    'offers_paused', not p_approved
  );
end;
$function$;

commit;
