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
