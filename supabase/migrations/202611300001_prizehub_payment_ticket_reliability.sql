-- PrizeHub reliability migration
create extension if not exists pgcrypto;
-- Review and apply only to a dedicated staging database first.
-- Does not alter existing active pool configurations or issue payouts.

alter table public.pools
  add column if not exists required_collection numeric(14,2),
  add column if not exists gross_commission_amount numeric(14,2),
  add column if not exists charity_amount numeric(14,2),
  add column if not exists cash_equivalent_value numeric(14,2),
  add column if not exists prize_fulfillment_date date;

alter table public.contributions
  add column if not exists tx_ref text,
  add column if not exists ticket_number text,
  add column if not exists ticket_token uuid,
  add column if not exists verified_at timestamptz;

create unique index if not exists contributions_tx_ref_uidx
  on public.contributions(tx_ref) where tx_ref is not null;
create unique index if not exists contributions_ticket_number_uidx
  on public.contributions(ticket_number) where ticket_number is not null;
create unique index if not exists contributions_ticket_token_uidx
  on public.contributions(ticket_token) where ticket_token is not null;

create table if not exists public.payment_transactions (
  id uuid primary key default gen_random_uuid(),
  tx_ref text not null unique,
  user_id uuid not null references auth.users(id) on delete restrict,
  pool_id uuid not null references public.pools(id) on delete restrict,
  amount numeric(14,2) not null check (amount > 0),
  currency text not null default 'ETB' check (currency = 'ETB'),
  status text not null default 'pending' check (status in ('pending','completed','failed')),
  checkout_url text,
  provider_reference text,
  provider_payload jsonb,
  contribution_id uuid references public.contributions(id),
  created_at timestamptz not null default now(),
  verified_at timestamptz,
  expires_at timestamptz not null default (now() + interval '2 hours')
);

alter table public.payment_transactions enable row level security;
revoke all on public.payment_transactions from anon, authenticated;
grant all on public.payment_transactions to service_role;

