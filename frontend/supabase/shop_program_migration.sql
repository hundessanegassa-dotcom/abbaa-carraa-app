-- Independent Shop schema and secure manual-payment workflow.
-- Run after secure_draws_and_shop_rules.sql. No Chapa or transaction-reference dependency.

begin;

alter table public.shops
  add column if not exists shop_name text,
  add column if not exists shop_username text,
  add column if not exists shop_image_url text,
  add column if not exists banner_url text,
  add column if not exists category text,
  add column if not exists prize_description text,
  add column if not exists offer_type text not null default 'regular',
  add column if not exists contribution_amount numeric not null default 0,
  add column if not exists total_seats integer not null default 0,
  add column if not exists number_of_winners integer not null default 1,
  add column if not exists cash_equivalent_value numeric not null default 0,
  add column if not exists prize_fulfillment_date date,
  add column if not exists merkato_area text,
  add column if not exists customer_commission_rate numeric not null default 0,
  add column if not exists platform_fee_amount numeric not null default 0,
  add column if not exists bank_name text,
  add column if not exists bank_account text,
  add column if not exists bank_account_name text,
  add column if not exists telebirr_number text,
  add column if not exists payment_instructions text,
  -- Compatibility fields used by the current shop APIs and fee workflow.
  add column if not exists name text,
  add column if not exists prize_name text,
  add column if not exists image_url text,
  add column if not exists ticket_price numeric not null default 0,
  add column if not exists platform_fee_rate numeric not null default 2,
  add column if not exists platform_fee_threshold numeric not null default 100000,
  add column if not exists platform_fee_status text not null default 'not_due',
  add column if not exists platform_fee_due numeric not null default 0,
  add column if not exists platform_fee_paid numeric not null default 0,
  add column if not exists fee_cycle_collected numeric not null default 0,
  add column if not exists total_collected numeric not null default 0,
  add column if not exists offers_paused boolean not null default false;

update public.shops
set name = coalesce(nullif(name, ''), shop_name),
    prize_name = coalesce(nullif(prize_name, ''), prize_description),
    image_url = coalesce(nullif(image_url, ''), shop_image_url),
    ticket_price = coalesce(nullif(ticket_price, 0), contribution_amount, 0),
    platform_fee_rate = coalesce(platform_fee_rate, 2),
    platform_fee_threshold = coalesce(nullif(platform_fee_threshold, 0), 100000),
    platform_fee_status = coalesce(platform_fee_status, 'not_due'),
    platform_fee_due = coalesce(platform_fee_due, 0),
    platform_fee_paid = coalesce(platform_fee_paid, 0),
    fee_cycle_collected = coalesce(fee_cycle_collected, 0),
    total_collected = coalesce(total_collected, 0),
    offers_paused = coalesce(offers_paused, false);

create unique index if not exists shops_shop_username_uidx
  on public.shops(lower(shop_username))
  where shop_username is not null;
create index if not exists shops_owner_created_idx
  on public.shops(owner_id, created_at desc);
create index if not exists shops_offer_status_idx
  on public.shops(offer_type, status, offers_paused);

-- Public discovery exposes only the fields needed to view and pay for active offers.
-- Internal fee balances are visible only to the authenticated shop owner.
create or replace view public.public_shop_listings
with (security_barrier = true)
as
select
  id, shop_name, shop_username, description, prize_type, prize_value, prize_description,
  city, category, shop_image_url, banner_url, status, total_participants, total_winners,
  rating, offer_type, contribution_amount, total_seats, number_of_winners,
  cash_equivalent_value, prize_fulfillment_date, customer_commission_rate,
  (owner_id = auth.uid()) as is_owner,
  case when owner_id = auth.uid() then platform_fee_amount else null end as platform_fee_amount,
  case when owner_id = auth.uid() then platform_fee_due else null end as platform_fee_due,
  offers_paused, bank_name, bank_account, bank_account_name, telebirr_number, payment_instructions
from public.shops
where status = 'active';

revoke all on public.public_shop_listings from public;
grant select on public.public_shop_listings to anon, authenticated;
revoke select on public.shops from public, anon;

