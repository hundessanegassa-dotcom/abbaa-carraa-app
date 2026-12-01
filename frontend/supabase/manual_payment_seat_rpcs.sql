-- Abbaa Carraa: required atomic seat reservation and manual payment RPCs.
-- This migration is designed for the current live schemas inspected on Supabase.
-- It does not change commission rates, payment methods, or the winner-draw rules.

begin;

-- Add review metadata used by the admin review API and dashboard.
alter table public.regular_pool_participants
  add column if not exists payment_method text,
  add column if not exists verified_at timestamptz,
  add column if not exists verified_by uuid references auth.users(id);

alter table public.city_vip_participants
  add column if not exists city_id text,
  add column if not exists period_start date,
  add column if not exists payment_method text,
  add column if not exists verified_at timestamptz,
  add column if not exists verified_by uuid references auth.users(id);

alter table public.merkato_vip_participants
  add column if not exists pool_id uuid references public.merkato_vip_pools(id),
  add column if not exists payment_method text,
  add column if not exists verified_at timestamptz,
  add column if not exists verified_by uuid references auth.users(id);

alter table public.city_vip_participants
  drop constraint if exists city_vip_participants_tier_check;
alter table public.city_vip_participants
  add constraint city_vip_participants_tier_check
  check (tier = any (array['silver','gold','platinum','diamond','royal','daily','weekly','monthly']::text[]));

-- Merkato pools use daily/weekly/monthly, not City VIP's silver/gold/etc tiers.
alter table public.merkato_vip_participants
  drop constraint if exists merkato_vip_participants_tier_check;
alter table public.merkato_vip_participants
  add constraint merkato_vip_participants_tier_check
  check (tier = any (array['daily','weekly','monthly']::text[]));

create index if not exists regular_pool_participants_user_status_idx
  on public.regular_pool_participants(user_id, payment_status);
create index if not exists city_vip_participants_city_tier_status_idx
  on public.city_vip_participants(city, tier, payment_status);
create index if not exists city_vip_participants_city_id_period_idx
  on public.city_vip_participants(city_id, pool_type, payment_status);
create index if not exists merkato_vip_participants_tier_status_idx
  on public.merkato_vip_participants(tier, payment_status);
create index if not exists merkato_vip_participants_pool_id_idx
  on public.merkato_vip_participants(pool_id);

-- Idempotently provision the three Merkato VIP seat inventories.
create or replace function public.ensure_merkato_vip_seat_inventory(p_pool_id uuid)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_pool public.merkato_vip_pools%rowtype;
  v_inserted integer := 0;
  v_seat_pool_id text;
begin
  if p_pool_id is null then
    raise exception 'Merkato pool ID is required';
  end if;

  select * into v_pool
  from public.merkato_vip_pools
  where id = p_pool_id
  for update;

  if not found or v_pool.status <> 'active' then
    raise exception 'Merkato pool is not configured or active';
  end if;

  if v_pool.tier not in ('daily','weekly','monthly')
     or v_pool.total_seats is null or v_pool.total_seats < 1
     or v_pool.total_seats > 10000 then
    raise exception 'Invalid seat count for Merkato pool';
  end if;

  v_seat_pool_id := 'merkato_' || v_pool.tier || '_' || v_pool.id::text;

  insert into public.merkato_vip_seats(pool_id, seat_number, status)
  select v_seat_pool_id, n, 'available'
  from generate_series(1, v_pool.total_seats) as n
  on conflict (pool_id, seat_number) do nothing;

  get diagnostics v_inserted = row_count;
  return v_inserted;
end;
$function$;