create or replace function public.finalize_chapa_payment(
  p_tx_ref text,
  p_provider_status text,
  p_provider_amount numeric,
  p_provider_currency text,
  p_provider_reference text,
  p_provider_payload jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_tx public.payment_transactions%rowtype;
  v_contribution_id uuid;
  v_ticket_number text;
  v_ticket_token uuid;
begin
  select * into v_tx
  from public.payment_transactions
  where tx_ref = p_tx_ref
  for update;

  if not found then
    raise exception 'Unknown payment transaction';
  end if;

  if v_tx.status = 'completed' then
    return jsonb_build_object(
      'success', true,
      'already_finalized', true,
      'contribution_id', v_tx.contribution_id
    );
  end if;

  if p_provider_status <> 'success'
     or upper(coalesce(p_provider_currency, '')) <> 'ETB'
     or round(coalesce(p_provider_amount, 0), 2) <> round(v_tx.amount, 2) then
    update public.payment_transactions
      set status = 'failed',
          provider_reference = p_provider_reference,
          provider_payload = p_provider_payload
      where id = v_tx.id;
    return jsonb_build_object('success', false, 'error', 'Provider payment status, currency, or amount mismatch');
  end if;

  v_ticket_number := 'PH-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
  v_ticket_token := gen_random_uuid();

  insert into public.contributions (
    user_id, pool_id, amount, status, tx_ref, ticket_number, ticket_token, verified_at
  ) values (
    v_tx.user_id, v_tx.pool_id, v_tx.amount, 'completed',
    v_tx.tx_ref, v_ticket_number, v_ticket_token, now()
  ) returning id into v_contribution_id;

  update public.pools
    set current_amount = coalesce(current_amount, 0) + v_tx.amount
    where id = v_tx.pool_id;

  update public.payment_transactions
    set status = 'completed',
        provider_reference = p_provider_reference,
        provider_payload = p_provider_payload,
        contribution_id = v_contribution_id,
        verified_at = now()
    where id = v_tx.id;

  return jsonb_build_object(
    'success', true,
    'already_finalized', false,
    'contribution_id', v_contribution_id,
    'ticket_number', v_ticket_number
  );
end;
$$;

revoke all on function public.finalize_chapa_payment(text,text,numeric,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.finalize_chapa_payment(text,text,numeric,text,text,jsonb) to service_role;

create or replace function public.get_ticket_verification(p_ticket_token uuid)
returns jsonb
language sql
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'valid', true,
    'ticket_number', c.ticket_number,
    'pool_name', coalesce(p.prize_name, p.name),
    'amount', c.amount,
    'verified_at', c.verified_at
  )
  from public.contributions c
  join public.pools p on p.id = c.pool_id
  where c.ticket_token = p_ticket_token
    and c.status = 'completed'
  limit 1;
$$;
revoke all on function public.get_ticket_verification(uuid) from public, anon, authenticated;
grant execute on function public.get_ticket_verification(uuid) to service_role;


-- Atomically reserve one seat's worth of capacity before sending the user to Chapa.
create or replace function public.create_pending_chapa_payment(
  p_tx_ref text,
  p_user_id uuid,
  p_pool_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_pool public.pools%rowtype;
  v_amount numeric(14,2);
  v_used_seats bigint;
begin
  select * into v_pool from public.pools where id = p_pool_id for update;
  if not found or v_pool.status <> 'active' then
    raise exception 'Pool is not open for payment';
  end if;

  v_amount := coalesce(v_pool.contribution_amount, v_pool.entry_fee);
  if v_amount is null or v_amount <= 0 then
    raise exception 'Pool contribution amount is not configured';
  end if;

  update public.payment_transactions
    set status = 'failed'
    where pool_id = p_pool_id and status = 'pending' and expires_at <= now();

  select
    (select count(*) from public.contributions c
      where c.pool_id = p_pool_id and c.status = 'completed')
    +
    (select count(*) from public.payment_transactions t
      where t.pool_id = p_pool_id and t.status = 'pending' and t.expires_at > now())
  into v_used_seats;

  if v_pool.total_seats is not null and v_used_seats >= v_pool.total_seats then
    raise exception 'No seats remain in this pool';
  end if;

  insert into public.payment_transactions (tx_ref, user_id, pool_id, amount)
  values (p_tx_ref, p_user_id, p_pool_id, v_amount);

  return jsonb_build_object('amount', v_amount, 'pool_name', coalesce(v_pool.prize_name, v_pool.name));
end;
$$;
revoke all on function public.create_pending_chapa_payment(text,uuid,uuid) from public, anon, authenticated;
grant execute on function public.create_pending_chapa_payment(text,uuid,uuid) to service_role;


-- Store the exact required collection and commission breakdown for newly created pools.
-- Existing active pools are intentionally not backfilled or modified by this migration.
create table if not exists public.pool_draw_audits (
  id uuid primary key default gen_random_uuid(),
  pool_id uuid not null unique references public.pools(id) on delete restrict,
  eligible_contribution_ids uuid[] not null,
  eligible_ticket_count integer not null,
  eligible_set_sha256 text not null,
  entropy_hex text not null,
  selection_index integer not null,
  winning_contribution_id uuid not null references public.contributions(id),
  winner_user_id uuid not null references auth.users(id),
  algorithm text not null default 'pgcrypto-gen_random_bytes-uint32-rejection-v1',
  created_at timestamptz not null default now()
);
alter table public.pool_draw_audits enable row level security;
revoke all on public.pool_draw_audits from anon, authenticated;
grant all on public.pool_draw_audits to service_role;

create or replace function public.execute_pool_draw(p_pool_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_pool public.pools%rowtype;
  v_ticket_ids uuid[];
  v_count integer;
  v_limit numeric;
  v_candidate numeric;
  v_entropy bytea;
  v_index integer;
  v_winner_contribution uuid;
  v_winner_user uuid;
  v_hash text;
begin
  select * into v_pool from public.pools where id = p_pool_id for update;
  if not found then raise exception 'Pool not found'; end if;
  if v_pool.status <> 'active' then raise exception 'Pool is not active'; end if;
  if exists (select 1 from public.pool_draw_audits where pool_id = p_pool_id) then
    raise exception 'A draw has already been recorded for this pool';
  end if;
  if coalesce(v_pool.current_amount, 0) < coalesce(v_pool.required_collection, v_pool.target_amount * 1.2) then
    raise exception 'Pool has not reached its required collection';
  end if;

  select array_agg(c.id order by c.ticket_number)
    into v_ticket_ids
    from public.contributions c
    where c.pool_id = p_pool_id
      and c.status = 'completed'
      and c.ticket_number is not null
      and c.ticket_token is not null;

  v_count := coalesce(array_length(v_ticket_ids, 1), 0);
  if v_count < 1 then raise exception 'No verified ticket entries are eligible'; end if;

  -- Rejection sampling avoids modulo bias when mapping 32 random bits to [0,n).
  v_limit := floor(4294967296::numeric / v_count) * v_count;
  loop
    v_entropy := gen_random_bytes(4);
    v_candidate :=
      get_byte(v_entropy, 0)::numeric * 16777216 +
      get_byte(v_entropy, 1)::numeric * 65536 +
      get_byte(v_entropy, 2)::numeric * 256 +
      get_byte(v_entropy, 3)::numeric;
    exit when v_candidate < v_limit;
  end loop;
  v_index := mod(v_candidate, v_count)::integer;

  v_winner_contribution := v_ticket_ids[v_index + 1];
  select user_id into v_winner_user
    from public.contributions where id = v_winner_contribution;

  v_hash := encode(digest(array_to_string(v_ticket_ids, ','), 'sha256'), 'hex');

  insert into public.pool_draw_audits (
    pool_id, eligible_contribution_ids, eligible_ticket_count,
    eligible_set_sha256, entropy_hex, selection_index,
    winning_contribution_id, winner_user_id
  ) values (
    p_pool_id, v_ticket_ids, v_count, v_hash, encode(v_entropy, 'hex'),
    v_index, v_winner_contribution, v_winner_user
  );

  update public.pools
    set winner_id = v_winner_user, status = 'completed', lifecycle_status = 'completed'
    where id = p_pool_id;

  return jsonb_build_object(
    'success', true,
    'pool_id', p_pool_id,
    'winner_id', v_winner_user,
    'winning_contribution_id', v_winner_contribution,
    'eligible_ticket_count', v_count,
    'eligible_set_sha256', v_hash,
    'entropy_hex', encode(v_entropy, 'hex'),
    'selection_index', v_index,
    'algorithm', 'pgcrypto-gen_random_bytes-uint32-rejection-v1'
  );
end;
$$;
revoke all on function public.execute_pool_draw(uuid) from public, anon, authenticated;
grant execute on function public.execute_pool_draw(uuid) to service_role;


-- Seat-level inventory and payment reservation integration.
alter table public.contributions
  add column if not exists seat_numbers integer[] not null default '{}';
alter table public.payment_transactions
  add column if not exists seat_numbers integer[] not null default '{}';
alter table public.pool_draw_audits
  add column if not exists eligible_seat_numbers integer[] not null default '{}',
  add column if not exists winning_seat_number integer;

create or replace function public.create_pool_seats_for_new_pool()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.total_seats is not null and new.total_seats > 0 then
    insert into public.pool_seats (pool_id, seat_number, status)
    select new.id, n, 'available'
    from generate_series(1, new.total_seats) as n
    on conflict (pool_id, seat_number) do nothing;
  end if;
  return new;
end;
$$;
drop trigger if exists pools_create_seats_after_insert on public.pools;
create trigger pools_create_seats_after_insert
after insert on public.pools
for each row execute function public.create_pool_seats_for_new_pool();

drop function if exists public.create_pending_chapa_payment(text,uuid,uuid);
create or replace function public.create_pending_chapa_payment(
  p_tx_ref text,
  p_user_id uuid,
  p_pool_id uuid,
  p_seat_numbers integer[] default null
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_pool public.pools%rowtype;
  v_amount numeric(14,2);
  v_selected integer[];
  v_seat_count integer;
begin
  select * into v_pool from public.pools where id = p_pool_id for update;
  if not found or v_pool.status <> 'active' then
    raise exception 'Pool is not open for payment';
  end if;

  v_amount := coalesce(v_pool.contribution_amount, v_pool.entry_fee);
  if v_amount is null or v_amount <= 0 then
    raise exception 'Pool contribution amount is not configured';
  end if;

  update public.payment_transactions
    set status = 'failed'
    where pool_id = p_pool_id and status = 'pending' and expires_at <= now();

  update public.pool_seats
    set status = 'available', reserved_by = null, reserved_until = null, reserved_at = null
    where pool_id = p_pool_id and status = 'reserved' and reserved_until <= now();

  if p_seat_numbers is null or cardinality(p_seat_numbers) = 0 then
    select array_agg(seat_number order by seat_number) into v_selected
    from (
      select seat_number from public.pool_seats
      where pool_id = p_pool_id and status = 'available'
      order by seat_number
      limit 1
      for update skip locked
    ) available_seats;
  else
    if cardinality(p_seat_numbers) <> (select count(distinct x) from unnest(p_seat_numbers) x) then
      raise exception 'Duplicate seat numbers were supplied';
    end if;
    select array_agg(seat_number order by seat_number) into v_selected
    from public.pool_seats
    where pool_id = p_pool_id
      and seat_number = any(p_seat_numbers)
      and status = 'available'
    for update;
    if coalesce(cardinality(v_selected), 0) <> cardinality(p_seat_numbers) then
      raise exception 'One or more selected seats are no longer available';
    end if;
  end if;

  v_seat_count := coalesce(cardinality(v_selected), 0);
  if v_seat_count < 1 then raise exception 'No available seats remain'; end if;

  update public.pool_seats
    set status = 'reserved',
        reserved_by = p_user_id,
        reserved_at = now(),
        reserved_until = now() + interval '2 hours',
        updated_at = now()
    where pool_id = p_pool_id and seat_number = any(v_selected) and status = 'available';

  insert into public.payment_transactions (tx_ref, user_id, pool_id, amount, seat_numbers)
  values (p_tx_ref, p_user_id, p_pool_id, v_amount * v_seat_count, v_selected);

  return jsonb_build_object(
    'amount', v_amount * v_seat_count,
    'pool_name', coalesce(v_pool.prize_name, v_pool.name),
    'seat_numbers', v_selected
  );
end;
$$;
revoke all on function public.create_pending_chapa_payment(text,uuid,uuid,integer[]) from public, anon, authenticated;
grant execute on function public.create_pending_chapa_payment(text,uuid,uuid,integer[]) to service_role;

-- Override finalization to mark the reserved seat set as paid in the same transaction.
create or replace function public.finalize_chapa_payment(
  p_tx_ref text,
  p_provider_status text,
  p_provider_amount numeric,
  p_provider_currency text,
  p_provider_reference text,
  p_provider_payload jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_tx public.payment_transactions%rowtype;
  v_contribution_id uuid;
  v_ticket_number text;
  v_ticket_token uuid;
  v_updated_seats integer;
begin
  select * into v_tx from public.payment_transactions where tx_ref = p_tx_ref for update;
  if not found then raise exception 'Unknown payment transaction'; end if;
  if v_tx.status = 'completed' then
    return jsonb_build_object('success', true, 'already_finalized', true, 'contribution_id', v_tx.contribution_id);
  end if;

  if p_provider_status <> 'success'
     or upper(coalesce(p_provider_currency, '')) <> 'ETB'
     or round(coalesce(p_provider_amount, 0), 2) <> round(v_tx.amount, 2) then
    update public.payment_transactions
      set status = 'failed', provider_reference = p_provider_reference, provider_payload = p_provider_payload
      where id = v_tx.id;
    update public.pool_seats
      set status = 'available', reserved_by = null, reserved_until = null, reserved_at = null, updated_at = now()
      where pool_id = v_tx.pool_id and seat_number = any(v_tx.seat_numbers)
        and status = 'reserved' and reserved_by = v_tx.user_id;
    return jsonb_build_object('success', false, 'error', 'Provider payment status, currency, or amount mismatch');
  end if;

  if cardinality(v_tx.seat_numbers) < 1 then raise exception 'No seats are reserved for this payment'; end if;
  v_ticket_number := 'PH-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
  v_ticket_token := gen_random_uuid();

  insert into public.contributions (
    user_id, pool_id, amount, status, tx_ref, ticket_number, ticket_token,
    verified_at, seat_numbers
  ) values (
    v_tx.user_id, v_tx.pool_id, v_tx.amount, 'completed', v_tx.tx_ref,
    v_ticket_number, v_ticket_token, now(), v_tx.seat_numbers
  ) returning id into v_contribution_id;

  update public.pool_seats
    set status = 'taken', user_id = v_tx.user_id, reserved_by = null,
        reserved_until = null, contribution_id = v_contribution_id, updated_at = now()
    where pool_id = v_tx.pool_id and seat_number = any(v_tx.seat_numbers)
      and status = 'reserved' and reserved_by = v_tx.user_id;
  get diagnostics v_updated_seats = row_count;
  if v_updated_seats <> cardinality(v_tx.seat_numbers) then
    raise exception 'Seat reservation expired or changed before payment finalization';
  end if;

  update public.pools set current_amount = coalesce(current_amount, 0) + v_tx.amount
    where id = v_tx.pool_id;
  update public.payment_transactions
    set status = 'completed', provider_reference = p_provider_reference,
        provider_payload = p_provider_payload, contribution_id = v_contribution_id, verified_at = now()
    where id = v_tx.id;

  return jsonb_build_object(
    'success', true, 'already_finalized', false,
    'contribution_id', v_contribution_id, 'ticket_number', v_ticket_number,
    'seat_numbers', v_tx.seat_numbers
  );
end;
$$;
revoke all on function public.finalize_chapa_payment(text,text,numeric,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.finalize_chapa_payment(text,text,numeric,text,text,jsonb) to service_role;

-- Each paid seat is one equal-probability entry, even when a participant buys multiple seats.
create or replace function public.execute_pool_draw(p_pool_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_pool public.pools%rowtype;
  v_ticket_ids uuid[];
  v_seat_numbers integer[];
  v_count integer;
  v_limit numeric;
  v_candidate numeric;
  v_entropy bytea;
  v_index integer;
  v_winner_contribution uuid;
  v_winner_seat integer;
  v_winner_user uuid;
  v_hash text;
begin
  select * into v_pool from public.pools where id = p_pool_id for update;
  if not found then raise exception 'Pool not found'; end if;
  if v_pool.status <> 'active' then raise exception 'Pool is not active'; end if;
  if exists (select 1 from public.pool_draw_audits where pool_id = p_pool_id) then raise exception 'A draw has already been recorded for this pool'; end if;
  if coalesce(v_pool.current_amount, 0) < coalesce(v_pool.required_collection, v_pool.target_amount * 1.2) then
    raise exception 'Pool has not reached its required collection';
  end if;

  select array_agg(c.id order by c.id, seat.seat_number),
         array_agg(seat.seat_number order by c.id, seat.seat_number)
    into v_ticket_ids, v_seat_numbers
    from public.contributions c
    cross join lateral unnest(c.seat_numbers) as seat(seat_number)
    where c.pool_id = p_pool_id and c.status = 'completed'
      and c.ticket_number is not null and c.ticket_token is not null;

  v_count := coalesce(array_length(v_ticket_ids, 1), 0);
  if v_count < 1 then raise exception 'No verified paid seats are eligible'; end if;
  v_limit := floor(4294967296::numeric / v_count) * v_count;
  loop
    v_entropy := gen_random_bytes(4);
    v_candidate :=
      get_byte(v_entropy, 0)::numeric * 16777216 +
      get_byte(v_entropy, 1)::numeric * 65536 +
      get_byte(v_entropy, 2)::numeric * 256 +
      get_byte(v_entropy, 3)::numeric;
    exit when v_candidate < v_limit;
  end loop;
  v_index := mod(v_candidate, v_count)::integer;
  v_winner_contribution := v_ticket_ids[v_index + 1];
  v_winner_seat := v_seat_numbers[v_index + 1];
  select user_id into v_winner_user from public.contributions where id = v_winner_contribution;
  select encode(digest(string_agg(x.contribution_id::text || ':' || x.seat_number::text, ',' order by x.ord), 'sha256'), 'hex')
    into v_hash from unnest(v_ticket_ids, v_seat_numbers) with ordinality as x(contribution_id, seat_number, ord);

  insert into public.pool_draw_audits (
    pool_id, eligible_contribution_ids, eligible_seat_numbers, eligible_ticket_count,
    eligible_set_sha256, entropy_hex, selection_index, winning_contribution_id,
    winning_seat_number, winner_user_id
  ) values (
    p_pool_id, v_ticket_ids, v_seat_numbers, v_count, v_hash, encode(v_entropy, 'hex'),
    v_index, v_winner_contribution, v_winner_seat, v_winner_user
  );

  update public.pools set winner_id = v_winner_user, status = 'completed', lifecycle_status = 'completed'
    where id = p_pool_id;

  return jsonb_build_object(
    'success', true, 'pool_id', p_pool_id, 'winner_id', v_winner_user,
    'winning_contribution_id', v_winner_contribution, 'winning_seat_number', v_winner_seat,
    'eligible_ticket_count', v_count, 'eligible_set_sha256', v_hash,
    'entropy_hex', encode(v_entropy, 'hex'), 'selection_index', v_index,
    'algorithm', 'pgcrypto-gen_random_bytes-uint32-rejection-v1'
  );
end;
$$;
revoke all on function public.execute_pool_draw(uuid) from public, anon, authenticated;
grant execute on function public.execute_pool_draw(uuid) to service_role;


-- Legacy City VIP and Merkato VIP records also receive server-generated QR tokens,
-- but only after their payment_status has been verified by an authorized reviewer.
alter table public.city_vip_participants
  add column if not exists ticket_token uuid,
  add column if not exists verified_at timestamptz;
alter table public.merkato_vip_participants
  add column if not exists ticket_token uuid,
  add column if not exists verified_at timestamptz;
create unique index if not exists city_vip_ticket_token_uidx
  on public.city_vip_participants(ticket_token) where ticket_token is not null;
create unique index if not exists merkato_vip_ticket_token_uidx
  on public.merkato_vip_participants(ticket_token) where ticket_token is not null;

create or replace function public.get_ticket_verification(p_ticket_token uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_result jsonb;
begin
  select jsonb_build_object(
    'valid', true,
    'program_type', 'regular',
    'ticket_number', c.ticket_number,
    'pool_name', coalesce(p.prize_name, p.name),
    'amount', c.amount,
    'seat_numbers', c.seat_numbers,
    'verified_at', c.verified_at
  ) into v_result
  from public.contributions c
  join public.pools p on p.id = c.pool_id
  where c.ticket_token = p_ticket_token and c.status = 'completed'
  limit 1;
  if v_result is not null then return v_result; end if;

  select jsonb_build_object(
    'valid', true,
    'program_type', 'city',
    'ticket_number', c.ticket_number,
    'pool_name', coalesce(c.city, 'City') || ' City VIP ' || coalesce(c.pool_type, c.tier, ''),
    'amount', c.contribution_amount,
    'seat_numbers', c.seat_numbers,
    'verified_at', c.verified_at
  ) into v_result
  from public.city_vip_participants c
  where c.ticket_token = p_ticket_token and c.payment_status = 'verified'
  limit 1;
  if v_result is not null then return v_result; end if;

  select jsonb_build_object(
    'valid', true,
    'program_type', 'merkato',
    'ticket_number', m.ticket_number,
    'pool_name', 'Merkato VIP ' || coalesce(m.tier, ''),
    'amount', m.contribution_amount,
    'seat_numbers', m.seat_numbers,
    'verified_at', m.verified_at
  ) into v_result
  from public.merkato_vip_participants m
  where m.ticket_token = p_ticket_token and m.payment_status = 'verified'
  limit 1;
  return coalesce(v_result, jsonb_build_object('valid', false));
end;
$$;
revoke all on function public.get_ticket_verification(uuid) from public, anon, authenticated;
grant execute on function public.get_ticket_verification(uuid) to service_role;


alter table public.regular_pool_participants
  add column if not exists ticket_token uuid,
  add column if not exists verified_at timestamptz;
create unique index if not exists regular_pool_ticket_token_uidx
  on public.regular_pool_participants(ticket_token) where ticket_token is not null;

create or replace function public.get_ticket_verification(p_ticket_token uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_result jsonb;
begin
  select jsonb_build_object(
    'valid', true, 'program_type', 'regular',
    'ticket_number', c.ticket_number, 'pool_name', coalesce(p.prize_name, p.name),
    'amount', c.amount, 'seat_numbers', c.seat_numbers, 'verified_at', c.verified_at
  ) into v_result
  from public.contributions c join public.pools p on p.id = c.pool_id
  where c.ticket_token = p_ticket_token and c.status = 'completed'
  limit 1;
  if v_result is not null then return v_result; end if;

  select jsonb_build_object(
    'valid', true, 'program_type', 'regular',
    'ticket_number', r.ticket_number, 'pool_name', coalesce(r.pool_name, p.prize_name, p.name),
    'amount', r.contribution_amount, 'seat_numbers', r.seat_numbers, 'verified_at', r.verified_at
  ) into v_result
  from public.regular_pool_participants r left join public.pools p on p.id = r.pool_id
  where r.ticket_token = p_ticket_token and r.payment_status = 'verified'
  limit 1;
  if v_result is not null then return v_result; end if;

  select jsonb_build_object(
    'valid', true, 'program_type', 'city',
    'ticket_number', c.ticket_number,
    'pool_name', coalesce(c.city, 'City') || ' City VIP ' || coalesce(c.pool_type, c.tier, ''),
    'amount', c.contribution_amount, 'seat_numbers', c.seat_numbers, 'verified_at', c.verified_at
  ) into v_result
  from public.city_vip_participants c
  where c.ticket_token = p_ticket_token and c.payment_status = 'verified'
  limit 1;
  if v_result is not null then return v_result; end if;

  select jsonb_build_object(
    'valid', true, 'program_type', 'merkato',
    'ticket_number', m.ticket_number,
    'pool_name', 'Merkato VIP ' || coalesce(m.tier, ''),
    'amount', m.contribution_amount, 'seat_numbers', m.seat_numbers, 'verified_at', m.verified_at
  ) into v_result
  from public.merkato_vip_participants m
  where m.ticket_token = p_ticket_token and m.payment_status = 'verified'
  limit 1;
  return coalesce(v_result, jsonb_build_object('valid', false));
end;
$$;
revoke all on function public.get_ticket_verification(uuid) from public, anon, authenticated;
grant execute on function public.get_ticket_verification(uuid) to service_role;


-- Independent shop offer configuration and the separately agreed 2% platform fee.
alter table public.shops
  add column if not exists offer_type text not null default 'regular',
  add column if not exists contribution_amount numeric(14,2),
  add column if not exists total_seats integer,
  add column if not exists number_of_winners integer not null default 1,
  add column if not exists banner_url text,
  add column if not exists cash_equivalent_value numeric(14,2),
  add column if not exists prize_fulfillment_date date,
  add column if not exists merkato_area text,
  add column if not exists platform_fee_target numeric(14,2),
  add column if not exists platform_fee_trigger_amount numeric(14,2),
  add column if not exists platform_fee_amount numeric(14,2),
  add column if not exists platform_fee_status text not null default 'not_due',
  add column if not exists platform_fee_due_at timestamptz,
  add column if not exists offers_paused boolean not null default false,
  add column if not exists customer_commission_rate numeric(5,2) not null default 0;

alter table public.shops
  add constraint shops_offer_type_check
  check (offer_type in ('regular','city_vip','merkato_vip'));
alter table public.shops
  add constraint shops_offer_seats_check
  check (total_seats is null or total_seats > 0);
alter table public.shops
  add constraint shops_offer_winners_check
  check (number_of_winners > 0);

alter table public.legal_acceptances
  add column if not exists shop_id uuid references public.shops(id) on delete set null;

create table if not exists public.shop_fee_config (
  id boolean primary key default true check (id),
  trigger_rate numeric(5,2) not null default 2 check (trigger_rate > 0 and trigger_rate <= 100),
  fee_rate numeric(5,2) not null default 2 check (fee_rate > 0 and fee_rate <= 100),
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
insert into public.shop_fee_config (id, trigger_rate, fee_rate)
values (true, 2, 2) on conflict (id) do nothing;
alter table public.shop_fee_config enable row level security;
revoke all on public.shop_fee_config from anon, authenticated;
grant all on public.shop_fee_config to service_role;

create table if not exists public.shop_fee_ledger (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete restrict,
  offer_target numeric(14,2) not null,
  trigger_amount numeric(14,2) not null,
  fee_amount numeric(14,2) not null,
  verified_collection_at_trigger numeric(14,2) not null,
  status text not null default 'due' check (status in ('due','paid','waived')),
  payment_reference text,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  verified_by uuid references auth.users(id),
  unique (shop_id)
);
alter table public.shop_fee_ledger enable row level security;
revoke all on public.shop_fee_ledger from anon, authenticated;
grant all on public.shop_fee_ledger to service_role;

create or replace function public.apply_shop_platform_fee_trigger()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop public.shops%rowtype;
  v_config public.shop_fee_config%rowtype;
  v_collected numeric(14,2);
  v_target numeric(14,2);
  v_trigger numeric(14,2);
  v_fee numeric(14,2);
begin
  if new.payment_status <> 'verified' or old.payment_status = 'verified' then return new; end if;
  select * into v_shop from public.shops where id = new.shop_id for update;
  if not found or v_shop.total_seats is null or v_shop.contribution_amount is null then return new; end if;
  select * into v_config from public.shop_fee_config where id = true;
  v_target := v_shop.contribution_amount * v_shop.total_seats;
  v_trigger := v_target * coalesce(v_config.trigger_rate, 2) / 100;
  v_fee := v_target * coalesce(v_config.fee_rate, 2) / 100;

  select coalesce(sum(contribution_amount), 0) into v_collected
  from public.shop_tickets where shop_id = new.shop_id and payment_status = 'verified';

  update public.shops
    set platform_fee_target = v_target,
        platform_fee_trigger_amount = v_trigger,
        platform_fee_amount = v_fee
    where id = new.shop_id;

  if v_collected >= v_trigger and not exists (
    select 1 from public.shop_fee_ledger where shop_id = new.shop_id
  ) then
    insert into public.shop_fee_ledger (
      shop_id, offer_target, trigger_amount, fee_amount, verified_collection_at_trigger
    ) values (new.shop_id, v_target, v_trigger, v_fee, v_collected);
    update public.shops
      set platform_fee_status = 'due',
          platform_fee_due_at = now(),
          offers_paused = true
      where id = new.shop_id;
  end if;
  return new;
end;
$$;
drop trigger if exists shop_ticket_fee_trigger on public.shop_tickets;
create trigger shop_ticket_fee_trigger
after update of payment_status on public.shop_tickets
for each row execute function public.apply_shop_platform_fee_trigger();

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
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop public.shops%rowtype;
begin
  if p_offer_type not in ('regular','city_vip','merkato_vip') then raise exception 'Invalid shop offer type'; end if;
  if p_prize_value is null or p_prize_value <= 0 or p_contribution_amount is null or p_contribution_amount <= 0 then
    raise exception 'Prize and contribution values must be positive';
  end if;
  if p_total_seats is null or p_total_seats < 1 or p_number_of_winners is null or p_number_of_winners < 1 or p_number_of_winners > p_total_seats then
    raise exception 'Invalid seat or winner count';
  end if;
  if p_cash_equivalent_value is null or p_cash_equivalent_value <= 0 or p_prize_fulfillment_date is null or p_prize_fulfillment_date < current_date then
    raise exception 'Cash equivalent and fulfillment date are required';
  end if;
  if p_offer_type = 'city_vip' and coalesce(trim(p_city), '') = '' then raise exception 'City is required for City VIP offers'; end if;
  if p_offer_type = 'merkato_vip' and coalesce(trim(p_merkato_area), '') = '' then raise exception 'Merkato area is required'; end if;
  if exists (select 1 from public.shops where shop_username = lower(p_shop_username)) then raise exception 'Shop username is already taken'; end if;

  insert into public.shops (
    owner_id, shop_name, shop_username, description, prize_type, prize_value,
    prize_description, city, category, shop_image_url, status, offer_type,
    contribution_amount, total_seats, number_of_winners, prize_structure, banner_url,
    cash_equivalent_value, prize_fulfillment_date, merkato_area,
    platform_fee_target, platform_fee_trigger_amount, platform_fee_amount
  ) values (
    p_user_id, p_shop_name, lower(p_shop_username), p_description, p_prize_type, p_prize_value,
    p_prize_description, p_city, p_category, p_shop_image_url, 'active', p_offer_type,
    p_contribution_amount, p_total_seats, p_number_of_winners,
    (select jsonb_agg(jsonb_build_object('rank',n,'prize_amount',p_prize_value/p_number_of_winners,
      'cash_equivalent_value',p_cash_equivalent_value/p_number_of_winners,
      'prize_description',p_prize_description) order by n) from generate_series(1,p_number_of_winners) n),
    p_banner_url,p_cash_equivalent_value, p_prize_fulfillment_date, p_merkato_area,
    p_contribution_amount * p_total_seats,
    (p_contribution_amount * p_total_seats) * 0.02,
    (p_contribution_amount * p_total_seats) * 0.02
  ) returning * into v_shop;

  insert into public.legal_acceptances (
    user_id, shop_id, agreement_type, version, accepted, accepted_at, signature_type, user_agent
  ) values (
    p_user_id, v_shop.id, 'shop_owner', p_agreement_version, true, now(), 'checkbox', p_user_agent
  );

  return jsonb_build_object('success', true, 'shop', to_jsonb(v_shop));
end;
$$;
revoke all on function public.create_shop_with_agreement(uuid,text,text,text,text,numeric,text,text,text,text,text,numeric,integer,integer,text,numeric,date,text,text,text) from public, anon, authenticated;
grant execute on function public.create_shop_with_agreement(uuid,text,text,text,text,numeric,text,text,text,text,text,numeric,integer,integer,text,numeric,date,text,text,text) to service_role;

-- Private upload bucket: users may upload only under their own auth UID folder.
insert into storage.buckets (id, name, public)
values ('shop-banners', 'shop-banners', true)
on conflict (id) do nothing;
drop policy if exists "Shop banner public read" on storage.objects;
create policy "Shop banner public read" on storage.objects for select using (bucket_id = 'shop-banners');
drop policy if exists "Shop banner owner upload" on storage.objects;
create policy "Shop banner owner upload" on storage.objects for insert to authenticated
with check (bucket_id = 'shop-banners' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "Shop banner owner update" on storage.objects;
create policy "Shop banner owner update" on storage.objects for update to authenticated
using (bucket_id = 'shop-banners' and (storage.foldername(name))[1] = auth.uid()::text)
with check (bucket_id = 'shop-banners' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "Shop banner owner delete" on storage.objects;
create policy "Shop banner owner delete" on storage.objects for delete to authenticated
using (bucket_id = 'shop-banners' and (storage.foldername(name))[1] = auth.uid()::text);


create table if not exists public.shop_seats (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  seat_number integer not null,
  status text not null default 'available' check (status in ('available','reserved','pending_payment','taken')),
  reserved_by uuid references auth.users(id),
  reserved_until timestamptz,
  ticket_id uuid references public.shop_tickets(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (shop_id, seat_number)
);
alter table public.shop_seats enable row level security;
drop policy if exists "Shop seats are publicly readable" on public.shop_seats;
create policy "Shop seats are publicly readable" on public.shop_seats for select using (true);
revoke insert, update, delete on public.shop_seats from anon, authenticated;
grant all on public.shop_seats to service_role;

create or replace function public.create_shop_seats_after_insert()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.total_seats > 0 then
    insert into public.shop_seats (shop_id, seat_number, status)
    select new.id, n, 'available'
    from generate_series(1, new.total_seats) as n
    on conflict (shop_id, seat_number) do nothing;
  end if;
  return new;
end;
$$;
drop trigger if exists shops_create_seats_after_insert on public.shops;
create trigger shops_create_seats_after_insert
after insert on public.shops
for each row execute function public.create_shop_seats_after_insert();

create or replace function public.mark_shop_platform_fee_paid(
  p_shop_id uuid,
  p_payment_reference text,
  p_admin_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ledger public.shop_fee_ledger%rowtype;
begin
  select * into v_ledger from public.shop_fee_ledger where shop_id = p_shop_id for update;
  if not found then raise exception 'No platform fee is due for this shop'; end if;
  if v_ledger.status = 'paid' then
    return jsonb_build_object('success', true, 'already_paid', true, 'fee_amount', v_ledger.fee_amount);
  end if;
  update public.shop_fee_ledger
    set status = 'paid', payment_reference = p_payment_reference,
        paid_at = now(), verified_by = p_admin_id
    where id = v_ledger.id;
  update public.shops
    set platform_fee_status = 'paid', offers_paused = false
    where id = p_shop_id;
  return jsonb_build_object('success', true, 'fee_amount', v_ledger.fee_amount, 'reactivated', true);
end;
$$;
revoke all on function public.mark_shop_platform_fee_paid(uuid,text,uuid) from public, anon, authenticated;
grant execute on function public.mark_shop_platform_fee_paid(uuid,text,uuid) to service_role;


alter table public.city_vip_participants
  add column if not exists verified_by uuid references auth.users(id),
  add column if not exists reference text;
alter table public.merkato_vip_participants
  add column if not exists verified_by uuid references auth.users(id),
  add column if not exists reference text;
alter table public.regular_pool_participants
  add column if not exists verified_by uuid references auth.users(id),
  add column if not exists reference text;


alter table public.pools add column if not exists banner_url text;
alter table public.city_vip_config add column if not exists banner_url text;
alter table public.merkato_vip_pools add column if not exists banner_url text;


-- Compatibility fields used by the current City VIP and Merkato admin modals.
alter table public.city_vip_config
  add column if not exists pool_type text,
  add column if not exists contribution_amount numeric(14,2),
  add column if not exists prize_amount numeric(14,2),
  add column if not exists description text,
  add column if not exists created_by uuid references auth.users(id),
  add column if not exists updated_by uuid references auth.users(id);
alter table public.merkato_vip_pools
  add column if not exists created_by uuid references auth.users(id),
  add column if not exists updated_by uuid references auth.users(id);


-- Minimal public/owner access for shop storefronts; financial mutations remain server-only.
alter table public.shops enable row level security;
drop policy if exists "Active shops are publicly readable" on public.shops;
create policy "Active shops are publicly readable" on public.shops
for select to anon, authenticated
using (status = 'active' or owner_id = auth.uid());

alter table public.shop_participants enable row level security;
drop policy if exists "Users read their own shop participation" on public.shop_participants;
create policy "Users read their own shop participation" on public.shop_participants
for select to authenticated using (user_id = auth.uid());

alter table public.shop_tickets enable row level security;
drop policy if exists "Users read their own shop tickets" on public.shop_tickets;
create policy "Users read their own shop tickets" on public.shop_tickets
for select to authenticated using (user_id = auth.uid());

create or replace function public.is_current_user_platform_admin()
returns boolean
language sql
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and (p.user_type = 'admin' or p.role = 'admin')
  ) or exists (
    select 1 from public.admins a
    where a.user_id = auth.uid() and coalesce(a.is_active, true) = true
  );
$$;
revoke all on function public.is_current_user_platform_admin() from public, anon;
grant execute on function public.is_current_user_platform_admin() to authenticated;

alter table public.city_vip_config enable row level security;
drop policy if exists "Platform admins manage City VIP config" on public.city_vip_config;
create policy "Platform admins manage City VIP config" on public.city_vip_config
for all to authenticated using (public.is_current_user_platform_admin())
with check (public.is_current_user_platform_admin());

alter table public.merkato_vip_pools enable row level security;
drop policy if exists "Platform admins manage Merkato VIP pools" on public.merkato_vip_pools;
create policy "Platform admins manage Merkato VIP pools" on public.merkato_vip_pools
for all to authenticated using (public.is_current_user_platform_admin())
with check (public.is_current_user_platform_admin());


-- Chapa payments for independent shop seats are isolated from prize-pool payments.
create table if not exists public.shop_payment_transactions (
  id uuid primary key default gen_random_uuid(),
  tx_ref text not null unique,
  user_id uuid not null references auth.users(id) on delete restrict,
  shop_id uuid not null references public.shops(id) on delete restrict,
  amount numeric(14,2) not null check (amount > 0),
  seat_numbers integer[] not null,
  status text not null default 'pending' check (status in ('pending','completed','failed')),
  checkout_url text,
  provider_reference text,
  provider_payload jsonb,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '2 hours'),
  verified_at timestamptz
);
alter table public.shop_payment_transactions enable row level security;
revoke all on public.shop_payment_transactions from anon, authenticated;
grant all on public.shop_payment_transactions to service_role;
alter table public.shop_tickets add column if not exists tx_ref text;
create unique index if not exists shop_tickets_tx_ref_seat_uidx
  on public.shop_tickets(tx_ref, seat_number) where tx_ref is not null;

create or replace function public.create_pending_shop_payment(
  p_tx_ref text,
  p_user_id uuid,
  p_shop_id uuid,
  p_seat_numbers integer[]
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop public.shops%rowtype;
  v_selected integer[];
  v_count integer;
  v_amount numeric(14,2);
begin
  select * into v_shop from public.shops where id = p_shop_id for update;
  if not found or v_shop.status <> 'active' or coalesce(v_shop.offers_paused, false) then
    raise exception 'This shop offer is not accepting new payments';
  end if;
  if p_seat_numbers is null or cardinality(p_seat_numbers) < 1 then
    raise exception 'Select at least one seat';
  end if;
  if cardinality(p_seat_numbers) <> (select count(distinct x) from unnest(p_seat_numbers) x) then
    raise exception 'Duplicate seat numbers were supplied';
  end if;

  update public.shop_seats set status = 'available', reserved_by = null, reserved_until = null
    where shop_id = p_shop_id and status = 'reserved' and reserved_until <= now();

  select array_agg(seat_number order by seat_number) into v_selected
    from (
      select seat_number from public.shop_seats
      where shop_id = p_shop_id and seat_number = any(p_seat_numbers) and status = 'available'
      order by seat_number for update
    ) locked_seats;
  if coalesce(cardinality(v_selected), 0) <> cardinality(p_seat_numbers) then
    raise exception 'One or more selected seats are no longer available';
  end if;

  v_count := cardinality(v_selected);
  if v_shop.contribution_amount is null or v_shop.contribution_amount <= 0 then
    raise exception 'Shop contribution amount is not configured';
  end if;
  v_amount := v_shop.contribution_amount * v_count;

  update public.shop_seats set status = 'reserved', reserved_by = p_user_id,
    reserved_until = now() + interval '2 hours', updated_at = now()
    where shop_id = p_shop_id and seat_number = any(v_selected);

  insert into public.shop_payment_transactions (tx_ref,user_id,shop_id,amount,seat_numbers)
    values (p_tx_ref,p_user_id,p_shop_id,v_amount,v_selected);
  return jsonb_build_object('amount',v_amount,'shop_name',v_shop.shop_name,'seat_numbers',v_selected);
end;
$$;
revoke all on function public.create_pending_shop_payment(text,uuid,uuid,integer[]) from public, anon, authenticated;
grant execute on function public.create_pending_shop_payment(text,uuid,uuid,integer[]) to service_role;

create or replace function public.finalize_shop_chapa_payment(
  p_tx_ref text,
  p_provider_status text,
  p_provider_amount numeric,
  p_provider_currency text,
  p_provider_reference text,
  p_provider_payload jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_tx public.shop_payment_transactions%rowtype;
  v_seat integer;
  v_ticket_id uuid;
  v_ticket_number text;
  v_created integer := 0;
begin
  select * into v_tx from public.shop_payment_transactions where tx_ref = p_tx_ref for update;
  if not found then raise exception 'Unknown shop payment transaction'; end if;
  if v_tx.status = 'completed' then
    return jsonb_build_object('success',true,'already_finalized',true,'shop_id',v_tx.shop_id);
  end if;
  if p_provider_status <> 'success' or upper(coalesce(p_provider_currency,'')) <> 'ETB'
     or round(coalesce(p_provider_amount,0),2) <> round(v_tx.amount,2) then
    update public.shop_payment_transactions set status='failed',
      provider_reference=p_provider_reference,provider_payload=p_provider_payload where id=v_tx.id;
    update public.shop_seats set status='available',reserved_by=null,reserved_until=null,updated_at=now()
      where shop_id=v_tx.shop_id and seat_number=any(v_tx.seat_numbers)
        and status='reserved' and reserved_by=v_tx.user_id;
    return jsonb_build_object('success',false,'error','Provider payment status, currency, or amount mismatch');
  end if;

  for v_seat in select unnest(v_tx.seat_numbers) loop
    v_ticket_number := 'SHOP-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,12));
    insert into public.shop_tickets (
      shop_id,user_id,seat_number,contribution_amount,payment_status,ticket_number,ticket_token,tx_ref,verified_at
    ) values (
      v_tx.shop_id,v_tx.user_id,v_seat,
      v_tx.amount / cardinality(v_tx.seat_numbers),'verified',v_ticket_number,gen_random_uuid(),v_tx.tx_ref,now()
    ) returning id into v_ticket_id;

    update public.shop_seats set status='taken',reserved_by=null,reserved_until=null,
      ticket_id=v_ticket_id,updated_at=now()
      where shop_id=v_tx.shop_id and seat_number=v_seat
        and status='reserved' and reserved_by=v_tx.user_id;
    if not found then raise exception 'Seat reservation changed before payment finalization'; end if;
    v_created := v_created + 1;
  end loop;

  update public.shop_payment_transactions set status='completed',
    provider_reference=p_provider_reference,provider_payload=p_provider_payload,verified_at=now()
    where id=v_tx.id;
  return jsonb_build_object('success',true,'shop_id',v_tx.shop_id,'ticket_count',v_created,'seat_numbers',v_tx.seat_numbers);
end;
$$;
revoke all on function public.finalize_shop_chapa_payment(text,text,numeric,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.finalize_shop_chapa_payment(text,text,numeric,text,text,jsonb) to service_role;

-- Fire the shop platform-fee trigger for both newly verified inserts and later status updates.
create or replace function public.apply_shop_platform_fee_trigger()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop public.shops%rowtype;
  v_config public.shop_fee_config%rowtype;
  v_collected numeric(14,2);
  v_target numeric(14,2);
  v_trigger numeric(14,2);
  v_fee numeric(14,2);
begin
  if new.payment_status <> 'verified' then return new; end if;
  if tg_op = 'UPDATE' and old.payment_status = 'verified' then return new; end if;
  select * into v_shop from public.shops where id = new.shop_id for update;
  if not found or v_shop.total_seats is null or v_shop.contribution_amount is null then return new; end if;
  select * into v_config from public.shop_fee_config where id = true;
  v_target := v_shop.contribution_amount * v_shop.total_seats;
  v_trigger := v_target * coalesce(v_config.trigger_rate, 2) / 100;
  v_fee := v_target * coalesce(v_config.fee_rate, 2) / 100;
  select coalesce(sum(contribution_amount), 0) into v_collected
    from public.shop_tickets where shop_id = new.shop_id and payment_status = 'verified';
  update public.shops set platform_fee_target=v_target,platform_fee_trigger_amount=v_trigger,platform_fee_amount=v_fee where id=new.shop_id;
  if v_collected >= v_trigger and not exists (select 1 from public.shop_fee_ledger where shop_id=new.shop_id) then
    insert into public.shop_fee_ledger (shop_id,offer_target,trigger_amount,fee_amount,verified_collection_at_trigger)
      values (new.shop_id,v_target,v_trigger,v_fee,v_collected);
    update public.shops set platform_fee_status='due',platform_fee_due_at=now(),offers_paused=true where id=new.shop_id;
  end if;
  return new;
end;
$$;
drop trigger if exists shop_ticket_fee_trigger on public.shop_tickets;
create trigger shop_ticket_fee_trigger
after insert or update of payment_status on public.shop_tickets
for each row execute function public.apply_shop_platform_fee_trigger();


alter table public.shop_tickets
  add column if not exists ticket_token uuid,
  add column if not exists verified_at timestamptz;
create unique index if not exists shop_tickets_ticket_token_uidx
  on public.shop_tickets(ticket_token) where ticket_token is not null;

create or replace function public.get_ticket_verification(p_ticket_token uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_result jsonb;
begin
  select jsonb_build_object(
    'valid',true,'program_type','regular','ticket_number',c.ticket_number,
    'pool_name',coalesce(p.prize_name,p.name),'amount',c.amount,
    'seat_numbers',c.seat_numbers,'verified_at',c.verified_at
  ) into v_result
  from public.contributions c join public.pools p on p.id=c.pool_id
  where c.ticket_token=p_ticket_token and c.status='completed' limit 1;
  if v_result is not null then return v_result; end if;

  select jsonb_build_object(
    'valid',true,'program_type','regular','ticket_number',r.ticket_number,
    'pool_name',coalesce(r.pool_name,p.prize_name,p.name),'amount',r.contribution_amount,
    'seat_numbers',r.seat_numbers,'verified_at',r.verified_at
  ) into v_result
  from public.regular_pool_participants r left join public.pools p on p.id=r.pool_id
  where r.ticket_token=p_ticket_token and r.payment_status='verified' limit 1;
  if v_result is not null then return v_result; end if;

  select jsonb_build_object(
    'valid',true,'program_type','city','ticket_number',c.ticket_number,
    'pool_name',coalesce(c.city,'City') || ' City VIP ' || coalesce(c.pool_type,c.tier,''),
    'amount',c.contribution_amount,'seat_numbers',c.seat_numbers,'verified_at',c.verified_at
  ) into v_result
  from public.city_vip_participants c
  where c.ticket_token=p_ticket_token and c.payment_status='verified' limit 1;
  if v_result is not null then return v_result; end if;

  select jsonb_build_object(
    'valid',true,'program_type','merkato','ticket_number',m.ticket_number,
    'pool_name','Merkato VIP ' || coalesce(m.tier,''),
    'amount',m.contribution_amount,'seat_numbers',m.seat_numbers,'verified_at',m.verified_at
  ) into v_result
  from public.merkato_vip_participants m
  where m.ticket_token=p_ticket_token and m.payment_status='verified' limit 1;
  if v_result is not null then return v_result; end if;

  select jsonb_build_object(
    'valid',true,'program_type','shop','ticket_number',t.ticket_number,
    'pool_name',s.shop_name,'amount',t.contribution_amount,
    'seat_numbers',array[t.seat_number],'verified_at',t.verified_at
  ) into v_result
  from public.shop_tickets t join public.shops s on s.id=t.shop_id
  where t.ticket_token=p_ticket_token and t.payment_status='verified' limit 1;
  return coalesce(v_result,jsonb_build_object('valid',false));
end;
$$;
revoke all on function public.get_ticket_verification(uuid) from public, anon, authenticated;
grant execute on function public.get_ticket_verification(uuid) to service_role;


insert into storage.buckets (id, name, public)
values ('program-banners', 'program-banners', true)
on conflict (id) do nothing;
drop policy if exists "Program banner public read" on storage.objects;
create policy "Program banner public read" on storage.objects for select using (bucket_id = 'program-banners');
drop policy if exists "Program banner owner upload" on storage.objects;
create policy "Program banner owner upload" on storage.objects for insert to authenticated
with check (bucket_id = 'program-banners' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "Program banner owner update" on storage.objects;
create policy "Program banner owner update" on storage.objects for update to authenticated
using (bucket_id = 'program-banners' and (storage.foldername(name))[1] = auth.uid()::text)
with check (bucket_id = 'program-banners' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "Program banner owner delete" on storage.objects;
create policy "Program banner owner delete" on storage.objects for delete to authenticated
using (bucket_id = 'program-banners' and (storage.foldername(name))[1] = auth.uid()::text);


alter table public.pools
  add column if not exists required_collection numeric(14,2),
  add column if not exists number_of_winners integer not null default 1,
  add column if not exists cash_equivalent_value numeric(14,2),
  add column if not exists prize_fulfillment_date date,
  add column if not exists prize_description text,
  add column if not exists city text,
  add column if not exists gross_commission_amount numeric(14,2),
  add column if not exists charity_amount numeric(14,2),
  add column if not exists net_commission_amount numeric(14,2);


-- Include both Chapa contributions and admin-verified legacy bank-transfer entries
-- in the same seat-weighted regular pool draw.
create or replace function public.execute_pool_draw(p_pool_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_pool public.pools%rowtype;
  v_ticket_ids uuid[];
  v_seat_numbers integer[];
  v_count integer;
  v_limit numeric;
  v_candidate numeric;
  v_entropy bytea;
  v_index integer;
  v_winner_entry uuid;
  v_winner_seat integer;
  v_winner_user uuid;
  v_hash text;
begin
  select * into v_pool from public.pools where id=p_pool_id for update;
  if not found then raise exception 'Pool not found'; end if;
  if v_pool.status <> 'active' then raise exception 'Pool is not active'; end if;
  if exists (select 1 from public.pool_draw_audits where pool_id=p_pool_id) then raise exception 'A draw has already been recorded for this pool'; end if;
  if coalesce(v_pool.current_amount,0) < coalesce(v_pool.required_collection,v_pool.target_amount*1.2) then
    raise exception 'Pool has not reached its required collection';
  end if;

  select array_agg(e.entry_id order by e.entry_id,e.seat_number),
         array_agg(e.seat_number order by e.entry_id,e.seat_number)
    into v_ticket_ids,v_seat_numbers
  from (
    select c.id as entry_id,c.user_id,s.seat_number
    from public.contributions c
    cross join lateral unnest(c.seat_numbers) as s(seat_number)
    where c.pool_id=p_pool_id and c.status='completed'
      and c.ticket_number is not null and c.ticket_token is not null
    union all
    select r.id as entry_id,r.user_id,s.seat_number
    from public.regular_pool_participants r
    cross join lateral unnest(r.seat_numbers) as s(seat_number)
    where r.pool_id=p_pool_id and r.payment_status='verified'
      and r.ticket_number is not null and r.ticket_token is not null
  ) e;

  v_count := coalesce(array_length(v_ticket_ids,1),0);
  if v_count < 1 then raise exception 'No verified paid seats are eligible'; end if;
  v_limit := floor(4294967296::numeric/v_count)*v_count;
  loop
    v_entropy := gen_random_bytes(4);
    v_candidate := get_byte(v_entropy,0)::numeric*16777216
      + get_byte(v_entropy,1)::numeric*65536
      + get_byte(v_entropy,2)::numeric*256
      + get_byte(v_entropy,3)::numeric;
    exit when v_candidate < v_limit;
  end loop;
  v_index := mod(v_candidate,v_count)::integer;
  v_winner_entry := v_ticket_ids[v_index+1];
  v_winner_seat := v_seat_numbers[v_index+1];

  select user_id into v_winner_user from public.contributions where id=v_winner_entry;
  if not found then
    select user_id into v_winner_user from public.regular_pool_participants where id=v_winner_entry;
  end if;
  select encode(digest(string_agg(x.entry_id::text || ':' || x.seat_number::text,',' order by x.ord),'sha256'),'hex')
    into v_hash
    from unnest(v_ticket_ids,v_seat_numbers) with ordinality as x(entry_id,seat_number,ord);

  insert into public.pool_draw_audits (
    pool_id,eligible_contribution_ids,eligible_seat_numbers,eligible_ticket_count,
    eligible_set_sha256,entropy_hex,selection_index,winning_contribution_id,
    winning_seat_number,winner_user_id
  ) values (
    p_pool_id,v_ticket_ids,v_seat_numbers,v_count,v_hash,encode(v_entropy,'hex'),
    v_index,v_winner_entry,v_winner_seat,v_winner_user
  );
  update public.pools set winner_id=v_winner_user,status='completed',lifecycle_status='completed'
    where id=p_pool_id;
  return jsonb_build_object(
    'success',true,'pool_id',p_pool_id,'winner_id',v_winner_user,
    'winning_entry_id',v_winner_entry,'winning_seat_number',v_winner_seat,
    'eligible_ticket_count',v_count,'eligible_set_sha256',v_hash,
    'entropy_hex',encode(v_entropy,'hex'),'selection_index',v_index,
    'algorithm','pgcrypto-gen_random_bytes-uint32-rejection-v1'
  );
end;
$$;
revoke all on function public.execute_pool_draw(uuid) from public, anon, authenticated;
grant execute on function public.execute_pool_draw(uuid) to service_role;


alter table public.pools
  add column if not exists prize_structure jsonb not null default '[]'::jsonb;
alter table public.pool_draw_audits
  add column if not exists winning_entry_ids uuid[] not null default '{}',
  add column if not exists winning_seat_numbers integer[] not null default '{}',
  add column if not exists winner_user_ids uuid[] not null default '{}';

create table if not exists public.pool_winners (
  id uuid primary key default gen_random_uuid(),
  pool_id uuid not null references public.pools(id) on delete restrict,
  winner_rank integer not null,
  entry_id uuid not null,
  user_id uuid not null references auth.users(id) on delete restrict,
  seat_number integer not null,
  prize_amount numeric(14,2) not null,
  created_at timestamptz not null default now(),
  unique(pool_id,winner_rank),
  unique(pool_id,entry_id,seat_number)
);
alter table public.pool_winners enable row level security;
revoke all on public.pool_winners from anon, authenticated;
grant all on public.pool_winners to service_role;

create or replace function public.execute_pool_draw(p_pool_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_pool public.pools%rowtype;
  v_entry_ids uuid[];
  v_seat_numbers integer[];
  v_user_ids uuid[];
  v_count integer;
  v_winner_count integer;
  v_selected_indexes integer[] := '{}';
  v_winner_entry_ids uuid[] := '{}';
  v_winner_seat_numbers integer[] := '{}';
  v_winner_user_ids uuid[] := '{}';
  v_entropy_parts text[] := '{}';
  v_limit numeric;
  v_candidate numeric;
  v_entropy bytea;
  v_remaining integer;
  v_pick integer;
  v_candidate_index integer;
  v_selected_index integer;
  v_index integer;
  v_winner_prize numeric;
  v_winner_cash numeric;
  v_winner_description text;
  v_hash text;
  i integer;
  j integer;
begin
  select * into v_pool from public.pools where id=p_pool_id for update;
  if not found then raise exception 'Pool not found'; end if;
  if v_pool.status <> 'active' then raise exception 'Pool is not active'; end if;
  if exists (select 1 from public.pool_draw_audits where pool_id=p_pool_id) then raise exception 'A draw has already been recorded for this pool'; end if;
  if coalesce(v_pool.current_amount,0) < coalesce(v_pool.required_collection,v_pool.target_amount*1.2) then
    raise exception 'Pool has not reached its required collection';
  end if;

  v_winner_count := greatest(1,coalesce(v_pool.number_of_winners,1));
  if not (v_winner_count = 1 and coalesce(jsonb_array_length(v_pool.prize_structure),0) = 0)
     and (jsonb_typeof(v_pool.prize_structure) <> 'array'
       or jsonb_array_length(v_pool.prize_structure) <> v_winner_count) then
    raise exception 'Published prize structure does not match the number of winners';
  end if;

  select array_agg(e.entry_id order by e.entry_id,e.seat_number),
         array_agg(e.seat_number order by e.entry_id,e.seat_number),
         array_agg(e.user_id order by e.entry_id,e.seat_number)
    into v_entry_ids,v_seat_numbers,v_user_ids
  from (
    select c.id as entry_id,c.user_id,s.seat_number
    from public.contributions c
    cross join lateral unnest(c.seat_numbers) as s(seat_number)
    where c.pool_id=p_pool_id and c.status='completed'
      and c.ticket_number is not null and c.ticket_token is not null
    union all
    select r.id as entry_id,r.user_id,s.seat_number
    from public.regular_pool_participants r
    cross join lateral unnest(r.seat_numbers) as s(seat_number)
    where r.pool_id=p_pool_id and r.payment_status='verified'
      and r.ticket_number is not null and r.ticket_token is not null
  ) e;

  v_count := coalesce(array_length(v_entry_ids,1),0);
  if v_count < v_winner_count then raise exception 'Not enough verified paid seats for all published winners'; end if;
  select encode(digest(string_agg(x.entry_id::text || ':' || x.seat_number::text,',' order by x.ord),'sha256'),'hex')
    into v_hash
    from unnest(v_entry_ids,v_seat_numbers) with ordinality as x(entry_id,seat_number,ord);

  for i in 1..v_winner_count loop
    v_remaining := v_count - cardinality(v_selected_indexes);
    v_limit := floor(4294967296::numeric / v_remaining) * v_remaining;
    loop
      v_entropy := gen_random_bytes(4);
      v_candidate := get_byte(v_entropy,0)::numeric*16777216
        + get_byte(v_entropy,1)::numeric*65536
        + get_byte(v_entropy,2)::numeric*256
        + get_byte(v_entropy,3)::numeric;
      exit when v_candidate < v_limit;
    end loop;
    v_entropy_parts := array_append(v_entropy_parts,encode(v_entropy,'hex'));
    v_pick := mod(v_candidate,v_remaining)::integer + 1;
    v_candidate_index := 0;
    v_selected_index := null;
    for j in 1..v_count loop
      if not (j = any(v_selected_indexes)) then
        v_candidate_index := v_candidate_index + 1;
        if v_candidate_index = v_pick then
          v_selected_index := j;
          exit;
        end if;
      end if;
    end loop;
    if v_selected_index is null then raise exception 'Secure winner selection failed'; end if;
    v_selected_indexes := array_append(v_selected_indexes,v_selected_index);
    v_winner_entry_ids := array_append(v_winner_entry_ids,v_entry_ids[v_selected_index]);
    v_winner_seat_numbers := array_append(v_winner_seat_numbers,v_seat_numbers[v_selected_index]);
    v_winner_user_ids := array_append(v_winner_user_ids,v_user_ids[v_selected_index]);

    if coalesce(jsonb_array_length(v_pool.prize_structure),0) = 0 and v_winner_count = 1 then
      v_winner_prize := v_pool.target_amount;
      v_winner_cash := coalesce(v_pool.cash_equivalent_value,v_pool.target_amount);
      v_winner_description := coalesce(v_pool.prize_description,v_pool.prize_name);
    else
      v_winner_prize := (v_pool.prize_structure -> (i-1) ->> 'prize_amount')::numeric;
      v_winner_cash := (v_pool.prize_structure -> (i-1) ->> 'cash_equivalent_value')::numeric;
      v_winner_description := v_pool.prize_structure -> (i-1) ->> 'prize_description';
    end if;
    if v_winner_prize is null or v_winner_prize <= 0 or v_winner_cash is null or v_winner_cash <= 0 then
      raise exception 'Invalid published prize or cash-equivalent value for winner %',i;
    end if;
    insert into public.pool_winners(pool_id,winner_rank,entry_id,user_id,seat_number,prize_amount,cash_equivalent_value,prize_description,fulfillment_date)
      values(p_pool_id,i,v_entry_ids[v_selected_index],v_user_ids[v_selected_index],v_seat_numbers[v_selected_index],v_winner_prize,v_winner_cash,v_winner_description,v_pool.prize_fulfillment_date);
    insert into public.winner_fulfillments(program_type,program_reference,winner_rank,user_id,entry_id,seat_number,prize_amount,cash_equivalent_value,prize_description,fulfillment_date)
      values('regular',p_pool_id::text,i,v_user_ids[v_selected_index],v_entry_ids[v_selected_index],v_seat_numbers[v_selected_index],v_winner_prize,v_winner_cash,v_winner_description,v_pool.prize_fulfillment_date);
  end loop;

  insert into public.pool_draw_audits (
    pool_id,eligible_contribution_ids,eligible_seat_numbers,eligible_ticket_count,
    eligible_set_sha256,entropy_hex,selection_index,winning_contribution_id,
    winning_seat_number,winner_user_id,winning_entry_ids,winning_seat_numbers,winner_user_ids
  ) values (
    p_pool_id,v_entry_ids,v_seat_numbers,v_count,v_hash,array_to_string(v_entropy_parts,','),
    v_selected_indexes[1]-1,v_winner_entry_ids[1],v_winner_seat_numbers[1],v_winner_user_ids[1],
    v_winner_entry_ids,v_winner_seat_numbers,v_winner_user_ids
  );

  update public.pools set winner_id=v_winner_user_ids[1],status='completed',lifecycle_status='completed'
    where id=p_pool_id;
  return jsonb_build_object(
    'success',true,'pool_id',p_pool_id,'winner_ids',v_winner_user_ids,
    'winning_entry_ids',v_winner_entry_ids,'winning_seat_numbers',v_winner_seat_numbers,
    'winner_count',v_winner_count,'eligible_ticket_count',v_count,
    'eligible_set_sha256',v_hash,'entropy_hex',array_to_string(v_entropy_parts,','),
    'algorithm','pgcrypto-gen_random_bytes-uint32-rejection-without-replacement-v1'
  );
end;
$$;
revoke all on function public.execute_pool_draw(uuid) from public, anon, authenticated;
grant execute on function public.execute_pool_draw(uuid) to service_role;


alter table public.pool_winners
  add column if not exists cash_equivalent_value numeric(14,2),
  add column if not exists prize_description text,
  add column if not exists fulfillment_date date;


alter table public.city_vip_participants add column if not exists is_winner boolean not null default false;
alter table public.merkato_vip_participants add column if not exists is_winner boolean not null default false;
alter table public.city_vip_config
  add column if not exists number_of_winners integer not null default 1,
  add column if not exists prize_structure jsonb not null default '[]'::jsonb;
alter table public.merkato_vip_pools
  add column if not exists prize_structure jsonb not null default '[]'::jsonb;
alter table public.merkato_vip_draws alter column prize_amount type numeric(14,2) using prize_amount::numeric;
alter table public.merkato_vip_draws
  add column if not exists eligible_participant_ids uuid[] not null default '{}',
  add column if not exists eligible_seat_numbers integer[] not null default '{}',
  add column if not exists eligible_ticket_count integer not null default 0,
  add column if not exists eligible_set_sha256 text,
  add column if not exists entropy_hex text,
  add column if not exists selection_indices integer[] not null default '{}',
  add column if not exists winners jsonb not null default '[]'::jsonb,
  add column if not exists algorithm text;

create table if not exists public.city_vip_draws (
  id uuid primary key default gen_random_uuid(),
  city_id text not null,
  pool_type text not null,
  period_start date not null,
  period_end date not null,
  drawn_at timestamptz not null default now(),
  winner_id uuid references auth.users(id),
  winner_email text,
  winner_name text,
  prize_amount numeric(14,2),
  ticket_number text,
  random_seed text,
  verification_hash text,
  eligible_participant_ids uuid[] not null default '{}',
  eligible_seat_numbers integer[] not null default '{}',
  eligible_ticket_count integer not null default 0,
  eligible_set_sha256 text,
  entropy_hex text,
  selection_indices integer[] not null default '{}',
  winners jsonb not null default '[]'::jsonb,
  algorithm text,
  unique(city_id,pool_type,period_start)
);
alter table public.city_vip_draws enable row level security;
revoke all on public.city_vip_draws from anon, authenticated;
grant all on public.city_vip_draws to service_role;

create or replace function public.secure_draw_selection(
  p_entry_ids uuid[],
  p_user_ids uuid[],
  p_seat_numbers integer[],
  p_winner_count integer
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_count integer := coalesce(array_length(p_entry_ids,1),0);
  v_available integer[];
  v_remaining integer;
  v_limit numeric;
  v_candidate numeric;
  v_entropy bytea;
  v_pick integer;
  v_selected integer;
  v_selected_indexes integer[] := '{}';
  v_winner_entry_ids uuid[] := '{}';
  v_winner_user_ids uuid[] := '{}';
  v_winner_seat_numbers integer[] := '{}';
  v_entropy_parts text[] := '{}';
  v_winners jsonb := '[]'::jsonb;
  v_hash text;
  i integer;
begin
  if p_winner_count is null or p_winner_count < 1 or p_winner_count > v_count then
    raise exception 'Invalid winner count for eligible seats';
  end if;
  if array_length(p_user_ids,1) <> v_count or array_length(p_seat_numbers,1) <> v_count then
    raise exception 'Eligible seat arrays do not match';
  end if;

  select array_agg(n order by n) into v_available from generate_series(1,v_count) n;
  select encode(digest(string_agg(x.entry_id::text || ':' || x.seat_number::text,',' order by x.ord),'sha256'),'hex')
    into v_hash from unnest(p_entry_ids,p_seat_numbers) with ordinality as x(entry_id,seat_number,ord);

  for i in 1..p_winner_count loop
    v_remaining := array_length(v_available,1);
    v_limit := floor(4294967296::numeric/v_remaining)*v_remaining;
    loop
      v_entropy := gen_random_bytes(4);
      v_candidate := get_byte(v_entropy,0)::numeric*16777216
        + get_byte(v_entropy,1)::numeric*65536
        + get_byte(v_entropy,2)::numeric*256
        + get_byte(v_entropy,3)::numeric;
      exit when v_candidate < v_limit;
    end loop;
    v_entropy_parts := array_append(v_entropy_parts,encode(v_entropy,'hex'));
    v_pick := mod(v_candidate,v_remaining)::integer + 1;
    v_selected := v_available[v_pick];
    v_available := array_remove(v_available,v_selected);
    v_selected_indexes := array_append(v_selected_indexes,v_selected);
    v_winner_entry_ids := array_append(v_winner_entry_ids,p_entry_ids[v_selected]);
    v_winner_user_ids := array_append(v_winner_user_ids,p_user_ids[v_selected]);
    v_winner_seat_numbers := array_append(v_winner_seat_numbers,p_seat_numbers[v_selected]);
    v_winners := v_winners || jsonb_build_array(jsonb_build_object(
      'rank',i,'entry_id',p_entry_ids[v_selected],'user_id',p_user_ids[v_selected],
      'seat_number',p_seat_numbers[v_selected],'selection_index',v_selected-1
    ));
  end loop;

  return jsonb_build_object(
    'eligible_count',v_count,'eligible_entry_ids',p_entry_ids,
    'eligible_seat_numbers',p_seat_numbers,'eligible_set_sha256',v_hash,
    'winner_entry_ids',v_winner_entry_ids,'winner_user_ids',v_winner_user_ids,
    'winner_seat_numbers',v_winner_seat_numbers,'selection_indices',v_selected_indexes,
    'entropy_hex',array_to_string(v_entropy_parts,','),'winners',v_winners,
    'algorithm','pgcrypto-gen_random_bytes-uint32-rejection-without-replacement-v1'
  );
end;
$$;
revoke all on function public.secure_draw_selection(uuid[],uuid[],integer[],integer) from public, anon, authenticated;
grant execute on function public.secure_draw_selection(uuid[],uuid[],integer[],integer) to service_role;


alter table public.city_vip_config
  add column if not exists cash_equivalent_value numeric(14,2),
  add column if not exists prize_fulfillment_date date,
  add column if not exists prize_description text;
alter table public.merkato_vip_pools
  add column if not exists cash_equivalent_value numeric(14,2),
  add column if not exists prize_fulfillment_date date,
  add column if not exists prize_description text;


create or replace function public.execute_city_vip_draw(
  p_city_id text,
  p_pool_type text,
  p_period_start date default current_date
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_config public.city_vip_config%rowtype;
  v_period_start date;
  v_period_end date;
  v_entries uuid[];
  v_users uuid[];
  v_seats integer[];
  v_selection jsonb;
  v_winners jsonb := '[]'::jsonb;
  v_winner jsonb;
  v_rank integer := 0;
  v_count integer;
  v_winner_count integer;
  v_collection numeric(14,2);
  v_config_prize numeric(14,2);
  v_config_cash numeric(14,2);
  v_config_fulfillment date;
  v_config_description text;
  v_prize numeric;
  v_cash numeric;
  v_description text;
  v_first_user uuid;
  v_first_email text;
  v_first_name text;
  v_first_ticket text;
begin
  select * into v_config from public.city_vip_config
    where city_id=p_city_id and is_active=true for update;
  if not found then raise exception 'Active City VIP configuration not found'; end if;
  if p_pool_type='daily' then
    if not coalesce(v_config.daily_pool_enabled,false) then raise exception 'Daily City VIP is disabled for this city'; end if;
    v_config_prize := v_config.daily_prize;
    v_config_cash := v_config.daily_cash_equivalent;
    v_config_fulfillment := v_config.daily_fulfillment_date;
    v_winner_count := greatest(1,coalesce(v_config.daily_winner_count,1));
  elsif p_pool_type='weekly' then
    if not coalesce(v_config.weekly_pool_enabled,false) then raise exception 'Weekly City VIP is disabled for this city'; end if;
    v_config_prize := v_config.weekly_prize;
    v_config_cash := v_config.weekly_cash_equivalent;
    v_config_fulfillment := v_config.weekly_fulfillment_date;
    v_winner_count := greatest(1,coalesce(v_config.weekly_winner_count,1));
  elsif p_pool_type='monthly' then
    if not coalesce(v_config.monthly_pool_enabled,false) then raise exception 'Monthly City VIP is disabled for this city'; end if;
    v_config_prize := v_config.monthly_prize;
    v_config_cash := v_config.monthly_cash_equivalent;
    v_config_fulfillment := v_config.monthly_fulfillment_date;
    v_winner_count := greatest(1,coalesce(v_config.monthly_winner_count,1));
  else
    raise exception 'Unsupported City VIP draw period';
  end if;
  if v_config_prize is null or v_config_prize <= 0 or v_config_cash is null or v_config_cash <= 0
     or v_config_fulfillment is null or v_config_fulfillment < current_date then
    raise exception 'City VIP prize, cash equivalent and future fulfillment date must be configured before drawing';
  end if;

  if p_pool_type='daily' then
    v_period_start := p_period_start;
    v_period_end := v_period_start + 1;
  elsif p_pool_type='weekly' then
    v_period_start := date_trunc('week',p_period_start)::date;
    v_period_end := v_period_start + 7;
  elsif p_pool_type='monthly' then
    v_period_start := date_trunc('month',p_period_start)::date;
    v_period_end := (v_period_start + interval '1 month')::date;
  else
    raise exception 'Unsupported City VIP draw period';
  end if;
  if exists (select 1 from public.city_vip_draws where city_id=p_city_id and pool_type=p_pool_type and period_start=v_period_start) then
    raise exception 'A draw already exists for this City VIP period';
  end if;

  select array_agg(e.id order by e.id,e.seat_number),
         array_agg(e.user_id order by e.id,e.seat_number),
         array_agg(e.seat_number order by e.id,e.seat_number)
    into v_entries,v_users,v_seats
  from (
    select p.id,p.user_id,p.contribution_amount,s.seat_number
    from public.city_vip_participants p
    cross join lateral unnest(p.seat_numbers) as s(seat_number)
    where p.city=p_city_id and p.pool_type=p_pool_type and p.payment_status='verified'
      and p.ticket_number is not null and p.ticket_token is not null
      and p.created_at >= v_period_start::timestamptz and p.created_at < v_period_end::timestamptz
  ) e;
  v_count := coalesce(array_length(v_entries,1),0);
  select coalesce(sum(contribution_amount),0) into v_collection from public.city_vip_participants
    where city=p_city_id and pool_type=p_pool_type and payment_status='verified'
      and created_at >= v_period_start::timestamptz and created_at < v_period_end::timestamptz;
  if v_count=0 then raise exception 'No verified City VIP seats are eligible'; end if;
  if coalesce(v_collection,0) < coalesce(v_config_prize,0)*1.2 then
    raise exception 'City VIP period has not reached the required collection';
  end if;
    if v_count < v_winner_count then raise exception 'Not enough eligible seats for all winners'; end if;

  v_selection := public.secure_draw_selection(v_entries,v_users,v_seats,v_winner_count);
  for v_winner in select value from jsonb_array_elements(v_selection->'winners') loop
    v_rank := (v_winner->>'rank')::integer;
    v_prize := v_config_prize / v_winner_count;
    v_cash := v_config_cash / v_winner_count;
    v_description := coalesce(v_config.prize_description,'City VIP prize');
    v_winners := v_winners || jsonb_build_array(v_winner || jsonb_build_object(
      'prize_amount',v_prize,'cash_equivalent_value',v_cash,'prize_description',v_description,
      'fulfillment_date',v_config_fulfillment
    ));
    update public.city_vip_participants set is_winner=true where id=(v_winner->>'entry_id')::uuid;
    insert into public.winner_fulfillments(program_type,program_reference,winner_rank,user_id,entry_id,seat_number,prize_amount,cash_equivalent_value,prize_description,fulfillment_date)
      values('city',p_city_id || '|' || p_pool_type || '|' || v_period_start::text,v_rank,(v_winner->>'user_id')::uuid,(v_winner->>'entry_id')::uuid,(v_winner->>'seat_number')::integer,v_prize,v_cash,v_description,v_config_fulfillment);
  end loop;

  select p.user_id,p.user_email,p.user_name,p.ticket_number
    into v_first_user,v_first_email,v_first_name,v_first_ticket
  from public.city_vip_participants p where p.id=(v_winners->0->>'entry_id')::uuid;

  insert into public.city_vip_draws(
    city_id,pool_type,period_start,period_end,winner_id,winner_email,winner_name,
    prize_amount,ticket_number,random_seed,verification_hash,
    eligible_participant_ids,eligible_seat_numbers,eligible_ticket_count,
    eligible_set_sha256,entropy_hex,selection_indices,winners,algorithm
  ) values (
    p_city_id,p_pool_type,v_period_start,v_period_end,v_first_user,v_first_email,v_first_name,
    v_config_prize,v_first_ticket,v_selection->>'entropy_hex',v_selection->>'eligible_set_sha256',
    v_entries,v_seats,v_count,v_selection->>'eligible_set_sha256',
    v_selection->>'entropy_hex',array(select jsonb_array_elements_text(v_selection->'selection_indices')::integer),
    v_winners,v_selection->>'algorithm'
  );
  return jsonb_build_object('success',true,'city_id',p_city_id,'pool_type',p_pool_type,
    'period_start',v_period_start,'period_end',v_period_end,'winners',v_winners,
    'eligible_ticket_count',v_count,'eligible_set_sha256',v_selection->>'eligible_set_sha256',
    'entropy_hex',v_selection->>'entropy_hex','algorithm',v_selection->>'algorithm');
end;
$$;
revoke all on function public.execute_city_vip_draw(text,text,date) from public, anon, authenticated;
grant execute on function public.execute_city_vip_draw(text,text,date) to service_role;

create or replace function public.execute_merkato_vip_draw(p_pool_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_pool public.merkato_vip_pools%rowtype;
  v_entries uuid[];
  v_users uuid[];
  v_seats integer[];
  v_selection jsonb;
  v_winners jsonb := '[]'::jsonb;
  v_winner jsonb;
  v_rank integer := 0;
  v_count integer;
  v_winner_count integer;
  v_collection numeric(14,2);
  v_prize numeric;
  v_cash numeric;
  v_description text;
  v_first_user uuid;
  v_first_email text;
  v_first_name text;
  v_first_ticket text;
begin
  select * into v_pool from public.merkato_vip_pools where id=p_pool_id for update;
  if not found or v_pool.status <> 'active' then raise exception 'Active Merkato VIP pool not found'; end if;
  if v_pool.cash_equivalent_value is null or v_pool.cash_equivalent_value <= 0
     or v_pool.prize_fulfillment_date is null or v_pool.prize_fulfillment_date < current_date then
    raise exception 'Merkato VIP cash equivalent and future fulfillment date must be configured before drawing';
  end if;
  if exists (select 1 from public.merkato_vip_draws where pool_id=p_pool_id) then raise exception 'A draw already exists for this Merkato pool'; end if;

  select array_agg(e.id order by e.id,e.seat_number),
         array_agg(e.user_id order by e.id,e.seat_number),
         array_agg(e.seat_number order by e.id,e.seat_number)
    into v_entries,v_users,v_seats
  from (
    select p.id,p.user_id,p.contribution_amount,s.seat_number
    from public.merkato_vip_participants p
    cross join lateral unnest(p.seat_numbers) as s(seat_number)
    where p.tier=v_pool.tier and p.payment_status='verified'
      and p.ticket_number is not null and p.ticket_token is not null
  ) e;
  v_count := coalesce(array_length(v_entries,1),0);
  select coalesce(sum(contribution_amount),0) into v_collection from public.merkato_vip_participants
    where tier=v_pool.tier and payment_status='verified';
  if v_count=0 then raise exception 'No verified Merkato VIP seats are eligible'; end if;
  if coalesce(v_collection,0) < coalesce(v_pool.prize_amount,0)*1.2 then
    raise exception 'Merkato VIP pool has not reached the required collection';
  end if;
  v_winner_count := greatest(1,coalesce(v_pool.winner_count,1));
  if v_count < v_winner_count then raise exception 'Not enough eligible seats for all winners'; end if;

  v_selection := public.secure_draw_selection(v_entries,v_users,v_seats,v_winner_count);
  for v_winner in select value from jsonb_array_elements(v_selection->'winners') loop
    v_rank := (v_winner->>'rank')::integer;
    if jsonb_array_length(v_pool.prize_structure)=v_winner_count then
      v_prize := (v_pool.prize_structure->(v_rank-1)->>'prize_amount')::numeric;
      v_cash := (v_pool.prize_structure->(v_rank-1)->>'cash_equivalent_value')::numeric;
      v_description := v_pool.prize_structure->(v_rank-1)->>'prize_description';
    else
      v_prize := v_pool.prize_amount / v_winner_count;
      v_cash := coalesce(v_pool.cash_equivalent_value,v_pool.prize_amount) / v_winner_count;
      v_description := coalesce(v_pool.prize_description,v_pool.name);
    end if;
    v_winners := v_winners || jsonb_build_array(v_winner || jsonb_build_object(
      'prize_amount',v_prize,'cash_equivalent_value',v_cash,'prize_description',v_description,
      'fulfillment_date',v_pool.prize_fulfillment_date
    ));
    update public.merkato_vip_participants set is_winner=true where id=(v_winner->>'entry_id')::uuid;
    insert into public.winner_fulfillments(program_type,program_reference,winner_rank,user_id,entry_id,seat_number,prize_amount,cash_equivalent_value,prize_description,fulfillment_date)
      values('merkato',p_pool_id::text,v_rank,(v_winner->>'user_id')::uuid,(v_winner->>'entry_id')::uuid,(v_winner->>'seat_number')::integer,v_prize,v_cash,v_description,v_pool.prize_fulfillment_date);
  end loop;

  select p.user_id,p.user_email,p.user_name,p.ticket_number
    into v_first_user,v_first_email,v_first_name,v_first_ticket
  from public.merkato_vip_participants p where p.id=(v_winners->0->>'entry_id')::uuid;

  insert into public.merkato_vip_draws(
    pool_id,winner_id,winner_email,winner_name,prize_amount,ticket_number,
    random_seed,verification_hash,eligible_participant_ids,eligible_seat_numbers,
    eligible_ticket_count,eligible_set_sha256,entropy_hex,selection_indices,winners,algorithm
  ) values (
    p_pool_id,v_first_user,v_first_email,v_first_name,v_pool.prize_amount,v_first_ticket,
    v_selection->>'entropy_hex',v_selection->>'eligible_set_sha256',v_entries,v_seats,
    v_count,v_selection->>'eligible_set_sha256',v_selection->>'entropy_hex',
    array(select jsonb_array_elements_text(v_selection->'selection_indices')::integer),
    v_winners,v_selection->>'algorithm'
  );
  update public.merkato_vip_pools set status='completed',winner_id=v_first_user,
    winner_name=v_first_name,draw_time=now(),updated_at=now() where id=p_pool_id;
  return jsonb_build_object('success',true,'pool_id',p_pool_id,'tier',v_pool.tier,
    'winners',v_winners,'eligible_ticket_count',v_count,
    'eligible_set_sha256',v_selection->>'eligible_set_sha256',
    'entropy_hex',v_selection->>'entropy_hex','algorithm',v_selection->>'algorithm');
end;
$$;
revoke all on function public.execute_merkato_vip_draw(uuid) from public, anon, authenticated;
grant execute on function public.execute_merkato_vip_draw(uuid) to service_role;


-- City VIP has one row per city, with separate settings for each recurring period.
alter table public.city_vip_config
  add column if not exists daily_cash_equivalent numeric(14,2),
  add column if not exists daily_fulfillment_date date,
  add column if not exists daily_winner_count integer not null default 1,
  add column if not exists weekly_cash_equivalent numeric(14,2),
  add column if not exists weekly_fulfillment_date date,
  add column if not exists weekly_winner_count integer not null default 1,
  add column if not exists monthly_cash_equivalent numeric(14,2),
  add column if not exists monthly_fulfillment_date date,
  add column if not exists monthly_winner_count integer not null default 1;


create table if not exists public.winner_fulfillments (
  id uuid primary key default gen_random_uuid(),
  program_type text not null check (program_type in ('regular','city','merkato')),
  program_reference text not null,
  winner_rank integer not null,
  user_id uuid not null references auth.users(id) on delete restrict,
  entry_id uuid not null,
  seat_number integer not null,
  prize_amount numeric(14,2) not null,
  cash_equivalent_value numeric(14,2) not null,
  prize_description text,
  fulfillment_date date not null,
  winner_choice text check (winner_choice in ('product','cash')),
  status text not null default 'pending' check (status in ('pending','in_progress','fulfilled','delayed','cancelled')),
  evidence_url text,
  admin_note text,
  selected_at timestamptz,
  fulfilled_at timestamptz,
  updated_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  unique(program_type,program_reference,winner_rank)
);
alter table public.winner_fulfillments enable row level security;
drop policy if exists "Winners read their own fulfillment records" on public.winner_fulfillments;
create policy "Winners read their own fulfillment records" on public.winner_fulfillments
for select to authenticated using (user_id=auth.uid());
revoke insert,update,delete on public.winner_fulfillments from anon,authenticated;
grant all on public.winner_fulfillments to service_role;
create index if not exists winner_fulfillments_user_status_idx
  on public.winner_fulfillments(user_id,status);


-- Agent referral links are issued only to approved agents.
alter table public.agents add column if not exists referral_code text;
create unique index if not exists agents_referral_code_uidx
  on public.agents(referral_code) where referral_code is not null;
create or replace function public.assign_agent_referral_code()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.is_approved = true and (new.referral_code is null or btrim(new.referral_code)='') then
    new.referral_code := 'AG' || upper(substr(encode(gen_random_bytes(6),'hex'),1,8));
  end if;
  return new;
end;
$$;
drop trigger if exists agents_assign_referral_code on public.agents;
create trigger agents_assign_referral_code
before insert or update of is_approved on public.agents
for each row execute function public.assign_agent_referral_code();
update public.agents set referral_code='AG' || upper(substr(encode(gen_random_bytes(6),'hex'),1,8))
where is_approved=true and (referral_code is null or btrim(referral_code)='');

alter table public.agent_referrals add column if not exists referral_record_id uuid references public.referrals(id);
create index if not exists agent_referrals_customer_program_idx
  on public.agent_referrals(customer_id,program_type,is_active,assigned_at desc);

alter table public.commissions add column if not exists payment_id uuid;
alter table public.referral_earnings add column if not exists payment_id uuid;
alter table public.platform_earnings add column if not exists payment_id uuid;
alter table public.charity_transactions add column if not exists payment_id uuid;
create unique index if not exists commissions_payment_uidx on public.commissions(payment_id) where payment_id is not null;
create unique index if not exists referral_earnings_payment_uidx on public.referral_earnings(payment_id) where payment_id is not null;
create unique index if not exists platform_earnings_payment_uidx on public.platform_earnings(payment_id) where payment_id is not null;
create unique index if not exists charity_transactions_payment_uidx on public.charity_transactions(payment_id) where payment_id is not null;

create table if not exists public.pool_financial_allocations (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null unique,
  pool_id uuid references public.pools(id),
  program_type text not null,
  participant_user_id uuid not null references auth.users(id),
  referral_id uuid references public.agent_referrals(id),
  referrer_id uuid references auth.users(id),
  paid_amount numeric(14,2) not null,
  gross_commission numeric(14,2) not null,
  charity_amount numeric(14,2) not null,
  net_commission numeric(14,2) not null,
  referrer_share numeric(14,2) not null,
  platform_share numeric(14,2) not null,
  created_at timestamptz not null default now()
);
alter table public.pool_financial_allocations enable row level security;
revoke all on public.pool_financial_allocations from anon,authenticated;
grant all on public.pool_financial_allocations to service_role;

create or replace function public.allocate_pool_commission(
  p_payment_id uuid,
  p_pool_id uuid,
  p_user_id uuid,
  p_amount numeric,
  p_program_type text default 'regular',
  p_city_code text default null
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_referral public.agent_referrals%rowtype;
  v_referral_id uuid;
  v_referrer_id uuid;
  v_gross numeric(14,2);
  v_charity numeric(14,2);
  v_net numeric(14,2);
  v_referrer_share numeric(14,2);
  v_platform_share numeric(14,2);
begin
  if p_amount is null or p_amount <= 0 then raise exception 'Invalid contribution amount'; end if;
  if exists(select 1 from public.pool_financial_allocations where payment_id=p_payment_id) then
    return (select jsonb_build_object('success',true,'already_allocated',true,'allocation_id',id)
      from public.pool_financial_allocations where payment_id=p_payment_id);
  end if;

  select * into v_referral from public.agent_referrals
    where customer_id=p_user_id and is_active=true
      and (program_type is null or program_type=p_program_type or program_type='all')
      and (pool_id is null or pool_id=p_pool_id)
      and (city_code is null or city_code=p_city_code)
      and agent_id is not null and agent_id<>p_user_id
    order by assigned_at desc limit 1 for update;
  if found then
    v_referral_id := v_referral.id;
    v_referrer_id := v_referral.agent_id;
  end if;

  -- The paid amount includes prize value plus 20% gross commission.
  v_gross := round(p_amount * (20.0/120.0),2);
  v_charity := round(v_gross * 0.02,2);
  v_net := v_gross - v_charity;
  v_referrer_share := case when v_referrer_id is not null then round(v_net*0.50,2) else 0 end;
  v_platform_share := v_net - v_referrer_share;

  insert into public.pool_financial_allocations(
    payment_id,pool_id,program_type,participant_user_id,referral_id,referrer_id,
    paid_amount,gross_commission,charity_amount,net_commission,referrer_share,platform_share
  ) values(
    p_payment_id,p_pool_id,p_program_type,p_user_id,v_referral_id,v_referrer_id,
    p_amount,v_gross,v_charity,v_net,v_referrer_share,v_platform_share
  );

  insert into public.charity_transactions(payment_id,amount,source,user_id,contribution_id,status)
    values(p_payment_id,v_charity,'contribution_2_percent',p_user_id,p_payment_id,'pending')
    on conflict (payment_id) where payment_id is not null do nothing;

  if v_referrer_id is not null and v_referrer_share > 0 then
    if v_referral.referral_record_id is null then
      select id into v_referral_id from public.referrals
        where referrer_id=v_referrer_id and referred_user_id=p_user_id
        order by created_at desc limit 1;
    else
      v_referral_id := v_referral.referral_record_id;
    end if;
    if v_referral_id is not null then
      insert into public.referral_earnings(payment_id,user_id,referral_id,type,amount,description)
        values(p_payment_id,v_referrer_id,v_referral_id,'pool_contribution',v_referrer_share,
          '50% of post-charity commission on verified ' || p_program_type || ' contribution');
      update public.referrals set status='confirmed',amount=coalesce(amount,0)+p_amount,confirmed_at=now()
        where id=v_referral_id;
    end if;
    insert into public.commissions(payment_id,user_id,pool_id,commission_amount,role,status)
      values(p_payment_id,v_referrer_id,p_pool_id,v_referrer_share,'agent','pending');
    update public.agent_referrals set
      first_contribution_amount=coalesce(first_contribution_amount,p_amount),
      total_contribution_amount=coalesce(total_contribution_amount,0)+p_amount,
      last_activity_at=now()
    where id=v_referral_id;
  end if;

  insert into public.platform_earnings(payment_id,pool_id,amount,rate,source,status)
    values(p_payment_id,p_pool_id,v_platform_share,
      case when p_amount>0 then round((v_platform_share/p_amount)*100,4) else 0 end,
      p_program_type || '_pool_commission','pending');

  return jsonb_build_object(
    'success',true,'gross_commission',v_gross,'charity_amount',v_charity,
    'net_commission',v_net,'referrer_share',v_referrer_share,
    'platform_share',v_platform_share,'referrer_id',v_referrer_id
  );
end;
$$;
revoke all on function public.allocate_pool_commission(uuid,uuid,uuid,numeric,text,text) from public,anon,authenticated;
grant execute on function public.allocate_pool_commission(uuid,uuid,uuid,numeric,text,text) to service_role;


-- Final Chapa finalizer: atomically book the verified contribution and its commission/charity split.
create or replace function public.finalize_chapa_payment(
  p_tx_ref text,
  p_provider_status text,
  p_provider_amount numeric,
  p_provider_currency text,
  p_provider_reference text,
  p_provider_payload jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_tx public.payment_transactions%rowtype;
  v_contribution_id uuid;
  v_ticket_number text;
  v_ticket_token uuid;
  v_updated_seats integer;
  v_allocation jsonb;
begin
  select * into v_tx from public.payment_transactions where tx_ref=p_tx_ref for update;
  if not found then raise exception 'Unknown payment transaction'; end if;
  if v_tx.status='completed' then
    return jsonb_build_object('success',true,'already_finalized',true,'contribution_id',v_tx.contribution_id);
  end if;
  if p_provider_status<>'success' or upper(coalesce(p_provider_currency,''))<>'ETB'
     or round(coalesce(p_provider_amount,0),2)<>round(v_tx.amount,2) then
    update public.payment_transactions set status='failed',provider_reference=p_provider_reference,provider_payload=p_provider_payload where id=v_tx.id;
    update public.pool_seats set status='available',reserved_by=null,reserved_until=null,reserved_at=null,updated_at=now()
      where pool_id=v_tx.pool_id and seat_number=any(v_tx.seat_numbers) and status='reserved' and reserved_by=v_tx.user_id;
    return jsonb_build_object('success',false,'error','Provider payment status, currency, or amount mismatch');
  end if;
  if cardinality(v_tx.seat_numbers)<1 then raise exception 'No seats are reserved for this payment'; end if;

  v_ticket_number := 'PH-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,12));
  v_ticket_token := gen_random_uuid();
  insert into public.contributions(user_id,pool_id,amount,status,tx_ref,ticket_number,ticket_token,verified_at,seat_numbers)
    values(v_tx.user_id,v_tx.pool_id,v_tx.amount,'completed',v_tx.tx_ref,v_ticket_number,v_ticket_token,now(),v_tx.seat_numbers)
    returning id into v_contribution_id;

  update public.pool_seats set status='taken',user_id=v_tx.user_id,reserved_by=null,
    reserved_until=null,contribution_id=v_contribution_id,updated_at=now()
    where pool_id=v_tx.pool_id and seat_number=any(v_tx.seat_numbers)
      and status='reserved' and reserved_by=v_tx.user_id;
  get diagnostics v_updated_seats=row_count;
  if v_updated_seats<>cardinality(v_tx.seat_numbers) then
    raise exception 'Seat reservation expired or changed before payment finalization';
  end if;

  update public.pools set current_amount=coalesce(current_amount,0)+v_tx.amount where id=v_tx.pool_id;
  v_allocation := public.allocate_pool_commission(v_contribution_id,v_tx.pool_id,v_tx.user_id,v_tx.amount,'regular',null);
  update public.payment_transactions set status='completed',provider_reference=p_provider_reference,
    provider_payload=p_provider_payload,contribution_id=v_contribution_id,verified_at=now() where id=v_tx.id;

  return jsonb_build_object('success',true,'already_finalized',false,
    'contribution_id',v_contribution_id,'ticket_number',v_ticket_number,
    'seat_numbers',v_tx.seat_numbers,'commission_allocation',v_allocation);
end;
$$;
revoke all on function public.finalize_chapa_payment(text,text,numeric,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.finalize_chapa_payment(text,text,numeric,text,text,jsonb) to service_role;


alter table public.agents
  add column if not exists program_type text not null default 'all',
  add column if not exists city_code text;


alter table public.shops
  add column if not exists prize_structure jsonb not null default '[]'::jsonb,
  add column if not exists winner_id uuid references auth.users(id),
  add column if not exists drawn_at timestamptz;
alter table public.shop_tickets
  add column if not exists ticket_token uuid,
  add column if not exists is_winner boolean not null default false;
alter table public.winner_fulfillments drop constraint if exists winner_fulfillments_program_type_check;
alter table public.winner_fulfillments add constraint winner_fulfillments_program_type_check
  check (program_type in ('regular','city','merkato','shop'));

create table if not exists public.shop_draws (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null unique references public.shops(id) on delete restrict,
  drawn_at timestamptz not null default now(),
  eligible_ticket_count integer not null,
  eligible_ticket_ids uuid[] not null,
  eligible_seat_numbers integer[] not null,
  eligible_user_ids uuid[] not null,
  eligible_set_sha256 text not null,
  entropy_hex text not null,
  selection_indices integer[] not null,
  winners jsonb not null,
  algorithm text not null
);
alter table public.shop_draws enable row level security;
revoke all on public.shop_draws from anon,authenticated;
grant all on public.shop_draws to service_role;

create table if not exists public.shop_winners (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete restrict,
  winner_rank integer not null,
  ticket_id uuid not null references public.shop_tickets(id) on delete restrict,
  user_id uuid not null references auth.users(id),
  seat_number integer not null,
  prize_amount numeric(14,2) not null,
  cash_equivalent_value numeric(14,2) not null,
  prize_description text,
  fulfillment_date date not null,
  created_at timestamptz not null default now(),
  unique(shop_id,winner_rank)
);
alter table public.shop_winners enable row level security;
revoke all on public.shop_winners from anon,authenticated;
grant all on public.shop_winners to service_role;

create or replace function public.execute_shop_draw(p_shop_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop public.shops%rowtype;
  v_ticket_ids uuid[];
  v_user_ids uuid[];
  v_seat_numbers integer[];
  v_selection jsonb;
  v_winners jsonb := '[]'::jsonb;
  v_item jsonb;
  v_rank integer;
  v_prize numeric(14,2);
  v_cash numeric(14,2);
  v_description text;
  v_count integer;
  v_target numeric(14,2);
  v_collected numeric(14,2);
begin
  select * into v_shop from public.shops where id=p_shop_id for update;
  if not found or v_shop.status<>'active' then raise exception 'Active shop offer not found'; end if;
  if coalesce(v_shop.offers_paused,false) or v_shop.platform_fee_status='due' then
    raise exception 'Shop offer is paused until its platform fee is verified';
  end if;
  if exists(select 1 from public.shop_draws where shop_id=p_shop_id) then raise exception 'This shop offer has already been drawn'; end if;
  v_target := v_shop.contribution_amount * v_shop.total_seats;
  select coalesce(sum(contribution_amount),0) into v_collected from public.shop_tickets
    where shop_id=p_shop_id and payment_status='verified';
  if v_collected < v_target then raise exception 'Shop offer has not reached its full target'; end if;

  select array_agg(id order by seat_number),array_agg(user_id order by seat_number),array_agg(seat_number order by seat_number)
    into v_ticket_ids,v_user_ids,v_seat_numbers
    from public.shop_tickets
    where shop_id=p_shop_id and payment_status='verified' and ticket_token is not null;
  v_count:=coalesce(array_length(v_ticket_ids,1),0);
  if v_count<coalesce(v_shop.number_of_winners,1) then raise exception 'Not enough verified seats for all published winners'; end if;

  v_selection:=public.secure_draw_selection(v_ticket_ids,v_user_ids,v_seat_numbers,greatest(1,coalesce(v_shop.number_of_winners,1)));
  for v_item in select value from jsonb_array_elements(v_selection->'winners') loop
    v_rank:=(v_item->>'rank')::integer;
    if jsonb_array_length(v_shop.prize_structure)=coalesce(v_shop.number_of_winners,1) then
      v_prize:=(v_shop.prize_structure->(v_rank-1)->>'prize_amount')::numeric;
      v_cash:=(v_shop.prize_structure->(v_rank-1)->>'cash_equivalent_value')::numeric;
      v_description:=v_shop.prize_structure->(v_rank-1)->>'prize_description';
    else
      v_prize:=v_shop.prize_value/greatest(1,v_shop.number_of_winners);
      v_cash:=coalesce(v_shop.cash_equivalent_value,v_shop.prize_value)/greatest(1,v_shop.number_of_winners);
      v_description:=coalesce(v_shop.prize_description,v_shop.shop_name);
    end if;
    v_winners:=v_winners||jsonb_build_array(v_item||jsonb_build_object(
      'prize_amount',v_prize,'cash_equivalent_value',v_cash,'prize_description',v_description,
      'fulfillment_date',v_shop.prize_fulfillment_date
    ));
    update public.shop_tickets set is_winner=true where id=(v_item->>'entry_id')::uuid;
    insert into public.shop_winners(shop_id,winner_rank,ticket_id,user_id,seat_number,prize_amount,cash_equivalent_value,prize_description,fulfillment_date)
      values(p_shop_id,v_rank,(v_item->>'entry_id')::uuid,(v_item->>'user_id')::uuid,(v_item->>'seat_number')::integer,v_prize,v_cash,v_description,v_shop.prize_fulfillment_date);
    insert into public.winner_fulfillments(program_type,program_reference,winner_rank,user_id,entry_id,seat_number,prize_amount,cash_equivalent_value,prize_description,fulfillment_date)
      values('shop',p_shop_id::text,v_rank,(v_item->>'user_id')::uuid,(v_item->>'entry_id')::uuid,(v_item->>'seat_number')::integer,v_prize,v_cash,v_description,v_shop.prize_fulfillment_date);
  end loop;

  insert into public.shop_draws(shop_id,eligible_ticket_count,eligible_ticket_ids,eligible_seat_numbers,eligible_user_ids,eligible_set_sha256,entropy_hex,selection_indices,winners,algorithm)
    values(p_shop_id,v_count,v_ticket_ids,v_seat_numbers,v_user_ids,v_selection->>'eligible_set_sha256',
      v_selection->>'entropy_hex',array(select jsonb_array_elements_text(v_selection->'selection_indices')::integer),
      v_winners,v_selection->>'algorithm');
  update public.shops set status='completed',winner_id=(v_winners->0->>'user_id')::uuid,drawn_at=now() where id=p_shop_id;
  return jsonb_build_object('success',true,'shop_id',p_shop_id,'winners',v_winners,
    'eligible_ticket_count',v_count,'eligible_set_sha256',v_selection->>'eligible_set_sha256',
    'entropy_hex',v_selection->>'entropy_hex','algorithm',v_selection->>'algorithm');
end;
$$;
revoke all on function public.execute_shop_draw(uuid) from public,anon,authenticated;
grant execute on function public.execute_shop_draw(uuid) to service_role;

alter table public.pools
  add column if not exists featured_by uuid references auth.users(id),
  add column if not exists featured_at timestamptz,
  add column if not exists feature_note text;