alter table public.shops
  drop constraint if exists shops_offer_type_check;
alter table public.shops
  add constraint shops_offer_type_check
  check (offer_type = any (array['regular','city_vip','merkato_vip']::text[]));

alter table public.shops
  drop constraint if exists shops_customer_commission_rate_check;
alter table public.shops
  add constraint shops_customer_commission_rate_check
  check (customer_commission_rate >= 0 and customer_commission_rate <= 100);

create table if not exists public.shop_owner_agreements (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  owner_id uuid not null references auth.users(id),
  agreement_version text not null,
  accepted boolean not null default true,
  accepted_at timestamptz not null default now(),
  user_agent text,
  unique (shop_id, owner_id, agreement_version)
);

create table if not exists public.shop_seats (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  seat_number integer not null check (seat_number > 0),
  status text not null default 'available' check (status in ('available','reserved','pending_payment','taken')),
  reserved_by uuid references auth.users(id),
  reserved_at timestamptz,
  reserved_until timestamptz,
  user_id uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (shop_id, seat_number)
);

alter table public.shop_tickets
  add column if not exists seat_number integer,
  add column if not exists status text not null default 'pending',
  add column if not exists payment_method text,
  add column if not exists payment_proof_path text,
  add column if not exists payment_submitted_at timestamptz,
  add column if not exists reserved_until timestamptz,
  add column if not exists base_amount numeric,
  add column if not exists commission_amount numeric not null default 0;

drop index if exists public.shop_participants_shop_user_uidx;
create unique index shop_participants_shop_user_uidx
  on public.shop_participants(shop_id, user_id);

drop index if exists public.shop_tickets_shop_seat_uidx;
create unique index shop_tickets_shop_seat_uidx
  on public.shop_tickets(shop_id, seat_number)
  where seat_number is not null and status <> 'rejected';
create index if not exists shop_tickets_shop_payment_idx
  on public.shop_tickets(shop_id, payment_status, created_at desc);
create index if not exists shop_tickets_user_shop_idx
  on public.shop_tickets(user_id, shop_id, created_at desc);

create table if not exists public.shop_fee_ledger (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  fee_amount numeric not null check (fee_amount >= 0),
  fee_rate numeric not null default 2,
  fee_threshold numeric not null,
  collection_amount numeric not null,
  status text not null default 'due' check (status in ('due','pending','paid','rejected')),
  payment_method text check (payment_method in ('telebirr','bank_transfer')),
  payment_proof_path text,
  submitted_at timestamptz,
  verified_by uuid references auth.users(id),
  verified_at timestamptz,
  admin_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists shop_fee_one_open_ledger_uidx
  on public.shop_fee_ledger(shop_id)
  where status in ('due','pending');
create index if not exists shop_fee_ledger_status_created_idx
  on public.shop_fee_ledger(status, created_at desc);

alter table public.shop_owner_agreements enable row level security;
alter table public.shop_seats enable row level security;
alter table public.shop_fee_ledger enable row level security;
revoke all on public.shop_fee_ledger from public, anon, authenticated;
revoke all on public.shop_owner_agreements from public, anon;
revoke all on public.shop_seats from public, anon, authenticated;

drop policy if exists shop_owner_agreements_select_owner_admin on public.shop_owner_agreements;
create policy shop_owner_agreements_select_owner_admin
on public.shop_owner_agreements for select to authenticated
using (public.is_admin(auth.uid()) or owner_id = auth.uid());

drop policy if exists shop_seats_select_owner_admin on public.shop_seats;
create policy shop_seats_select_owner_admin
on public.shop_seats for select to authenticated
using (
  public.is_admin(auth.uid())
  or exists (select 1 from public.shops s where s.id = shop_seats.shop_id and s.owner_id = auth.uid())
);

create or replace view public.shop_seat_inventory
with (security_barrier = true)
as
select shop_id, seat_number, status
from public.shop_seats;

revoke all on public.shop_seat_inventory from public;
grant select on public.shop_seat_inventory to anon, authenticated;

-- Create a shop and record the accepted agreement in one transaction.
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
     or p_number_of_winners is null or p_number_of_winners < 1 or p_number_of_winners > 50 or p_number_of_winners > p_total_seats
     or p_cash_equivalent_value is null or p_cash_equivalent_value <= 0
     or p_prize_fulfillment_date is null or p_prize_fulfillment_date < (now() at time zone 'Africa/Addis_Ababa')::date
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

  -- Independent shops pay 2% of verified collections after the ETB 100,000 threshold.
  -- Their optional customer commission remains entirely separate.
  v_target := 100000;
  v_fee := 0;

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
    nullif(p_merkato_area,''), 'active', 0, 0, 0,
    2, v_target, v_fee, 'not_due', 0, 0, 0, 0, false, now(), now()
  )
  returning * into v_shop;

  insert into public.shop_owner_agreements(shop_id, owner_id, agreement_version, accepted, accepted_at, user_agent)
  values (v_shop.id, p_user_id, p_agreement_version, true, now(), left(coalesce(p_user_agent,''),500));

  insert into public.shop_seats(shop_id, seat_number, status)
  select v_shop.id, n, 'available'
  from generate_series(1, p_total_seats) as n
  on conflict (shop_id, seat_number) do nothing;

  return jsonb_build_object(
    'success', true,
    'shop', to_jsonb(v_shop),
    'agreement', jsonb_build_object('version', p_agreement_version, 'accepted', true)
  );
