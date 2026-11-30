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
  expires_at timestamptz not null default (now() + interval '15 minutes')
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
        reserved_until = now() + interval '15 minutes',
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