-- Atomically reserve Regular Pool seats and create the pending participant record.
create or replace function public.reserve_regular_pool_seats(
  p_pool_id uuid,
  p_user_id uuid,
  p_seat_numbers integer[]
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_pool public.pools%rowtype;
  v_email text;
  v_full_name text;
  v_amount numeric;
  v_participant_id uuid;
  v_ticket_number text;
  v_reserved integer;
  v_seat_count integer;
begin
  if p_user_id is null or p_pool_id is null or p_seat_numbers is null then
    raise exception 'Invalid seat reservation request';
  end if;

  v_seat_count := cardinality(p_seat_numbers);
  if v_seat_count < 1 or v_seat_count > 50
     or (select count(distinct x) from unnest(p_seat_numbers) as x) <> v_seat_count
     or exists (select 1 from unnest(p_seat_numbers) as x where x < 1) then
    raise exception 'Choose between 1 and 50 unique positive seat numbers';
  end if;

  select * into v_pool
  from public.pools
  where id = p_pool_id
  for update;

  if not found or v_pool.status <> 'active'
     or coalesce(v_pool.lifecycle_status, 'active') <> 'active' then
    raise exception 'Pool is not open for seat reservations';
  end if;

  if v_pool.total_seats is null or v_pool.total_seats < 1
     or exists (select 1 from unnest(p_seat_numbers) as x where x > v_pool.total_seats) then
    raise exception 'One or more selected seats are not available';
  end if;

  select email, full_name into v_email, v_full_name
  from public.profiles where id = p_user_id;
  if not found then
    raise exception 'Participant profile was not found';
  end if;

  insert into public.pool_seats(pool_id, seat_number, status)
  select p_pool_id, n, 'available'
  from generate_series(1, v_pool.total_seats) as n
  on conflict (pool_id, seat_number) do nothing;

  update public.pool_seats
  set status = 'available',
      user_id = null,
      reserved_by = null,
      reserved_at = null,
      reserved_until = null
  where pool_id = p_pool_id
    and status = 'reserved'
    and reserved_until is not null
    and reserved_until <= now();

  update public.pool_seats
  set status = 'reserved',
      user_id = p_user_id,
      reserved_by = p_user_id,
      reserved_at = now(),
      reserved_until = now() + interval '10 minutes'
  where pool_id = p_pool_id
    and seat_number = any(p_seat_numbers)
    and (
      status = 'available'
      or (status = 'reserved' and reserved_by = p_user_id
          and (reserved_until is null or reserved_until > now()))
    );

  get diagnostics v_reserved = row_count;
  if v_reserved <> v_seat_count then
    raise exception 'One or more selected seats are no longer available';
  end if;

  v_amount := coalesce(v_pool.entry_fee, 0) * v_seat_count;
  if v_amount <= 0 then
    raise exception 'Pool entry fee is not configured';
  end if;

  v_ticket_number := 'REG-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 14));

  insert into public.regular_pool_participants(
    user_id, user_email, user_name, pool_id, pool_name, seat_numbers,
    contribution_amount, prize_amount, payment_status, ticket_number, status
  )
  values (
    p_user_id, v_email, coalesce(v_full_name, split_part(v_email, '@', 1)),
    p_pool_id, coalesce(v_pool.name, v_pool.title_en, 'Regular Pool'),
    p_seat_numbers, v_amount, v_pool.target_amount,
    'pending', v_ticket_number, 'active'
  )
  returning id into v_participant_id;

  return jsonb_build_object(
    'success', true,
    'participant_id', v_participant_id,
    'amount', v_amount,
    'seat_numbers', p_seat_numbers
  );
end;
$function$;

-- Atomically reserve Merkato VIP seats and create the participant record.
create or replace function public.reserve_merkato_vip_seats(
  p_pool_id uuid,
  p_pool_type text,
  p_user_id uuid,
  p_seat_numbers integer[]
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_pool public.merkato_vip_pools%rowtype;
  v_email text;
  v_full_name text;
  v_amount numeric;
  v_participant_id uuid;
  v_ticket_number text;
  v_reserved integer;
  v_seat_count integer;
  v_seat_pool_id text;
begin
  if p_pool_id is null or p_pool_type not in ('daily','weekly','monthly')
     or p_user_id is null or p_seat_numbers is null then
    raise exception 'Invalid Merkato VIP reservation request';
  end if;

  v_seat_count := cardinality(p_seat_numbers);
  if v_seat_count < 1 or v_seat_count > 50
     or (select count(distinct x) from unnest(p_seat_numbers) as x) <> v_seat_count
     or exists (select 1 from unnest(p_seat_numbers) as x where x < 1) then
    raise exception 'Choose between 1 and 50 unique positive seat numbers';
  end if;

  select * into v_pool
  from public.merkato_vip_pools
  where id = p_pool_id and tier = p_pool_type
  for update;

  if not found or v_pool.status <> 'active' then
    raise exception 'Merkato pool is not configured or active';
  end if;

  if v_pool.total_seats is null or v_pool.total_seats < 1
     or exists (select 1 from unnest(p_seat_numbers) as x where x > v_pool.total_seats) then
    raise exception 'One or more Merkato seats are not available';
  end if;

  perform public.ensure_merkato_vip_seat_inventory(p_pool_id);
  v_seat_pool_id := 'merkato_' || p_pool_type || '_' || p_pool_id::text;

  select email, full_name into v_email, v_full_name
  from public.profiles where id = p_user_id;
  if not found then
    raise exception 'Participant profile was not found';
  end if;

  update public.merkato_vip_seats
  set status = 'available',
      user_id = null,
      reserved_by = null,
      reserved_at = null,
      reserved_until = null
  where pool_id = v_seat_pool_id
    and status = 'reserved'
    and reserved_until is not null
    and reserved_until <= now();

  update public.merkato_vip_seats
  set status = 'reserved',
      user_id = p_user_id,
      reserved_by = p_user_id,
      reserved_at = now(),
      reserved_until = now() + interval '10 minutes',
      updated_at = now()
  where pool_id = v_seat_pool_id
    and seat_number = any(p_seat_numbers)
    and (
      status = 'available'
      or (status = 'reserved' and reserved_by = p_user_id
          and (reserved_until is null or reserved_until > now()))
    );

  get diagnostics v_reserved = row_count;
  if v_reserved <> v_seat_count then
    raise exception 'One or more Merkato seats are no longer available';
  end if;

  v_amount := v_pool.contribution_amount * v_seat_count;
  v_ticket_number := 'MRK-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 14));

  insert into public.merkato_vip_participants(
    user_id, user_email, user_name, pool_id, tier, seat_numbers,
    contribution_amount, prize_amount, payment_status, ticket_number, status
  )
  values (
    p_user_id, v_email, coalesce(v_full_name, split_part(v_email, '@', 1)),
    p_pool_id, p_pool_type, p_seat_numbers, v_amount, v_pool.prize_amount,
    'pending', v_ticket_number, 'active'
  )
  returning id into v_participant_id;

  return jsonb_build_object(
    'success', true,
    'participant_id', v_participant_id,
    'amount', v_amount,
    'seat_numbers', p_seat_numbers
  );
end;
$function$;

-- Provision City VIP seat inventory from the active city configuration.
create or replace function public.ensure_city_vip_seat_inventory(
  p_city_id text,
  p_pool_type text,
  p_period_start date
)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_config public.city_vip_config%rowtype;
  v_total_seats integer;
  v_pool_id text;
  v_inserted integer := 0;
begin
  if p_city_id is null
     or p_city_id !~ '^[a-z0-9-]{2,80}$'
     or p_pool_type not in ('daily','weekly','monthly')
     or p_period_start is null then
    raise exception 'Invalid City VIP inventory request';
  end if;

  select * into v_config
  from public.city_vip_config
  where city_id = p_city_id
  for update;

  if not found or v_config.is_active is not true then
    raise exception 'City VIP is not active for this city';
  end if;
  if (p_pool_type = 'daily' and v_config.daily_pool_enabled is not true)
     or (p_pool_type = 'weekly' and v_config.weekly_pool_enabled is not true)
     or (p_pool_type = 'monthly' and v_config.monthly_pool_enabled is not true) then
    raise exception 'This City VIP period is disabled';
  end if;

  v_total_seats := v_config.total_seats;
  if v_total_seats is null or v_total_seats < 1 or v_total_seats > 10000 then
    raise exception 'Invalid City VIP seat count';
  end if;

  v_pool_id := 'city_' || p_city_id || '_' || p_pool_type || '_' || p_period_start::text;
  insert into public.city_vip_seats(pool_id, seat_number, status)
  select v_pool_id, n, 'available'
  from generate_series(1, v_total_seats) as n
  on conflict (pool_id, seat_number) do nothing;

  get diagnostics v_inserted = row_count;
  return v_inserted;
end;
$function$;

-- Reserve City VIP seats atomically and create the participant in the selected period.
create or replace function public.reserve_city_vip_seats(
  p_city_id text,
  p_pool_type text,
  p_period_start date,
  p_user_id uuid,
  p_seat_numbers integer[]
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_config public.city_vip_config%rowtype;
  v_email text;
  v_full_name text;
  v_total_seats integer;
  v_contribution numeric;
  v_prize numeric;
  v_amount numeric;
  v_pool_id text;
  v_participant_id uuid;
  v_ticket_number text;
  v_reserved integer;
  v_seat_count integer;
begin
  if p_user_id is null or p_city_id is null or p_city_id !~ '^[a-z0-9-]{2,80}$'
     or p_pool_type not in ('daily','weekly','monthly') or p_period_start is null or p_seat_numbers is null then
    raise exception 'Invalid City VIP reservation request';
  end if;

  v_seat_count := cardinality(p_seat_numbers);
  if v_seat_count < 1 or v_seat_count > 50
     or (select count(distinct x) from unnest(p_seat_numbers) as x) <> v_seat_count
     or exists (select 1 from unnest(p_seat_numbers) as x where x < 1) then
    raise exception 'Choose between 1 and 50 unique positive City VIP seats';
  end if;

  select * into v_config
  from public.city_vip_config
  where city_id = p_city_id
  for update;

  if not found or v_config.is_active is not true then
    raise exception 'City VIP is not active for this city';
  end if;
  if (p_pool_type = 'daily' and v_config.daily_pool_enabled is not true)
     or (p_pool_type = 'weekly' and v_config.weekly_pool_enabled is not true)
     or (p_pool_type = 'monthly' and v_config.monthly_pool_enabled is not true) then
    raise exception 'This City VIP period is disabled';
  end if;

  v_total_seats := v_config.total_seats;
  v_contribution := case p_pool_type
    when 'daily' then v_config.daily_entry
    when 'weekly' then v_config.weekly_entry
    else v_config.monthly_entry
  end;
  v_prize := case p_pool_type
    when 'daily' then v_config.daily_prize
    when 'weekly' then v_config.weekly_prize
    else v_config.monthly_prize
  end;

  if v_total_seats is null or v_total_seats < 1
     or exists (select 1 from unnest(p_seat_numbers) as x where x > v_total_seats) then
    raise exception 'One or more City VIP seats are not available';
  end if;
  if v_contribution is null or v_contribution <= 0 or v_prize is null or v_prize <= 0 then
    raise exception 'City VIP entry amount or prize is not configured';
  end if;

  v_pool_id := 'city_' || p_city_id || '_' || p_pool_type || '_' || p_period_start::text;
  perform pg_advisory_xact_lock(hashtextextended(v_pool_id, 0));
  perform public.ensure_city_vip_seat_inventory(p_city_id, p_pool_type, p_period_start);

  select email, full_name into v_email, v_full_name
  from public.profiles where id = p_user_id;
  if not found then
    raise exception 'Participant profile was not found';
  end if;

  update public.city_vip_seats
  set status = 'available', user_id = null, reserved_by = null,
      reserved_at = null, reserved_until = null
  where pool_id = v_pool_id and status = 'reserved'
    and reserved_until is not null and reserved_until <= now();

  update public.city_vip_seats
  set status = 'reserved', user_id = p_user_id, reserved_by = p_user_id,
      reserved_at = now(), reserved_until = now() + interval '10 minutes'
  where pool_id = v_pool_id and seat_number = any(p_seat_numbers)
    and (
      status = 'available'
      or (status = 'reserved' and reserved_by = p_user_id
          and (reserved_until is null or reserved_until > now()))
    );

  get diagnostics v_reserved = row_count;
  if v_reserved <> v_seat_count then
    raise exception 'One or more City VIP seats are no longer available';
  end if;

  v_amount := v_contribution * v_seat_count;
  v_ticket_number := 'CITY-' || upper(p_pool_type) || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);

  insert into public.city_vip_participants(
    user_id, user_email, user_name, city, city_id, period_start, tier, pool_type,
    seat_numbers, contribution_amount, prize_amount, payment_status, ticket_number, status
  )
  values (
    p_user_id, v_email, coalesce(v_full_name, split_part(v_email, '@', 1)),
    v_config.city_name, p_city_id, p_period_start, p_pool_type, p_pool_type,
    p_seat_numbers, v_amount, v_prize, 'pending', v_ticket_number, 'active'
  )
  returning id into v_participant_id;

  return jsonb_build_object(
    'success', true,
    'participant_id', v_participant_id,
    'amount', v_amount,
    'seat_numbers', p_seat_numbers
  );
end;
$function$;

-- Validate an uploaded screenshot and move a participant into the admin-review queue.
create or replace function public.submit_manual_pool_payment_proof(
  p_program_type text,
  p_participant_id uuid,
  p_user_id uuid,
  p_payment_method text,
  p_proof_url text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_status text;
  v_pool_id uuid;
  v_seats integer[];
  v_city_id text;
  v_pool_type text;
  v_period_start date;
  v_tier text;
  v_merkato_pool_id uuid;
  v_city_pool_id text;
  v_reserved integer;
begin
  if p_user_id is null
     or p_payment_method is null
     or p_payment_method not in ('telebirr','bank_transfer')
     or p_proof_url is null
     or position('/storage/v1/object/public/payment-proofs/' || p_user_id::text || '/' in p_proof_url) = 0 then
    raise exception 'Invalid payment proof submission';
  end if;

  if p_program_type = 'regular' then
    select payment_status, pool_id, seat_numbers into v_status, v_pool_id, v_seats
    from public.regular_pool_participants
    where id = p_participant_id and user_id = p_user_id
    for update;
  elsif p_program_type = 'city' then
    select payment_status, city_id, pool_type, period_start, seat_numbers into v_status, v_city_id, v_pool_type, v_period_start, v_seats
    from public.city_vip_participants
    where id = p_participant_id and user_id = p_user_id
    for update;
  elsif p_program_type = 'merkato' then
    select payment_status, pool_id, tier, seat_numbers into v_status, v_merkato_pool_id, v_tier, v_seats
    from public.merkato_vip_participants
    where id = p_participant_id and user_id = p_user_id
    for update;
  else
    raise exception 'Invalid payment program';
  end if;

  if not found then
    raise exception 'Payment record not found for this account';
  end if;
  if v_status <> 'pending' then
    raise exception 'Only a pending payment can receive a screenshot';
  end if;
  if coalesce(cardinality(v_seats), 0) < 1 then
    raise exception 'No reserved seats were found for this participant';
  end if;

  if p_program_type = 'regular' then
    select count(*) into v_reserved
    from public.pool_seats
    where pool_id = v_pool_id
      and seat_number = any(v_seats)
      and reserved_by = p_user_id
      and status = 'reserved'
      and (reserved_until is null or reserved_until > now());
    if v_reserved <> cardinality(v_seats) then
      raise exception 'Seat reservation mismatch: please select your seats again';
    end if;
    update public.pool_seats set reserved_until = null
    where pool_id = v_pool_id and seat_number = any(v_seats) and reserved_by = p_user_id and status = 'reserved';

  elsif p_program_type = 'merkato' then
    select count(*) into v_reserved
    from public.merkato_vip_seats
    where pool_id = 'merkato_' || v_tier || '_' || v_merkato_pool_id::text
      and seat_number = any(v_seats)
      and reserved_by = p_user_id
      and status = 'reserved'
      and (reserved_until is null or reserved_until > now());
    if v_reserved <> cardinality(v_seats) then
      raise exception 'Seat reservation mismatch: please select your seats again';
    end if;
    update public.merkato_vip_seats set reserved_until = null, updated_at = now()
    where pool_id = 'merkato_' || v_tier || '_' || v_merkato_pool_id::text and seat_number = any(v_seats) and reserved_by = p_user_id and status = 'reserved';

  elsif p_program_type = 'city' then
    v_city_pool_id := 'city_' || v_city_id || '_' || v_pool_type || '_' || v_period_start::text;
    select count(*) into v_reserved
    from public.city_vip_seats
    where pool_id = v_city_pool_id
      and seat_number = any(v_seats)
      and reserved_by = p_user_id
      and status = 'reserved'
      and (reserved_until is null or reserved_until > now());
    if v_reserved <> cardinality(v_seats) then
      raise exception 'Seat reservation mismatch: please select your City VIP seats again';
    end if;
    update public.city_vip_seats set reserved_until = null
    where pool_id = v_city_pool_id and seat_number = any(v_seats)
      and reserved_by = p_user_id and status = 'reserved';
  end if;

  if p_program_type = 'regular' then
    update public.regular_pool_participants
    set payment_status = 'pending_verification',
        payment_method = p_payment_method,
        payment_proof_url = p_proof_url,
        payment_submitted_at = now()
    where id = p_participant_id and user_id = p_user_id;
  elsif p_program_type = 'city' then
    update public.city_vip_participants
    set payment_status = 'pending_verification',
        payment_method = p_payment_method,
        payment_proof_url = p_proof_url,
        payment_submitted_at = now()
    where id = p_participant_id and user_id = p_user_id;
  else
    update public.merkato_vip_participants
    set payment_status = 'pending_verification',
        payment_method = p_payment_method,
        payment_proof_url = p_proof_url,
        payment_submitted_at = now()
    where id = p_participant_id and user_id = p_user_id;
  end if;

  return jsonb_build_object('success', true, 'payment_status', 'pending_verification');
end;
$function$;

-- Administrator-only, atomic approval/rejection of manual screenshot payments.
create or replace function public.verify_manual_pool_payment(
  p_program_type text,
  p_participant_id uuid,
  p_admin_id uuid,
  p_approved boolean
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_user_id uuid;
  v_pool_id uuid;
  v_tier text;
  v_merkato_pool_id uuid;
  v_city_id text;
  v_pool_type text;
  v_period_start date;
  v_city_pool_id text;
  v_seats integer[];
  v_status text;
  v_amount numeric;
  v_updated integer;
begin
  if p_admin_id is null or not exists (
    select 1 from public.admins where user_id = p_admin_id and is_active = true
  ) then
    raise exception 'Administrator authorization required';
  end if;

  if p_program_type = 'regular' then
    select user_id, pool_id, seat_numbers, payment_status, contribution_amount
      into v_user_id, v_pool_id, v_seats, v_status, v_amount
    from public.regular_pool_participants
    where id = p_participant_id
    for update;
  elsif p_program_type = 'city' then
    select user_id, city_id, pool_type, period_start, seat_numbers, payment_status, contribution_amount
      into v_user_id, v_city_id, v_pool_type, v_period_start, v_seats, v_status, v_amount
    from public.city_vip_participants
    where id = p_participant_id
    for update;
  elsif p_program_type = 'merkato' then
    select user_id, pool_id, tier, seat_numbers, payment_status, contribution_amount
      into v_user_id, v_merkato_pool_id, v_tier, v_seats, v_status, v_amount
    from public.merkato_vip_participants
    where id = p_participant_id
    for update;
  else
    raise exception 'Invalid payment program';
  end if;

  if not found then
    raise exception 'Payment participant not found';
  end if;
  if v_status <> 'pending_verification' then
    raise exception 'Only pending payment submissions can be reviewed';
  end if;

  if p_program_type = 'regular' then
    if p_approved then
      update public.pool_seats
      set status = 'taken', user_id = v_user_id, reserved_by = null,
          reserved_until = null, reserved_at = null, updated_at = now()
      where pool_id = v_pool_id and seat_number = any(v_seats)
        and reserved_by = v_user_id and status = 'reserved';
      get diagnostics v_updated = row_count;
      if v_updated <> cardinality(v_seats) then
        raise exception 'Seat reservation mismatch: no reserved Regular Pool seats';
      end if;
    else
      update public.pool_seats
      set status = 'available', user_id = null, reserved_by = null,
          reserved_until = null, reserved_at = null, updated_at = now()
      where pool_id = v_pool_id and seat_number = any(v_seats)
        and reserved_by = v_user_id and status = 'reserved';
    end if;

    if p_approved then
      update public.pools set current_amount = coalesce(current_amount, 0) + v_amount
      where id = v_pool_id;
    end if;

    update public.regular_pool_participants
    set payment_status = case when p_approved then 'verified' else 'rejected' end,
        status = case when p_approved then 'active' else 'cancelled' end,
        verified_at = case when p_approved then now() else null end,
        verified_by = p_admin_id
    where id = p_participant_id;

  elsif p_program_type = 'merkato' then
    if p_approved then
      update public.merkato_vip_seats
      set status = 'taken', user_id = v_user_id, reserved_by = null,
          reserved_until = null, reserved_at = null, updated_at = now()
      where pool_id = 'merkato_' || v_tier || '_' || v_merkato_pool_id::text and seat_number = any(v_seats)
        and reserved_by = v_user_id and status = 'reserved';
      get diagnostics v_updated = row_count;
      if v_updated <> cardinality(v_seats) then
        raise exception 'Seat reservation mismatch: no reserved Merkato seats';
      end if;
      update public.merkato_vip_pools
      set total_collected = coalesce(total_collected, 0) + v_amount,
          total_participants = coalesce(total_participants, 0) + 1,
          updated_at = now()
      where id = v_merkato_pool_id;
    else
      update public.merkato_vip_seats
      set status = 'available', user_id = null, reserved_by = null,
          reserved_until = null, reserved_at = null, updated_at = now()
      where pool_id = 'merkato_' || v_tier || '_' || v_merkato_pool_id::text and seat_number = any(v_seats)
        and reserved_by = v_user_id and status = 'reserved';
    end if;

    update public.merkato_vip_participants
    set payment_status = case when p_approved then 'verified' else 'rejected' end,
        status = case when p_approved then 'active' else 'cancelled' end,
        verified_at = case when p_approved then now() else null end,
        verified_by = p_admin_id
    where id = p_participant_id;

  else
    v_city_pool_id := 'city_' || v_city_id || '_' || v_pool_type || '_' || v_period_start::text;
    if p_approved then
      update public.city_vip_seats
      set status = 'taken', user_id = v_user_id, reserved_by = null,
          reserved_until = null, reserved_at = null
      where pool_id = v_city_pool_id and seat_number = any(v_seats)
        and reserved_by = v_user_id and status = 'reserved';
      get diagnostics v_updated = row_count;
      if v_updated <> cardinality(v_seats) then
        raise exception 'Seat reservation mismatch: no reserved City VIP seats';
      end if;
    else
      update public.city_vip_seats
      set status = 'available', user_id = null, reserved_by = null,
          reserved_until = null, reserved_at = null
      where pool_id = v_city_pool_id and seat_number = any(v_seats)
        and reserved_by = v_user_id and status = 'reserved';
    end if;

    update public.city_vip_participants
    set payment_status = case when p_approved then 'verified' else 'rejected' end,
        status = case when p_approved then 'active' else 'cancelled' end,
        verified_at = case when p_approved then now() else null end,
        verified_by = p_admin_id
    where id = p_participant_id;
  end if;

  return jsonb_build_object('success', true, 'approved', p_approved, 'participant_id', p_participant_id);
end;
$function$;

-- These RPCs are only called by authenticated server routes using the service-role client.
revoke all on function public.ensure_merkato_vip_seat_inventory(uuid) from public, anon, authenticated;
revoke all on function public.reserve_regular_pool_seats(uuid, uuid, integer[]) from public, anon, authenticated;
revoke all on function public.reserve_merkato_vip_seats(uuid, text, uuid, integer[]) from public, anon, authenticated;
revoke all on function public.ensure_city_vip_seat_inventory(text, text, date) from public, anon, authenticated;
revoke all on function public.reserve_city_vip_seats(text, text, date, uuid, integer[]) from public, anon, authenticated;
revoke all on function public.submit_manual_pool_payment_proof(text, uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.verify_manual_pool_payment(text, uuid, uuid, boolean) from public, anon, authenticated;

grant execute on function public.ensure_merkato_vip_seat_inventory(uuid) to service_role;
grant execute on function public.reserve_regular_pool_seats(uuid, uuid, integer[]) to service_role;
grant execute on function public.reserve_merkato_vip_seats(uuid, text, uuid, integer[]) to service_role;
grant execute on function public.ensure_city_vip_seat_inventory(text, text, date) to service_role;
grant execute on function public.reserve_city_vip_seats(text, text, date, uuid, integer[]) to service_role;
grant execute on function public.submit_manual_pool_payment_proof(text, uuid, uuid, text, text) to service_role;
grant execute on function public.verify_manual_pool_payment(text, uuid, uuid, boolean) to service_role;

commit;

     or p_pool_type not in ('daily','weekly','monthly') or p_period_start is null then
    raise exception 'Invalid City VIP inventory request';
  end if;

  select * into v_config
  from public.city_vip_config
  where city_id = p_city_id
  for update;

  if not found or v_config.is_active is not true then
    raise exception 'City VIP is not active for this city';
  end if;
  if (p_pool_type = 'daily' and v_config.daily_pool_enabled is not true)
     or (p_pool_type = 'weekly' and v_config.weekly_pool_enabled is not true)
     or (p_pool_type = 'monthly' and v_config.monthly_pool_enabled is not true) then
    raise exception 'This City VIP period is disabled';
  end if;

  v_total_seats := v_config.total_seats;
  if v_total_seats is null or v_total_seats < 1 or v_total_seats > 10000 then
    raise exception 'Invalid City VIP seat count';
  end if;

  v_pool_id := 'city_' || p_city_id || '_' || p_pool_type || '_' || p_period_start::text;
  insert into public.city_vip_seats(pool_id, seat_number, status)
  select v_pool_id, n, 'available'
  from generate_series(1, v_total_seats) as n
  on conflict (pool_id, seat_number) do nothing;

  get diagnostics v_inserted = row_count;
  return v_inserted;
end;
$function$;

-- Reserve City VIP seats atomically and create the participant in the selected period.
create or replace function public.reserve_city_vip_seats(
  p_city_id text,
  p_pool_type text,
  p_period_start date,
  p_user_id uuid,
  p_seat_numbers integer[]
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_config public.city_vip_config%rowtype;
  v_email text;
  v_full_name text;
  v_total_seats integer;
  v_contribution numeric;
  v_prize numeric;
  v_amount numeric;
  v_pool_id text;
  v_participant_id uuid;
  v_ticket_number text;
  v_reserved integer;
  v_seat_count integer;
begin
  if p_user_id is null or p_city_id is null or p_city_id !~ '^[a-z0-9-]{2,80}$'
     or p_pool_type not in ('daily','weekly','monthly') or p_period_start is null or p_seat_numbers is null then
    raise exception 'Invalid City VIP reservation request';
  end if;

  v_seat_count := cardinality(p_seat_numbers);
  if v_seat_count < 1 or v_seat_count > 50
     or (select count(distinct x) from unnest(p_seat_numbers) as x) <> v_seat_count
     or exists (select 1 from unnest(p_seat_numbers) as x where x < 1) then
    raise exception 'Choose between 1 and 50 unique positive City VIP seats';
  end if;

  select * into v_config
  from public.city_vip_config
  where city_id = p_city_id
  for update;

  if not found or v_config.is_active is not true then
    raise exception 'City VIP is not active for this city';
  end if;
  if (p_pool_type = 'daily' and v_config.daily_pool_enabled is not true)
     or (p_pool_type = 'weekly' and v_config.weekly_pool_enabled is not true)
     or (p_pool_type = 'monthly' and v_config.monthly_pool_enabled is not true) then
    raise exception 'This City VIP period is disabled';
  end if;

  v_total_seats := v_config.total_seats;
  v_contribution := case p_pool_type
    when 'daily' then v_config.daily_entry
    when 'weekly' then v_config.weekly_entry
    else v_config.monthly_entry
  end;
  v_prize := case p_pool_type
    when 'daily' then v_config.daily_prize
    when 'weekly' then v_config.weekly_prize
    else v_config.monthly_prize
  end;

  if v_total_seats is null or v_total_seats < 1
     or exists (select 1 from unnest(p_seat_numbers) as x where x > v_total_seats) then
    raise exception 'One or more City VIP seats are not available';
  end if;
  if v_contribution is null or v_contribution <= 0 or v_prize is null or v_prize <= 0 then
    raise exception 'City VIP entry amount or prize is not configured';
  end if;

  v_pool_id := 'city_' || p_city_id || '_' || p_pool_type || '_' || p_period_start::text;
  perform pg_advisory_xact_lock(hashtextextended(v_pool_id, 0));
  perform public.ensure_city_vip_seat_inventory(p_city_id, p_pool_type, p_period_start);

  select email, full_name into v_email, v_full_name
  from public.profiles where id = p_user_id;
  if not found then
    raise exception 'Participant profile was not found';
  end if;

  update public.city_vip_seats
  set status = 'available', user_id = null, reserved_by = null,
      reserved_at = null, reserved_until = null
  where pool_id = v_pool_id and status = 'reserved'
    and reserved_until is not null and reserved_until <= now();

  update public.city_vip_seats
  set status = 'reserved', user_id = p_user_id, reserved_by = p_user_id,
      reserved_at = now(), reserved_until = now() + interval '10 minutes'
  where pool_id = v_pool_id and seat_number = any(p_seat_numbers)
    and (
      status = 'available'
      or (status = 'reserved' and reserved_by = p_user_id
          and (reserved_until is null or reserved_until > now()))
    );

  get diagnostics v_reserved = row_count;
  if v_reserved <> v_seat_count then
    raise exception 'One or more City VIP seats are no longer available';
  end if;

  v_amount := v_contribution * v_seat_count;
  v_ticket_number := 'CITY-' || upper(p_pool_type) || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);

  insert into public.city_vip_participants(
    user_id, user_email, user_name, city, city_id, period_start, tier, pool_type,
    seat_numbers, contribution_amount, prize_amount, payment_status, ticket_number, status
  )
  values (
    p_user_id, v_email, coalesce(v_full_name, split_part(v_email, '@', 1)),
    v_config.city_name, p_city_id, p_period_start, p_pool_type, p_pool_type,
    p_seat_numbers, v_amount, v_prize, 'pending', v_ticket_number, 'active'
  )
  returning id into v_participant_id;

  return jsonb_build_object(
    'success', true,
    'participant_id', v_participant_id,
    'amount', v_amount,
    'seat_numbers', p_seat_numbers
  );
end;
$function$;

-- Validate an uploaded screenshot and move a participant into the admin-review queue.
create or replace function public.submit_manual_pool_payment_proof(
  p_program_type text,
  p_participant_id uuid,
  p_user_id uuid,
  p_payment_method text,
  p_proof_url text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_status text;
  v_pool_id uuid;
  v_seats integer[];
  v_city_id text;
  v_pool_type text;
  v_tier text;
  v_merkato_pool_id uuid;
  v_city_pool_id text;
  v_reserved integer;
begin
  if p_user_id is null
     or p_payment_method is null
     or p_payment_method not in ('telebirr','bank_transfer')
     or p_proof_url is null
     or position('/storage/v1/object/public/payment-proofs/' || p_user_id::text || '/' in p_proof_url) = 0 then
    raise exception 'Invalid payment proof submission';
  end if;

  if p_program_type = 'regular' then
    select payment_status, pool_id, seat_numbers into v_status, v_pool_id, v_seats
    from public.regular_pool_participants
    where id = p_participant_id and user_id = p_user_id
    for update;
  elsif p_program_type = 'city' then
    select payment_status, city_id, pool_type, period_start, seat_numbers into v_status, v_city_id, v_pool_type, v_period_start, v_seats
    from public.city_vip_participants
    where id = p_participant_id and user_id = p_user_id
    for update;
  elsif p_program_type = 'merkato' then
    select payment_status, pool_id, tier, seat_numbers into v_status, v_merkato_pool_id, v_tier, v_seats
    from public.merkato_vip_participants
    where id = p_participant_id and user_id = p_user_id
    for update;
  else
    raise exception 'Invalid payment program';
  end if;

  if not found then
    raise exception 'Payment record not found for this account';
  end if;
  if v_status <> 'pending' then
    raise exception 'Only a pending payment can receive a screenshot';
  end if;
  if coalesce(cardinality(v_seats), 0) < 1 then
    raise exception 'No reserved seats were found for this participant';
  end if;

  if p_program_type = 'regular' then
    select count(*) into v_reserved
    from public.pool_seats
    where pool_id = v_pool_id
      and seat_number = any(v_seats)
      and reserved_by = p_user_id
      and status = 'reserved'
      and (reserved_until is null or reserved_until > now());
    if v_reserved <> cardinality(v_seats) then
      raise exception 'Seat reservation mismatch: please select your seats again';
    end if;
    update public.pool_seats set reserved_until = null
    where pool_id = v_pool_id and seat_number = any(v_seats) and reserved_by = p_user_id and status = 'reserved';

  elsif p_program_type = 'merkato' then
    select count(*) into v_reserved
    from public.merkato_vip_seats
    where pool_id = 'merkato_' || v_tier || '_' || v_merkato_pool_id::text
      and seat_number = any(v_seats)
      and reserved_by = p_user_id
      and status = 'reserved'
      and (reserved_until is null or reserved_until > now());
    if v_reserved <> cardinality(v_seats) then
      raise exception 'Seat reservation mismatch: please select your seats again';
    end if;
    update public.merkato_vip_seats set reserved_until = null, updated_at = now()
    where pool_id = 'merkato_' || v_tier || '_' || v_merkato_pool_id::text and seat_number = any(v_seats) and reserved_by = p_user_id and status = 'reserved';

  elsif p_program_type = 'city' then
    v_city_pool_id := 'city_' || v_city_id || '_' || v_pool_type || '_' || v_period_start::text;
    select count(*) into v_reserved
    from public.city_vip_seats
    where pool_id = v_city_pool_id
      and seat_number = any(v_seats)
      and reserved_by = p_user_id
      and status = 'reserved'
      and (reserved_until is null or reserved_until > now());
    if v_reserved <> cardinality(v_seats) then
      raise exception 'Seat reservation mismatch: please select your City VIP seats again';
    end if;
    update public.city_vip_seats set reserved_until = null
    where pool_id = v_city_pool_id and seat_number = any(v_seats)
      and reserved_by = p_user_id and status = 'reserved';
  end if;

  if p_program_type = 'regular' then
    update public.regular_pool_participants
    set payment_status = 'pending_verification',
        payment_method = p_payment_method,
        payment_proof_url = p_proof_url,
        payment_submitted_at = now()
    where id = p_participant_id and user_id = p_user_id;
  elsif p_program_type = 'city' then
    update public.city_vip_participants
    set payment_status = 'pending_verification',
        payment_method = p_payment_method,
        payment_proof_url = p_proof_url,
        payment_submitted_at = now()
    where id = p_participant_id and user_id = p_user_id;
  else
    update public.merkato_vip_participants
    set payment_status = 'pending_verification',
        payment_method = p_payment_method,
        payment_proof_url = p_proof_url,
        payment_submitted_at = now()
    where id = p_participant_id and user_id = p_user_id;
  end if;

  return jsonb_build_object('success', true, 'payment_status', 'pending_verification');
end;
$function$;

-- Administrator-only, atomic approval/rejection of manual screenshot payments.
create or replace function public.verify_manual_pool_payment(
  p_program_type text,
  p_participant_id uuid,
  p_admin_id uuid,
  p_approved boolean
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_user_id uuid;
  v_pool_id uuid;
  v_tier text;
  v_merkato_pool_id uuid;
  v_city_id text;
  v_pool_type text;
  v_period_start date;
  v_city_pool_id text;
  v_seats integer[];
  v_status text;
  v_amount numeric;
  v_updated integer;
begin
  if p_admin_id is null or not exists (
    select 1 from public.admins where user_id = p_admin_id and is_active = true
  ) then
    raise exception 'Administrator authorization required';
  end if;

  if p_program_type = 'regular' then
    select user_id, pool_id, seat_numbers, payment_status, contribution_amount
      into v_user_id, v_pool_id, v_seats, v_status, v_amount
    from public.regular_pool_participants
    where id = p_participant_id
    for update;
  elsif p_program_type = 'city' then
    select user_id, city_id, pool_type, period_start, seat_numbers, payment_status, contribution_amount
      into v_user_id, v_city_id, v_pool_type, v_period_start, v_seats, v_status, v_amount
    from public.city_vip_participants
    where id = p_participant_id
    for update;
  elsif p_program_type = 'merkato' then
    select user_id, pool_id, tier, seat_numbers, payment_status, contribution_amount
      into v_user_id, v_merkato_pool_id, v_tier, v_seats, v_status, v_amount
    from public.merkato_vip_participants
    where id = p_participant_id
    for update;
  else
    raise exception 'Invalid payment program';
  end if;

  if not found then
    raise exception 'Payment participant not found';
  end if;
  if v_status <> 'pending_verification' then
    raise exception 'Only pending payment submissions can be reviewed';
  end if;

  if p_program_type = 'regular' then
    if p_approved then
      update public.pool_seats
      set status = 'taken', user_id = v_user_id, reserved_by = null,
          reserved_until = null, reserved_at = null, updated_at = now()
      where pool_id = v_pool_id and seat_number = any(v_seats)
        and reserved_by = v_user_id and status = 'reserved';
      get diagnostics v_updated = row_count;
      if v_updated <> cardinality(v_seats) then
        raise exception 'Seat reservation mismatch: no reserved Regular Pool seats';
      end if;
    else
      update public.pool_seats
      set status = 'available', user_id = null, reserved_by = null,
          reserved_until = null, reserved_at = null, updated_at = now()
      where pool_id = v_pool_id and seat_number = any(v_seats)
        and reserved_by = v_user_id and status = 'reserved';
    end if;

    if p_approved then
      update public.pools set current_amount = coalesce(current_amount, 0) + v_amount
      where id = v_pool_id;
    end if;

    update public.regular_pool_participants
    set payment_status = case when p_approved then 'verified' else 'rejected' end,
        status = case when p_approved then 'active' else 'cancelled' end,
        verified_at = case when p_approved then now() else null end,
        verified_by = p_admin_id
    where id = p_participant_id;

  elsif p_program_type = 'merkato' then
    if p_approved then
      update public.merkato_vip_seats
      set status = 'taken', user_id = v_user_id, reserved_by = null,
          reserved_until = null, reserved_at = null, updated_at = now()
      where pool_id = 'merkato_' || v_tier || '_' || v_merkato_pool_id::text and seat_number = any(v_seats)
        and reserved_by = v_user_id and status = 'reserved';
      get diagnostics v_updated = row_count;
      if v_updated <> cardinality(v_seats) then
        raise exception 'Seat reservation mismatch: no reserved Merkato seats';
      end if;
      update public.merkato_vip_pools
      set total_collected = coalesce(total_collected, 0) + v_amount,
          total_participants = coalesce(total_participants, 0) + 1,
          updated_at = now()
      where id = v_merkato_pool_id;
    else
      update public.merkato_vip_seats
      set status = 'available', user_id = null, reserved_by = null,
          reserved_until = null, reserved_at = null, updated_at = now()
      where pool_id = 'merkato_' || v_tier || '_' || v_merkato_pool_id::text and seat_number = any(v_seats)
        and reserved_by = v_user_id and status = 'reserved';
    end if;

    update public.merkato_vip_participants
    set payment_status = case when p_approved then 'verified' else 'rejected' end,
        status = case when p_approved then 'active' else 'cancelled' end,
        verified_at = case when p_approved then now() else null end,
        verified_by = p_admin_id
    where id = p_participant_id;

  else
    v_city_pool_id := 'city_' || v_city_id || '_' || v_pool_type || '_' || v_period_start::text;
    if p_approved then
      update public.city_vip_seats
      set status = 'taken', user_id = v_user_id, reserved_by = null,
          reserved_until = null, reserved_at = null
      where pool_id = v_city_pool_id and seat_number = any(v_seats)
        and reserved_by = v_user_id and status = 'reserved';
      get diagnostics v_updated = row_count;
      if v_updated <> cardinality(v_seats) then
        raise exception 'Seat reservation mismatch: no reserved City VIP seats';
      end if;
    else
      update public.city_vip_seats
      set status = 'available', user_id = null, reserved_by = null,
          reserved_until = null, reserved_at = null
      where pool_id = v_city_pool_id and seat_number = any(v_seats)
        and reserved_by = v_user_id and status = 'reserved';
    end if;

    update public.city_vip_participants
    set payment_status = case when p_approved then 'verified' else 'rejected' end,
        status = case when p_approved then 'active' else 'cancelled' end,
        verified_at = case when p_approved then now() else null end,
        verified_by = p_admin_id
    where id = p_participant_id;
  end if;

  return jsonb_build_object('success', true, 'approved', p_approved, 'participant_id', p_participant_id);
end;
$function$;

-- These RPCs are only called by authenticated server routes using the service-role client.
revoke all on function public.ensure_merkato_vip_seat_inventory(uuid) from public, anon, authenticated;
revoke all on function public.reserve_regular_pool_seats(uuid, uuid, integer[]) from public, anon, authenticated;
revoke all on function public.reserve_merkato_vip_seats(uuid, text, uuid, integer[]) from public, anon, authenticated;
revoke all on function public.ensure_city_vip_seat_inventory(text, text, date) from public, anon, authenticated;
revoke all on function public.reserve_city_vip_seats(text, text, date, uuid, integer[]) from public, anon, authenticated;
revoke all on function public.submit_manual_pool_payment_proof(text, uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.verify_manual_pool_payment(text, uuid, uuid, boolean) from public, anon, authenticated;

grant execute on function public.ensure_merkato_vip_seat_inventory(uuid) to service_role;
grant execute on function public.reserve_regular_pool_seats(uuid, uuid, integer[]) to service_role;
grant execute on function public.reserve_merkato_vip_seats(uuid, text, uuid, integer[]) to service_role;
grant execute on function public.ensure_city_vip_seat_inventory(text, text, date) to service_role;
grant execute on function public.reserve_city_vip_seats(text, text, date, uuid, integer[]) to service_role;
grant execute on function public.submit_manual_pool_payment_proof(text, uuid, uuid, text, text) to service_role;
grant execute on function public.verify_manual_pool_payment(text, uuid, uuid, boolean) to service_role;

commit;

     or p_pool_type not in ('daily','weekly','monthly') or p_period_start is null then
    raise exception 'Invalid City VIP inventory request';
  end if;

  select * into v_config
  from public.city_vip_config
  where city_id = p_city_id
  for update;

  if not found or v_config.is_active is not true then
    raise exception 'City VIP is not active for this city';
  end if;
  if (p_pool_type = 'daily' and v_config.daily_pool_enabled is not true)
     or (p_pool_type = 'weekly' and v_config.weekly_pool_enabled is not true)
     or (p_pool_type = 'monthly' and v_config.monthly_pool_enabled is not true) then
    raise exception 'This City VIP period is disabled';
  end if;

  v_total_seats := v_config.total_seats;
  if v_total_seats is null or v_total_seats < 1 or v_total_seats > 10000 then
    raise exception 'Invalid City VIP seat count';
  end if;

  v_pool_id := 'city_' || p_city_id || '_' || p_pool_type || '_' || p_period_start::text;
  insert into public.city_vip_seats(pool_id, seat_number, status)
  select v_pool_id, n, 'available'
  from generate_series(1, v_total_seats) as n
  on conflict (pool_id, seat_number) do nothing;

  get diagnostics v_inserted = row_count;
  return v_inserted;
end;
$function$;

-- Reserve City VIP seats atomically and create the participant in the selected period.
create or replace function public.reserve_city_vip_seats(
  p_city_id text,
  p_pool_type text,
  p_period_start date,
  p_user_id uuid,
  p_seat_numbers integer[]
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_config public.city_vip_config%rowtype;
  v_email text;
  v_full_name text;
  v_total_seats integer;
  v_contribution numeric;
  v_prize numeric;
  v_amount numeric;
  v_pool_id text;
  v_participant_id uuid;
  v_ticket_number text;
  v_reserved integer;
  v_seat_count integer;
begin
  if p_user_id is null or p_city_id is null or p_city_id !~ '^[a-z0-9-]{2,80}$'
     or p_pool_type not in ('daily','weekly','monthly') or p_period_start is null or p_seat_numbers is null then
    raise exception 'Invalid City VIP reservation request';
  end if;

  v_seat_count := cardinality(p_seat_numbers);
  if v_seat_count < 1 or v_seat_count > 50
     or (select count(distinct x) from unnest(p_seat_numbers) as x) <> v_seat_count
     or exists (select 1 from unnest(p_seat_numbers) as x where x < 1) then
    raise exception 'Choose between 1 and 50 unique positive City VIP seats';
  end if;

  select * into v_config
  from public.city_vip_config
  where city_id = p_city_id
  for update;

  if not found or v_config.is_active is not true then
    raise exception 'City VIP is not active for this city';
  end if;
  if (p_pool_type = 'daily' and v_config.daily_pool_enabled is not true)
     or (p_pool_type = 'weekly' and v_config.weekly_pool_enabled is not true)
     or (p_pool_type = 'monthly' and v_config.monthly_pool_enabled is not true) then
    raise exception 'This City VIP period is disabled';
  end if;

  v_total_seats := v_config.total_seats;
  v_contribution := case p_pool_type
    when 'daily' then v_config.daily_entry
    when 'weekly' then v_config.weekly_entry
    else v_config.monthly_entry
  end;
  v_prize := case p_pool_type
    when 'daily' then v_config.daily_prize
    when 'weekly' then v_config.weekly_prize
    else v_config.monthly_prize
  end;

  if v_total_seats is null or v_total_seats < 1
     or exists (select 1 from unnest(p_seat_numbers) as x where x > v_total_seats) then
    raise exception 'One or more City VIP seats are not available';
  end if;
  if v_contribution is null or v_contribution <= 0 or v_prize is null or v_prize <= 0 then
    raise exception 'City VIP entry amount or prize is not configured';
  end if;

  v_pool_id := 'city_' || p_city_id || '_' || p_pool_type || '_' || p_period_start::text;
  perform pg_advisory_xact_lock(hashtextextended(v_pool_id, 0));
  perform public.ensure_city_vip_seat_inventory(p_city_id, p_pool_type, p_period_start);

  select email, full_name into v_email, v_full_name
  from public.profiles where id = p_user_id;
  if not found then
    raise exception 'Participant profile was not found';
  end if;

  update public.city_vip_seats
  set status = 'available', user_id = null, reserved_by = null,
      reserved_at = null, reserved_until = null
  where pool_id = v_pool_id and status = 'reserved'
    and reserved_until is not null and reserved_until <= now();

  update public.city_vip_seats
  set status = 'reserved', user_id = p_user_id, reserved_by = p_user_id,
      reserved_at = now(), reserved_until = now() + interval '10 minutes'
  where pool_id = v_pool_id and seat_number = any(p_seat_numbers)
    and (
      status = 'available'
      or (status = 'reserved' and reserved_by = p_user_id
          and (reserved_until is null or reserved_until > now()))
    );

  get diagnostics v_reserved = row_count;
  if v_reserved <> v_seat_count then
    raise exception 'One or more City VIP seats are no longer available';
  end if;

  v_amount := v_contribution * v_seat_count;
  v_ticket_number := 'CITY-' || upper(p_pool_type) || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);

  insert into public.city_vip_participants(
    user_id, user_email, user_name, city, city_id, period_start, tier, pool_type,
    seat_numbers, contribution_amount, prize_amount, payment_status, ticket_number, status
  )
  values (
    p_user_id, v_email, coalesce(v_full_name, split_part(v_email, '@', 1)),
    v_config.city_name, p_city_id, p_period_start, p_pool_type, p_pool_type,
    p_seat_numbers, v_amount, v_prize, 'pending', v_ticket_number, 'active'
  )
  returning id into v_participant_id;

  return jsonb_build_object(
    'success', true,
    'participant_id', v_participant_id,
    'amount', v_amount,
    'seat_numbers', p_seat_numbers
  );
end;
$function$;

-- Validate an uploaded screenshot and move a participant into the admin-review queue.
create or replace function public.submit_manual_pool_payment_proof(
  p_program_type text,
  p_participant_id uuid,
  p_user_id uuid,
  p_payment_method text,
  p_proof_url text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_status text;
  v_pool_id uuid;
  v_seats integer[];
  v_city_id text;
  v_pool_type text;
  v_tier text;
  v_merkato_pool_id uuid;
  v_city_pool_id text;
  v_reserved integer;
begin
  if p_user_id is null
     or p_payment_method is null
     or p_payment_method not in ('telebirr','bank_transfer')
     or p_proof_url is null
     or position('/storage/v1/object/public/payment-proofs/' || p_user_id::text || '/' in p_proof_url) = 0 then
    raise exception 'Invalid payment proof submission';
  end if;

  if p_program_type = 'regular' then
    select payment_status, pool_id, seat_numbers into v_status, v_pool_id, v_seats
    from public.regular_pool_participants
    where id = p_participant_id and user_id = p_user_id
    for update;
  elsif p_program_type = 'city' then
    select payment_status, city_id, pool_type, period_start, seat_numbers into v_status, v_city_id, v_pool_type, v_period_start, v_seats
    from public.city_vip_participants
    where id = p_participant_id and user_id = p_user_id
    for update;
  elsif p_program_type = 'merkato' then
    select payment_status, pool_id, tier, seat_numbers into v_status, v_merkato_pool_id, v_tier, v_seats
    from public.merkato_vip_participants
    where id = p_participant_id and user_id = p_user_id
    for update;
  else
    raise exception 'Invalid payment program';
  end if;

  if not found then
    raise exception 'Payment record not found for this account';
  end if;
  if v_status <> 'pending' then
    raise exception 'Only a pending payment can receive a screenshot';
  end if;
  if coalesce(cardinality(v_seats), 0) < 1 then
    raise exception 'No reserved seats were found for this participant';
  end if;

  if p_program_type = 'regular' then
    select count(*) into v_reserved
    from public.pool_seats
    where pool_id = v_pool_id
      and seat_number = any(v_seats)
      and reserved_by = p_user_id
      and status = 'reserved'
      and (reserved_until is null or reserved_until > now());
    if v_reserved <> cardinality(v_seats) then
      raise exception 'Seat reservation mismatch: please select your seats again';
    end if;
    update public.pool_seats set reserved_until = null
    where pool_id = v_pool_id and seat_number = any(v_seats) and reserved_by = p_user_id and status = 'reserved';

  elsif p_program_type = 'merkato' then
    select count(*) into v_reserved
    from public.merkato_vip_seats
    where pool_id = 'merkato_' || v_tier || '_' || v_merkato_pool_id::text
      and seat_number = any(v_seats)
      and reserved_by = p_user_id
      and status = 'reserved'
      and (reserved_until is null or reserved_until > now());
    if v_reserved <> cardinality(v_seats) then
      raise exception 'Seat reservation mismatch: please select your seats again';
    end if;
    update public.merkato_vip_seats set reserved_until = null, updated_at = now()
    where pool_id = 'merkato_' || v_tier || '_' || v_merkato_pool_id::text and seat_number = any(v_seats) and reserved_by = p_user_id and status = 'reserved';

  elsif p_program_type = 'city' then
    v_city_pool_id := 'city_' || v_city_id || '_' || v_pool_type || '_' || v_period_start::text;
    select count(*) into v_reserved
    from public.city_vip_seats
    where pool_id = v_city_pool_id
      and seat_number = any(v_seats)
      and reserved_by = p_user_id
      and status = 'reserved'
      and (reserved_until is null or reserved_until > now());
    if v_reserved <> cardinality(v_seats) then
      raise exception 'Seat reservation mismatch: please select your City VIP seats again';
    end if;
    update public.city_vip_seats set reserved_until = null
    where pool_id = v_city_pool_id and seat_number = any(v_seats)
      and reserved_by = p_user_id and status = 'reserved';
  end if;

  if p_program_type = 'regular' then
    update public.regular_pool_participants
    set payment_status = 'pending_verification',
        payment_method = p_payment_method,
        payment_proof_url = p_proof_url,
        payment_submitted_at = now()
    where id = p_participant_id and user_id = p_user_id;
  elsif p_program_type = 'city' then
    update public.city_vip_participants
    set payment_status = 'pending_verification',
        payment_method = p_payment_method,
        payment_proof_url = p_proof_url,
        payment_submitted_at = now()
    where id = p_participant_id and user_id = p_user_id;
  else
    update public.merkato_vip_participants
    set payment_status = 'pending_verification',
        payment_method = p_payment_method,
        payment_proof_url = p_proof_url,
        payment_submitted_at = now()
    where id = p_participant_id and user_id = p_user_id;
  end if;

  return jsonb_build_object('success', true, 'payment_status', 'pending_verification');
end;
$function$;

-- Administrator-only, atomic approval/rejection of manual screenshot payments.
create or replace function public.verify_manual_pool_payment(
  p_program_type text,
  p_participant_id uuid,
  p_admin_id uuid,
  p_approved boolean
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_user_id uuid;
  v_pool_id uuid;
  v_tier text;
  v_merkato_pool_id uuid;
  v_city_id text;
  v_pool_type text;
  v_period_start date;
  v_city_pool_id text;
  v_seats integer[];
  v_status text;
  v_amount numeric;
  v_updated integer;
begin
  if p_admin_id is null or not exists (
    select 1 from public.admins where user_id = p_admin_id and is_active = true
  ) then
    raise exception 'Administrator authorization required';
  end if;

  if p_program_type = 'regular' then
    select user_id, pool_id, seat_numbers, payment_status, contribution_amount
      into v_user_id, v_pool_id, v_seats, v_status, v_amount
    from public.regular_pool_participants
    where id = p_participant_id
    for update;
  elsif p_program_type = 'city' then
    select user_id, city_id, pool_type, period_start, seat_numbers, payment_status, contribution_amount
      into v_user_id, v_city_id, v_pool_type, v_period_start, v_seats, v_status, v_amount
    from public.city_vip_participants
    where id = p_participant_id
    for update;
  elsif p_program_type = 'merkato' then
    select user_id, pool_id, tier, seat_numbers, payment_status, contribution_amount
      into v_user_id, v_merkato_pool_id, v_tier, v_seats, v_status, v_amount
    from public.merkato_vip_participants
    where id = p_participant_id
    for update;
  else
    raise exception 'Invalid payment program';
  end if;

  if not found then
    raise exception 'Payment participant not found';
  end if;
  if v_status <> 'pending_verification' then
    raise exception 'Only pending payment submissions can be reviewed';
  end if;

  if p_program_type = 'regular' then
    if p_approved then
      update public.pool_seats
      set status = 'taken', user_id = v_user_id, reserved_by = null,
          reserved_until = null, reserved_at = null, updated_at = now()
      where pool_id = v_pool_id and seat_number = any(v_seats)
        and reserved_by = v_user_id and status = 'reserved';
      get diagnostics v_updated = row_count;
      if v_updated <> cardinality(v_seats) then
        raise exception 'Seat reservation mismatch: no reserved Regular Pool seats';
      end if;
    else
      update public.pool_seats
      set status = 'available', user_id = null, reserved_by = null,
          reserved_until = null, reserved_at = null, updated_at = now()
      where pool_id = v_pool_id and seat_number = any(v_seats)
        and reserved_by = v_user_id and status = 'reserved';
    end if;

    if p_approved then
      update public.pools set current_amount = coalesce(current_amount, 0) + v_amount
      where id = v_pool_id;
    end if;

    update public.regular_pool_participants
    set payment_status = case when p_approved then 'verified' else 'rejected' end,
        status = case when p_approved then 'active' else 'cancelled' end,
        verified_at = case when p_approved then now() else null end,
        verified_by = p_admin_id
    where id = p_participant_id;

  elsif p_program_type = 'merkato' then
    if p_approved then
      update public.merkato_vip_seats
      set status = 'taken', user_id = v_user_id, reserved_by = null,
          reserved_until = null, reserved_at = null, updated_at = now()
      where pool_id = 'merkato_' || v_tier || '_' || v_merkato_pool_id::text and seat_number = any(v_seats)
        and reserved_by = v_user_id and status = 'reserved';
      get diagnostics v_updated = row_count;
      if v_updated <> cardinality(v_seats) then
        raise exception 'Seat reservation mismatch: no reserved Merkato seats';
      end if;
      update public.merkato_vip_pools
      set total_collected = coalesce(total_collected, 0) + v_amount,
          total_participants = coalesce(total_participants, 0) + 1,
          updated_at = now()
      where id = v_merkato_pool_id;
    else
      update public.merkato_vip_seats
      set status = 'available', user_id = null, reserved_by = null,
          reserved_until = null, reserved_at = null, updated_at = now()
      where pool_id = 'merkato_' || v_tier || '_' || v_merkato_pool_id::text and seat_number = any(v_seats)
        and reserved_by = v_user_id and status = 'reserved';
    end if;

    update public.merkato_vip_participants
    set payment_status = case when p_approved then 'verified' else 'rejected' end,
        status = case when p_approved then 'active' else 'cancelled' end,
        verified_at = case when p_approved then now() else null end,
        verified_by = p_admin_id
    where id = p_participant_id;

  else
    v_city_pool_id := 'city_' || v_city_id || '_' || v_pool_type || '_' || v_period_start::text;
    if p_approved then
      update public.city_vip_seats
      set status = 'taken', user_id = v_user_id, reserved_by = null,
          reserved_until = null, reserved_at = null
      where pool_id = v_city_pool_id and seat_number = any(v_seats)
        and reserved_by = v_user_id and status = 'reserved';
      get diagnostics v_updated = row_count;
      if v_updated <> cardinality(v_seats) then
        raise exception 'Seat reservation mismatch: no reserved City VIP seats';
      end if;
    else
      update public.city_vip_seats
      set status = 'available', user_id = null, reserved_by = null,
          reserved_until = null, reserved_at = null
      where pool_id = v_city_pool_id and seat_number = any(v_seats)
        and reserved_by = v_user_id and status = 'reserved';
    end if;

    update public.city_vip_participants
    set payment_status = case when p_approved then 'verified' else 'rejected' end,
        status = case when p_approved then 'active' else 'cancelled' end,
        verified_at = case when p_approved then now() else null end,
        verified_by = p_admin_id
    where id = p_participant_id;
  end if;

  return jsonb_build_object('success', true, 'approved', p_approved, 'participant_id', p_participant_id);
end;
$function$;

-- These RPCs are only called by authenticated server routes using the service-role client.
revoke all on function public.ensure_merkato_vip_seat_inventory(uuid) from public, anon, authenticated;
revoke all on function public.reserve_regular_pool_seats(uuid, uuid, integer[]) from public, anon, authenticated;
revoke all on function public.reserve_merkato_vip_seats(uuid, text, uuid, integer[]) from public, anon, authenticated;
revoke all on function public.ensure_city_vip_seat_inventory(text, text, date) from public, anon, authenticated;
revoke all on function public.reserve_city_vip_seats(text, text, date, uuid, integer[]) from public, anon, authenticated;
revoke all on function public.submit_manual_pool_payment_proof(text, uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.verify_manual_pool_payment(text, uuid, uuid, boolean) from public, anon, authenticated;

grant execute on function public.ensure_merkato_vip_seat_inventory(uuid) to service_role;
grant execute on function public.reserve_regular_pool_seats(uuid, uuid, integer[]) to service_role;
grant execute on function public.reserve_merkato_vip_seats(uuid, text, uuid, integer[]) to service_role;
grant execute on function public.ensure_city_vip_seat_inventory(text, text, date) to service_role;
grant execute on function public.reserve_city_vip_seats(text, text, date, uuid, integer[]) to service_role;
grant execute on function public.submit_manual_pool_payment_proof(text, uuid, uuid, text, text) to service_role;
grant execute on function public.verify_manual_pool_payment(text, uuid, uuid, boolean) to service_role;

commit;

     or p_pool_type not in ('daily','weekly','monthly') or p_period_start is null then
    raise exception 'Invalid City VIP inventory request';
  end if;

  select * into v_config
  from public.city_vip_config
  where city_id = p_city_id
  for update;

  if not found or v_config.is_active is not true then
    raise exception 'City VIP is not active for this city';
  end if;
  if (p_pool_type = 'daily' and v_config.daily_pool_enabled is not true)
     or (p_pool_type = 'weekly' and v_config.weekly_pool_enabled is not true)
     or (p_pool_type = 'monthly' and v_config.monthly_pool_enabled is not true) then
    raise exception 'This City VIP period is disabled';
  end if;

  v_total_seats := v_config.total_seats;
  if v_total_seats is null or v_total_seats < 1 or v_total_seats > 10000 then
    raise exception 'Invalid City VIP seat count';
  end if;

  v_pool_id := 'city_' || p_city_id || '_' || p_pool_type || '_' || p_period_start::text;
  insert into public.city_vip_seats(pool_id, seat_number, status)
  select v_pool_id, n, 'available'
  from generate_series(1, v_total_seats) as n
  on conflict (pool_id, seat_number) do nothing;

  get diagnostics v_inserted = row_count;
  return v_inserted;
end;
$function$;

-- Reserve City VIP seats atomically and create the participant in the selected period.
create or replace function public.reserve_city_vip_seats(
  p_city_id text,
  p_pool_type text,
  p_period_start date,
  p_user_id uuid,
  p_seat_numbers integer[]
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_config public.city_vip_config%rowtype;
  v_email text;
  v_full_name text;
  v_total_seats integer;
  v_contribution numeric;
  v_prize numeric;
  v_amount numeric;
  v_pool_id text;
  v_participant_id uuid;
  v_ticket_number text;
  v_reserved integer;
  v_seat_count integer;
begin
  if p_user_id is null or p_city_id is null or p_city_id !~ '^[a-z0-9-]{2,80}$'
     or p_pool_type not in ('daily','weekly','monthly') or p_period_start is null or p_seat_numbers is null then
    raise exception 'Invalid City VIP reservation request';
  end if;

  v_seat_count := cardinality(p_seat_numbers);
  if v_seat_count < 1 or v_seat_count > 50
     or (select count(distinct x) from unnest(p_seat_numbers) as x) <> v_seat_count
     or exists (select 1 from unnest(p_seat_numbers) as x where x < 1) then
    raise exception 'Choose between 1 and 50 unique positive City VIP seats';
  end if;

  select * into v_config
  from public.city_vip_config
  where city_id = p_city_id
  for update;

  if not found or v_config.is_active is not true then
    raise exception 'City VIP is not active for this city';
  end if;
  if (p_pool_type = 'daily' and v_config.daily_pool_enabled is not true)
     or (p_pool_type = 'weekly' and v_config.weekly_pool_enabled is not true)
     or (p_pool_type = 'monthly' and v_config.monthly_pool_enabled is not true) then
    raise exception 'This City VIP period is disabled';
  end if;

  v_total_seats := v_config.total_seats;
  v_contribution := case p_pool_type
    when 'daily' then v_config.daily_entry
    when 'weekly' then v_config.weekly_entry
    else v_config.monthly_entry
  end;
  v_prize := case p_pool_type
    when 'daily' then v_config.daily_prize
    when 'weekly' then v_config.weekly_prize
    else v_config.monthly_prize
  end;

  if v_total_seats is null or v_total_seats < 1
     or exists (select 1 from unnest(p_seat_numbers) as x where x > v_total_seats) then
    raise exception 'One or more City VIP seats are not available';
  end if;
  if v_contribution is null or v_contribution <= 0 or v_prize is null or v_prize <= 0 then
    raise exception 'City VIP entry amount or prize is not configured';
  end if;

  v_pool_id := 'city_' || p_city_id || '_' || p_pool_type || '_' || p_period_start::text;
  perform pg_advisory_xact_lock(hashtextextended(v_pool_id, 0));
  perform public.ensure_city_vip_seat_inventory(p_city_id, p_pool_type, p_period_start);

  select email, full_name into v_email, v_full_name
  from public.profiles where id = p_user_id;
  if not found then
    raise exception 'Participant profile was not found';
  end if;

  update public.city_vip_seats
  set status = 'available', user_id = null, reserved_by = null,
      reserved_at = null, reserved_until = null
  where pool_id = v_pool_id and status = 'reserved'
    and reserved_until is not null and reserved_until <= now();

  update public.city_vip_seats
  set status = 'reserved', user_id = p_user_id, reserved_by = p_user_id,
      reserved_at = now(), reserved_until = now() + interval '10 minutes'
  where pool_id = v_pool_id and seat_number = any(p_seat_numbers)
    and (
      status = 'available'
      or (status = 'reserved' and reserved_by = p_user_id
          and (reserved_until is null or reserved_until > now()))
    );

  get diagnostics v_reserved = row_count;
  if v_reserved <> v_seat_count then
    raise exception 'One or more City VIP seats are no longer available';
  end if;

  v_amount := v_contribution * v_seat_count;
  v_ticket_number := 'CITY-' || upper(p_pool_type) || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);

  insert into public.city_vip_participants(
    user_id, user_email, user_name, city, city_id, period_start, tier, pool_type,
    seat_numbers, contribution_amount, prize_amount, payment_status, ticket_number, status
  )
  values (
    p_user_id, v_email, coalesce(v_full_name, split_part(v_email, '@', 1)),
    v_config.city_name, p_city_id, p_period_start, p_pool_type, p_pool_type,
    p_seat_numbers, v_amount, v_prize, 'pending', v_ticket_number, 'active'
  )
  returning id into v_participant_id;

  return jsonb_build_object(
    'success', true,
    'participant_id', v_participant_id,
    'amount', v_amount,
    'seat_numbers', p_seat_numbers
  );
end;
$function$;

-- Validate an uploaded screenshot and move a participant into the admin-review queue.
create or replace function public.submit_manual_pool_payment_proof(
  p_program_type text,
  p_participant_id uuid,
  p_user_id uuid,
  p_payment_method text,
  p_proof_url text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_status text;
  v_pool_id uuid;
  v_seats integer[];
  v_city_id text;
  v_pool_type text;
  v_tier text;
  v_merkato_pool_id uuid;
  v_city_pool_id text;
  v_reserved integer;
begin
  if p_user_id is null
     or p_payment_method is null
     or p_payment_method not in ('telebirr','bank_transfer')
     or p_proof_url is null
     or position('/storage/v1/object/public/payment-proofs/' || p_user_id::text || '/' in p_proof_url) = 0 then
    raise exception 'Invalid payment proof submission';
  end if;

  if p_program_type = 'regular' then
    select payment_status, pool_id, seat_numbers into v_status, v_pool_id, v_seats
    from public.regular_pool_participants
    where id = p_participant_id and user_id = p_user_id
    for update;
  elsif p_program_type = 'city' then
    select payment_status, city_id, pool_type, period_start, seat_numbers into v_status, v_city_id, v_pool_type, v_period_start, v_seats
    from public.city_vip_participants
    where id = p_participant_id and user_id = p_user_id
    for update;
  elsif p_program_type = 'merkato' then
    select payment_status, pool_id, tier, seat_numbers into v_status, v_merkato_pool_id, v_tier, v_seats
    from public.merkato_vip_participants
    where id = p_participant_id and user_id = p_user_id
    for update;
  else
    raise exception 'Invalid payment program';
  end if;

  if not found then
    raise exception 'Payment record not found for this account';
  end if;
  if v_status <> 'pending' then
    raise exception 'Only a pending payment can receive a screenshot';
  end if;
  if coalesce(cardinality(v_seats), 0) < 1 then
    raise exception 'No reserved seats were found for this participant';
  end if;

  if p_program_type = 'regular' then
    select count(*) into v_reserved
    from public.pool_seats
    where pool_id = v_pool_id
      and seat_number = any(v_seats)
      and reserved_by = p_user_id
      and status = 'reserved'
      and (reserved_until is null or reserved_until > now());
    if v_reserved <> cardinality(v_seats) then
      raise exception 'Seat reservation mismatch: please select your seats again';
    end if;
    update public.pool_seats set reserved_until = null
    where pool_id = v_pool_id and seat_number = any(v_seats) and reserved_by = p_user_id and status = 'reserved';

  elsif p_program_type = 'merkato' then
    select count(*) into v_reserved
    from public.merkato_vip_seats
    where pool_id = 'merkato_' || v_tier || '_' || v_merkato_pool_id::text
      and seat_number = any(v_seats)
      and reserved_by = p_user_id
      and status = 'reserved'
      and (reserved_until is null or reserved_until > now());
    if v_reserved <> cardinality(v_seats) then
      raise exception 'Seat reservation mismatch: please select your seats again';
    end if;
    update public.merkato_vip_seats set reserved_until = null, updated_at = now()
    where pool_id = 'merkato_' || v_tier || '_' || v_merkato_pool_id::text and seat_number = any(v_seats) and reserved_by = p_user_id and status = 'reserved';

  elsif p_program_type = 'city' then
    v_city_pool_id := 'city_' || v_city_id || '_' || v_pool_type || '_' || v_period_start::text;
    select count(*) into v_reserved
    from public.city_vip_seats
    where pool_id = v_city_pool_id
      and seat_number = any(v_seats)
      and reserved_by = p_user_id
      and status = 'reserved'
      and (reserved_until is null or reserved_until > now());
    if v_reserved <> cardinality(v_seats) then
      raise exception 'Seat reservation mismatch: please select your City VIP seats again';
    end if;
    update public.city_vip_seats set reserved_until = null
    where pool_id = v_city_pool_id and seat_number = any(v_seats)
      and reserved_by = p_user_id and status = 'reserved';
  end if;

  if p_program_type = 'regular' then
    update public.regular_pool_participants
    set payment_status = 'pending_verification',
        payment_method = p_payment_method,
        payment_proof_url = p_proof_url,
        payment_submitted_at = now()
    where id = p_participant_id and user_id = p_user_id;
  elsif p_program_type = 'city' then
    update public.city_vip_participants
    set payment_status = 'pending_verification',
        payment_method = p_payment_method,
        payment_proof_url = p_proof_url,
        payment_submitted_at = now()
    where id = p_participant_id and user_id = p_user_id;
  else
    update public.merkato_vip_participants
    set payment_status = 'pending_verification',
        payment_method = p_payment_method,
        payment_proof_url = p_proof_url,
        payment_submitted_at = now()
    where id = p_participant_id and user_id = p_user_id;
  end if;

  return jsonb_build_object('success', true, 'payment_status', 'pending_verification');
end;
$function$;

-- Administrator-only, atomic approval/rejection of manual screenshot payments.
create or replace function public.verify_manual_pool_payment(
  p_program_type text,
  p_participant_id uuid,
  p_admin_id uuid,
  p_approved boolean
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_user_id uuid;
  v_pool_id uuid;
  v_tier text;
  v_merkato_pool_id uuid;
  v_city_id text;
  v_pool_type text;
  v_period_start date;
  v_city_pool_id text;
  v_seats integer[];
  v_status text;
  v_amount numeric;
  v_updated integer;
begin
  if p_admin_id is null or not exists (
    select 1 from public.admins where user_id = p_admin_id and is_active = true
  ) then
    raise exception 'Administrator authorization required';
  end if;

  if p_program_type = 'regular' then
    select user_id, pool_id, seat_numbers, payment_status, contribution_amount
      into v_user_id, v_pool_id, v_seats, v_status, v_amount
    from public.regular_pool_participants
    where id = p_participant_id
    for update;
  elsif p_program_type = 'city' then
    select user_id, city_id, pool_type, period_start, seat_numbers, payment_status, contribution_amount
      into v_user_id, v_city_id, v_pool_type, v_period_start, v_seats, v_status, v_amount
    from public.city_vip_participants
    where id = p_participant_id
    for update;
  elsif p_program_type = 'merkato' then
    select user_id, pool_id, tier, seat_numbers, payment_status, contribution_amount
      into v_user_id, v_merkato_pool_id, v_tier, v_seats, v_status, v_amount
    from public.merkato_vip_participants
    where id = p_participant_id
    for update;
  else
    raise exception 'Invalid payment program';
  end if;

  if not found then
    raise exception 'Payment participant not found';
  end if;
  if v_status <> 'pending_verification' then
    raise exception 'Only pending payment submissions can be reviewed';
  end if;

  if p_program_type = 'regular' then
    if p_approved then
      update public.pool_seats
      set status = 'taken', user_id = v_user_id, reserved_by = null,
          reserved_until = null, reserved_at = null, updated_at = now()
      where pool_id = v_pool_id and seat_number = any(v_seats)
        and reserved_by = v_user_id and status = 'reserved';
      get diagnostics v_updated = row_count;
      if v_updated <> cardinality(v_seats) then
        raise exception 'Seat reservation mismatch: no reserved Regular Pool seats';
      end if;
    else
      update public.pool_seats
      set status = 'available', user_id = null, reserved_by = null,
          reserved_until = null, reserved_at = null, updated_at = now()
      where pool_id = v_pool_id and seat_number = any(v_seats)
        and reserved_by = v_user_id and status = 'reserved';
    end if;

    if p_approved then
      update public.pools set current_amount = coalesce(current_amount, 0) + v_amount
      where id = v_pool_id;
    end if;

    update public.regular_pool_participants
    set payment_status = case when p_approved then 'verified' else 'rejected' end,
        status = case when p_approved then 'active' else 'cancelled' end,
        verified_at = case when p_approved then now() else null end,
        verified_by = p_admin_id
    where id = p_participant_id;

  elsif p_program_type = 'merkato' then
    if p_approved then
      update public.merkato_vip_seats
      set status = 'taken', user_id = v_user_id, reserved_by = null,
          reserved_until = null, reserved_at = null, updated_at = now()
      where pool_id = 'merkato_' || v_tier || '_' || v_merkato_pool_id::text and seat_number = any(v_seats)
        and reserved_by = v_user_id and status = 'reserved';
      get diagnostics v_updated = row_count;
      if v_updated <> cardinality(v_seats) then
        raise exception 'Seat reservation mismatch: no reserved Merkato seats';
      end if;
      update public.merkato_vip_pools
      set total_collected = coalesce(total_collected, 0) + v_amount,
          total_participants = coalesce(total_participants, 0) + 1,
          updated_at = now()
      where id = v_merkato_pool_id;
    else
      update public.merkato_vip_seats
      set status = 'available', user_id = null, reserved_by = null,
          reserved_until = null, reserved_at = null, updated_at = now()
      where pool_id = 'merkato_' || v_tier || '_' || v_merkato_pool_id::text and seat_number = any(v_seats)
        and reserved_by = v_user_id and status = 'reserved';
    end if;

    update public.merkato_vip_participants
    set payment_status = case when p_approved then 'verified' else 'rejected' end,
        status = case when p_approved then 'active' else 'cancelled' end,
        verified_at = case when p_approved then now() else null end,
        verified_by = p_admin_id
    where id = p_participant_id;

  else
    v_city_pool_id := 'city_' || v_city_id || '_' || v_pool_type || '_' || v_period_start::text;
    if p_approved then
      update public.city_vip_seats
      set status = 'taken', user_id = v_user_id, reserved_by = null,
          reserved_until = null, reserved_at = null
      where pool_id = v_city_pool_id and seat_number = any(v_seats)
        and reserved_by = v_user_id and status = 'reserved';
      get diagnostics v_updated = row_count;
      if v_updated <> cardinality(v_seats) then
        raise exception 'Seat reservation mismatch: no reserved City VIP seats';
      end if;
    else
      update public.city_vip_seats
      set status = 'available', user_id = null, reserved_by = null,
          reserved_until = null, reserved_at = null
      where pool_id = v_city_pool_id and seat_number = any(v_seats)
        and reserved_by = v_user_id and status = 'reserved';
    end if;

    update public.city_vip_participants
    set payment_status = case when p_approved then 'verified' else 'rejected' end,
        status = case when p_approved then 'active' else 'cancelled' end,
        verified_at = case when p_approved then now() else null end,
        verified_by = p_admin_id
    where id = p_participant_id;
  end if;

  return jsonb_build_object('success', true, 'approved', p_approved, 'participant_id', p_participant_id);
end;
$function$;

-- These RPCs are only called by authenticated server routes using the service-role client.
revoke all on function public.ensure_merkato_vip_seat_inventory(uuid) from public, anon, authenticated;
revoke all on function public.reserve_regular_pool_seats(uuid, uuid, integer[]) from public, anon, authenticated;
revoke all on function public.reserve_merkato_vip_seats(uuid, text, uuid, integer[]) from public, anon, authenticated;
revoke all on function public.ensure_city_vip_seat_inventory(text, text, date) from public, anon, authenticated;
revoke all on function public.reserve_city_vip_seats(text, text, date, uuid, integer[]) from public, anon, authenticated;
revoke all on function public.submit_manual_pool_payment_proof(text, uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.verify_manual_pool_payment(text, uuid, uuid, boolean) from public, anon, authenticated;

grant execute on function public.ensure_merkato_vip_seat_inventory(uuid) to service_role;
grant execute on function public.reserve_regular_pool_seats(uuid, uuid, integer[]) to service_role;
grant execute on function public.reserve_merkato_vip_seats(uuid, text, uuid, integer[]) to service_role;
grant execute on function public.ensure_city_vip_seat_inventory(text, text, date) to service_role;
grant execute on function public.reserve_city_vip_seats(text, text, date, uuid, integer[]) to service_role;
grant execute on function public.submit_manual_pool_payment_proof(text, uuid, uuid, text, text) to service_role;
grant execute on function public.verify_manual_pool_payment(text, uuid, uuid, boolean) to service_role;

commit;