end;
$function$;

-- Reserve seats and create one pending ticket per seat.
create or replace function public.reserve_shop_seats(
  p_shop_id uuid,
  p_user_id uuid,
  p_seat_numbers integer[]
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_shop public.shops%rowtype;
  v_ticket_ids uuid[] := '{}';
  v_ticket_numbers text[] := '{}';
  v_existing_seats integer[] := '{}';
  v_missing_seats integer[] := '{}';
  v_seat integer;
  v_base numeric;
  v_commission numeric;
  v_amount numeric;
  v_ticket_id uuid;
  v_ticket_number text;
  v_existing_count integer := 0;
  v_existing_seat_count integer := 0;
  v_reserved integer := 0;
  v_count integer;
begin
  if p_shop_id is null or p_user_id is null or p_seat_numbers is null then
    raise exception 'Invalid shop seat request';
  end if;
  v_count := cardinality(p_seat_numbers);
  if v_count < 1 or v_count > 50
     or (select count(distinct x) from unnest(p_seat_numbers) as x) <> v_count
     or exists (select 1 from unnest(p_seat_numbers) as x where x < 1) then
    raise exception 'Choose between 1 and 50 unique shop seats';
  end if;

  select * into v_shop from public.shops where id = p_shop_id for update;
  if not found or v_shop.status <> 'active' or v_shop.offers_paused is true
     or v_shop.platform_fee_status = 'due' then
    raise exception 'Shop sales are paused or unavailable';
  end if;
  if exists (select 1 from unnest(p_seat_numbers) as x where x > v_shop.total_seats) then
    raise exception 'One or more shop seats are outside the published inventory';
  end if;

  v_base := v_shop.contribution_amount;
  v_commission := round(v_base * coalesce(v_shop.customer_commission_rate,0) / 100, 2);
  v_amount := v_base + v_commission;
  if v_base <= 0 or v_amount <= 0 then raise exception 'Shop contribution is not configured'; end if;

  perform pg_advisory_xact_lock(hashtextextended(p_shop_id::text, 0));

  -- Release expired unpaid reservations and their stale ticket rows.
  delete from public.shop_tickets
  where shop_id = p_shop_id and status = 'reserved'
    and payment_status = 'pending'
    and reserved_until is not null and reserved_until <= now();

  delete from public.shop_participants sp
  where sp.shop_id = p_shop_id
    and not exists (
      select 1 from public.shop_tickets t
      where t.shop_id = sp.shop_id and t.user_id = sp.user_id
    );

  update public.shop_seats
  set status = 'available', reserved_by = null, reserved_at = null,
      reserved_until = null, user_id = null, updated_at = now()
  where shop_id = p_shop_id and status = 'reserved'
    and reserved_until is not null and reserved_until <= now();

  -- Make reservation requests idempotent: reuse this user's still-valid tickets.
  select
    coalesce(array_agg(id order by seat_number), '{}'::uuid[]),
    coalesce(array_agg(ticket_number order by seat_number), '{}'::text[]),
    coalesce(array_agg(seat_number order by seat_number), '{}'::integer[])
  into v_ticket_ids, v_ticket_numbers, v_existing_seats
  from public.shop_tickets
  where shop_id = p_shop_id and user_id = p_user_id
    and seat_number = any(p_seat_numbers)
    and payment_status = 'pending' and status = 'reserved'
    and reserved_until > now();

  v_existing_count := cardinality(v_existing_seats);
  if v_existing_count > 0 then
    update public.shop_seats
    set reserved_until = now() + interval '10 minutes', updated_at = now()
    where shop_id = p_shop_id and seat_number = any(v_existing_seats)
      and status = 'reserved' and reserved_by = p_user_id;
    get diagnostics v_existing_seat_count = row_count;
    if v_existing_seat_count <> v_existing_count then
      raise exception 'Your existing shop seat reservation is no longer valid';
    end if;
  end if;

  v_missing_seats := array(
    select x from unnest(p_seat_numbers) as u(x)
    where not (x = any(coalesce(v_existing_seats, '{}'::integer[])))
  );

  update public.shop_seats
  set status = 'reserved', reserved_by = p_user_id, user_id = p_user_id,
      reserved_at = now(), reserved_until = now() + interval '10 minutes', updated_at = now()
  where shop_id = p_shop_id and seat_number = any(v_missing_seats)
    and status = 'available';

  get diagnostics v_reserved = row_count;
  if v_reserved <> cardinality(v_missing_seats) then
    raise exception 'One or more shop seats are no longer available';
  end if;

  foreach v_seat in array coalesce(v_missing_seats, '{}'::integer[]) loop
    v_ticket_number := 'SHOP-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,14));
    insert into public.shop_tickets(
      shop_id, user_id, ticket_number, seat_number, base_amount, commission_amount,
      contribution_amount, payment_status, status, reserved_until
    )
    values (
      p_shop_id, p_user_id, v_ticket_number, v_seat, v_base, v_commission,
      v_amount, 'pending', 'reserved', now() + interval '10 minutes'
    )
    returning id into v_ticket_id;
    v_ticket_ids := array_append(v_ticket_ids, v_ticket_id);
    v_ticket_numbers := array_append(v_ticket_numbers, v_ticket_number);
  end loop;

  insert into public.shop_participants(shop_id, user_id, status)
  values (p_shop_id, p_user_id, 'pending_payment')
  on conflict (shop_id, user_id) do update
  set status = case
    when exists (
      select 1 from public.shop_tickets t
      where t.shop_id = p_shop_id and t.user_id = p_user_id and t.payment_status = 'verified'
    ) then 'active'
    else 'pending_payment'
  end;

  return jsonb_build_object(
    'success', true, 'ticket_ids', to_jsonb(v_ticket_ids),
    'ticket_numbers', to_jsonb(v_ticket_numbers),
    'seat_numbers', to_jsonb(p_seat_numbers),
    'amount', v_amount * v_count,
    'amount_per_seat', v_amount,
    'base_amount', v_base,
    'commission_amount', v_commission,
    'expires_at', now() + interval '10 minutes'
  );
end;
$function$;

-- Attach screenshot proof to the user's reserved shop tickets.
create or replace function public.submit_shop_payment_proof(
  p_shop_id uuid,
  p_user_id uuid,
  p_ticket_ids uuid[],
  p_payment_method text,
  p_proof_path text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_count integer;
  v_updated integer;
begin
  if p_shop_id is null or p_user_id is null or p_ticket_ids is null
     or cardinality(p_ticket_ids) < 1 or cardinality(p_ticket_ids) > 50
     or p_payment_method not in ('bank_transfer','telebirr')
     or p_proof_path is null
     or split_part(p_proof_path, '/', 1) <> p_user_id::text
     or position('/shop-payments/' || p_shop_id::text || '/' in p_proof_path) = 0 then
    raise exception 'Invalid shop payment proof submission';
  end if;

  perform id
  from public.shop_tickets
  where id = any(p_ticket_ids) and shop_id = p_shop_id and user_id = p_user_id
    and payment_status = 'pending' and status = 'reserved'
    and reserved_until > now()
  for update;
  get diagnostics v_count = row_count;

  if v_count <> cardinality(p_ticket_ids) then
    raise exception 'Shop seat reservation expired or is no longer valid';
  end if;

  update public.shop_tickets
  set payment_method = p_payment_method,
      payment_proof_path = p_proof_path,
      payment_submitted_at = now(),
      status = 'pending_payment',
      reserved_until = null
  where id = any(p_ticket_ids) and shop_id = p_shop_id and user_id = p_user_id;

  get diagnostics v_updated = row_count;
  if v_updated <> cardinality(p_ticket_ids) then raise exception 'Could not save shop payment proof'; end if;

  update public.shop_seats
  set status = 'pending_payment', reserved_until = null, updated_at = now()
  where shop_id = p_shop_id and reserved_by = p_user_id
    and seat_number in (
      select seat_number from public.shop_tickets where id = any(p_ticket_ids)
    );

  return jsonb_build_object('success', true, 'ticket_count', v_updated, 'status', 'pending_payment');
end;
$function$;

-- Admin-only verification changes tickets and seat inventory atomically.
create or replace function public.verify_shop_payment(
  p_shop_id uuid,
  p_ticket_ids uuid[],
  p_admin_id uuid,
  p_approved boolean
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_count integer;
  v_ticket record;
begin
  if p_admin_id is null or p_approved is null or not exists (
    select 1 from public.admins where user_id = p_admin_id and is_active is true
  ) then
    raise exception 'Administrator authorization required';
  end if;
  if p_shop_id is null or p_ticket_ids is null or cardinality(p_ticket_ids) < 1 then
    raise exception 'Invalid shop payment verification request';
  end if;

  perform id
  from public.shop_tickets
  where id = any(p_ticket_ids) and shop_id = p_shop_id and payment_status = 'pending'
  for update;
  get diagnostics v_count = row_count;
  if v_count <> cardinality(p_ticket_ids) then
    raise exception 'One or more shop tickets are no longer pending verification';
  end if;

  for v_ticket in
    select seat_number, user_id from public.shop_tickets
    where id = any(p_ticket_ids) and shop_id = p_shop_id
  loop
    if p_approved then
      update public.shop_tickets
      set payment_status = 'verified', status = 'active',
          verified_at = now(), verified_by = p_admin_id
      where id = any(p_ticket_ids) and shop_id = p_shop_id;
      update public.shop_seats
      set status = 'taken', user_id = v_ticket.user_id,
          reserved_by = null, reserved_until = null, updated_at = now()
      where shop_id = p_shop_id and seat_number = v_ticket.seat_number;
    else
      update public.shop_tickets
      set payment_status = 'rejected', status = 'rejected',
          verified_at = now(), verified_by = p_admin_id
      where id = any(p_ticket_ids) and shop_id = p_shop_id;
      update public.shop_seats
      set status = 'available', user_id = null,
          reserved_by = null, reserved_at = null, reserved_until = null, updated_at = now()
      where shop_id = p_shop_id and seat_number = v_ticket.seat_number;
    end if;
  end loop;

  update public.shop_participants sp
  set status = case
    when exists (
      select 1 from public.shop_tickets t
      where t.shop_id = p_shop_id and t.user_id = sp.user_id and t.payment_status = 'verified'
    ) then 'active'
    when exists (
      select 1 from public.shop_tickets t
      where t.shop_id = p_shop_id and t.user_id = sp.user_id
        and t.payment_status = 'pending' and t.status in ('reserved','pending_payment')
    ) then 'pending_payment'
    else 'rejected'
  end
  where sp.shop_id = p_shop_id
    and sp.user_id in (select distinct user_id from public.shop_tickets where id = any(p_ticket_ids));

  update public.shops
  set total_participants = (
    select count(distinct user_id) from public.shop_tickets
    where shop_id = p_shop_id and payment_status = 'verified'
  )
  where id = p_shop_id;

  return jsonb_build_object('success', true, 'status', case when p_approved then 'verified' else 'rejected' end);
end;
$function$;

-- Owner submits a screenshot for the shop platform fee; an admin must verify it.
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
begin
  select * into v_shop from public.shops where id = p_shop_id for update;
  if not found or v_shop.owner_id <> p_user_id then raise exception 'Shop owner authorization required'; end if;
  if p_payment_method not in ('bank_transfer','telebirr')
     or p_proof_path is null
     or split_part(p_proof_path, '/', 1) <> p_user_id::text
     or position('/shop-fees/' || p_shop_id::text || '/' in p_proof_path) = 0 then
    raise exception 'Invalid shop platform fee proof';
  end if;

  select * into v_ledger from public.shop_fee_ledger
  where shop_id = p_shop_id and status in ('due','rejected')
  order by created_at desc limit 1 for update;
  if not found then raise exception 'No unpaid platform fee is due'; end if;

  update public.shop_fee_ledger
  set status = 'pending', payment_method = p_payment_method,
      payment_proof_path = p_proof_path, submitted_at = now(), updated_at = now()
  where id = v_ledger.id;

  return jsonb_build_object('success', true, 'fee_id', v_ledger.id, 'status', 'pending');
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
begin
  if p_admin_id is null or p_approved is null or not exists (
    select 1 from public.admins where user_id = p_admin_id and is_active is true
  ) then raise exception 'Administrator authorization required'; end if;

  select * into v_fee from public.shop_fee_ledger where id = p_fee_id for update;
  if not found or v_fee.status <> 'pending' then raise exception 'Shop fee payment is no longer pending'; end if;

  if p_approved then
    update public.shop_fee_ledger
    set status = 'paid', verified_by = p_admin_id, verified_at = now(), updated_at = now()
    where id = p_fee_id;

    update public.shops
    set platform_fee_status = 'paid',
        platform_fee_paid = coalesce(platform_fee_paid,0) + v_fee.fee_amount,
        platform_fee_due = 0,
        platform_fee_amount = 0,
        fee_cycle_collected = 0,
        offers_paused = false,
        updated_at = now()
    where id = v_fee.shop_id;
  else
    update public.shop_fee_ledger
    set status = 'rejected', verified_by = p_admin_id, verified_at = now(), updated_at = now()
    where id = p_fee_id;
  end if;

  return jsonb_build_object('success', true, 'status', case when p_approved then 'paid' else 'rejected' end);
end;
$function$;

-- Add a due-fee ledger row when verified collections cross the fixed ETB 100,000 threshold.
create or replace function public.record_shop_collection_and_platform_fee()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_shop public.shops%rowtype;
  v_fee_cycle numeric;
  v_fee_due numeric;
begin
  if new.payment_status is distinct from 'verified' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.payment_status is not distinct from 'verified' then
    return new;
  end if;

  select * into v_shop from public.shops where id = new.shop_id for update;
  if not found then raise exception 'Shop not found for verified ticket'; end if;

  v_fee_cycle := coalesce(v_shop.fee_cycle_collected,0) + coalesce(new.contribution_amount,0);
  v_fee_due := case when v_fee_cycle >= coalesce(v_shop.platform_fee_threshold,0)
    then round(v_fee_cycle * coalesce(v_shop.platform_fee_rate,2) / 100, 2)
    else coalesce(v_shop.platform_fee_due,0) end;

  update public.shops
  set total_collected = coalesce(total_collected,0) + coalesce(new.contribution_amount,0),
      fee_cycle_collected = v_fee_cycle,
      platform_fee_due = v_fee_due,
      platform_fee_amount = case when v_fee_cycle >= platform_fee_threshold then v_fee_due else platform_fee_amount end,
      platform_fee_status = case when v_fee_cycle >= platform_fee_threshold then 'due' else platform_fee_status end,
      offers_paused = case when v_fee_cycle >= platform_fee_threshold then true else offers_paused end,
      updated_at = now()
  where id = new.shop_id;

  if v_fee_cycle >= coalesce(v_shop.platform_fee_threshold,0) then
    insert into public.shop_fee_ledger(shop_id, fee_amount, fee_rate, fee_threshold, collection_amount, status)
    select new.shop_id, v_fee_due, coalesce(v_shop.platform_fee_rate,2),
           coalesce(v_shop.platform_fee_threshold,0), v_fee_cycle, 'due'
    where not exists (
      select 1 from public.shop_fee_ledger
      where shop_id = new.shop_id and status in ('due','pending')
    )
    on conflict do nothing;

    update public.shop_fee_ledger
    set fee_amount = v_fee_due, collection_amount = v_fee_cycle, updated_at = now()
    where shop_id = new.shop_id and status = 'due';
  end if;

  return new;
end;
$function$;

-- Count each successfully verified contribution once toward the shop's 2% platform fee threshold.
-- Replace the earlier draw-migration trigger so a verified ticket is counted exactly once.
drop trigger if exists record_shop_collection_and_platform_fee_trigger on public.shop_tickets;
drop trigger if exists shop_tickets_record_collection_fee on public.shop_tickets;
drop trigger if exists shop_tickets_record_collection_fee_trigger on public.shop_tickets;
create trigger shop_tickets_record_collection_fee_trigger
after insert or update of payment_status on public.shop_tickets
for each row execute function public.record_shop_collection_and_platform_fee();

-- Trigger functions are not public RPC endpoints; only the trigger may invoke this function.
revoke all on function public.record_shop_collection_and_platform_fee() from public, anon, authenticated;

-- Public shop banners are non-sensitive marketing images; uploads remain owner-scoped.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('shop-banners', 'shop-banners', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set
  public = true,
  file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg','image/png','image/webp'];

drop policy if exists shop_banners_owner_insert on storage.objects;
create policy shop_banners_owner_insert on storage.objects
for insert to authenticated
with check (
  bucket_id = 'shop-banners'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists shop_banners_owner_update on storage.objects;
create policy shop_banners_owner_update on storage.objects
for update to authenticated
using (
  bucket_id = 'shop-banners'
  and (storage.foldername(name))[1] = (select auth.uid())::text
)
with check (
  bucket_id = 'shop-banners'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

-- Keep direct writes to shop money/seat tables server-side only.
revoke all on public.shop_tickets from anon, authenticated;
revoke all on public.shop_participants from anon, authenticated;
revoke all on public.shop_seats from anon, authenticated;
revoke all on public.shop_fee_ledger from anon, authenticated;

revoke all on function public.create_shop_with_agreement(uuid,text,text,text,text,numeric,text,text,text,text,text,numeric,integer,integer,text,numeric,date,text,text,text) from public, anon, authenticated;
revoke all on function public.reserve_shop_seats(uuid,uuid,integer[]) from public, anon, authenticated;
revoke all on function public.submit_shop_payment_proof(uuid,uuid,uuid[],text,text) from public, anon, authenticated;
revoke all on function public.verify_shop_payment(uuid,uuid[],uuid,boolean) from public, anon, authenticated;
revoke all on function public.submit_shop_fee_payment_proof(uuid,uuid,text,text) from public, anon, authenticated;
revoke all on function public.verify_shop_fee_payment(uuid,uuid,boolean) from public, anon, authenticated;

grant execute on function public.create_shop_with_agreement(uuid,text,text,text,text,numeric,text,text,text,text,text,numeric,integer,integer,text,numeric,date,text,text,text) to service_role;
grant execute on function public.reserve_shop_seats(uuid,uuid,integer[]) to service_role;
grant execute on function public.submit_shop_payment_proof(uuid,uuid,uuid[],text,text) to service_role;
grant execute on function public.verify_shop_payment(uuid,uuid[],uuid,boolean) to service_role;
grant execute on function public.submit_shop_fee_payment_proof(uuid,uuid,text,text) to service_role;
grant execute on function public.verify_shop_fee_payment(uuid,uuid,boolean) to service_role;

commit;
