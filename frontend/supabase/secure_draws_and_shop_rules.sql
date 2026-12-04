-- Secure, auditable winner draws for Regular, City VIP, Merkato VIP and independent shops.
-- Run after manual_payment_seat_rpcs.sql and referral_commission_withdrawals.sql.

begin;
-- Additive fields required by the current pool creation API and audited draw flow.
alter table public.pools
  add column if not exists required_collection numeric(14,2) not null default 0,
  add column if not exists gross_commission_amount numeric(14,2) not null default 0,
  add column if not exists charity_amount numeric(14,2) not null default 0,
  add column if not exists net_commission_amount numeric(14,2) not null default 0,
  add column if not exists cash_equivalent_value numeric(14,2) not null default 0,
  add column if not exists prize_fulfillment_date date,
  add column if not exists prize_description text,
  add column if not exists banner_url text,
  add column if not exists city text,
  add column if not exists number_of_winners integer not null default 1,
  add column if not exists prize_structure jsonb not null default '[]'::jsonb;

alter table public.pools
  drop constraint if exists pools_number_of_winners_check;
alter table public.pools
  add constraint pools_number_of_winners_check
  check (number_of_winners between 1 and 100);

alter table public.pools
  drop constraint if exists pools_prize_structure_array_check;
alter table public.pools
  add constraint pools_prize_structure_array_check
  check (jsonb_typeof(prize_structure) = 'array');



create table if not exists public.draw_audit_logs (
  id uuid primary key default gen_random_uuid(),
  program_type text not null check (program_type in ('regular','city','merkato','shop')),
  pool_id uuid,
  city_id text,
  pool_type text,
  period_start date,
  shop_id uuid,
  drawn_by uuid not null references auth.users(id),
  random_seed text not null,
  verification_hash text not null,
  eligible_ticket_count integer not null default 0,
  winner_count integer not null default 0,
  result jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create unique index if not exists draw_audit_regular_pool_once_uidx
  on public.draw_audit_logs(pool_id) where program_type = 'regular' and pool_id is not null;
create unique index if not exists draw_audit_merkato_pool_once_uidx
  on public.draw_audit_logs(pool_id) where program_type = 'merkato' and pool_id is not null;
create unique index if not exists draw_audit_city_period_once_uidx
  on public.draw_audit_logs(city_id, pool_type, period_start) where program_type = 'city';
create index if not exists draw_audit_shop_created_idx
  on public.draw_audit_logs(shop_id, created_at desc) where program_type = 'shop';

create table if not exists public.pool_winners (
  id uuid primary key default gen_random_uuid(),
  draw_audit_id uuid not null references public.draw_audit_logs(id),
  pool_id uuid not null references public.pools(id),
  participant_id uuid not null references public.regular_pool_participants(id),
  user_id uuid not null references public.profiles(id),
  winner_rank integer not null default 1,
  ticket_number text not null,
  seat_number integer not null,
  prize_amount numeric not null,
  random_seed text not null,
  verification_hash text not null,
  created_at timestamptz not null default now(),
  unique (pool_id, winner_rank),
  unique (draw_audit_id, winner_rank)
);

alter table public.pool_winners
  add column if not exists prize_description text,
  add column if not exists cash_equivalent_value numeric(14,2) not null default 0;

create table if not exists public.city_vip_draws (
  id uuid primary key default gen_random_uuid(),
  draw_audit_id uuid not null references public.draw_audit_logs(id),
  city_id text not null,
  pool_type text not null check (pool_type in ('daily','weekly','monthly')),
  period_start date not null,
  participant_id uuid not null references public.city_vip_participants(id),
  user_id uuid not null references public.profiles(id),
  winner_name text,
  winner_email text,
  ticket_number text not null,
  seat_number integer not null,
  prize_amount numeric not null,
  random_seed text not null,
  verification_hash text not null,
  drawn_at timestamptz not null default now(),
  unique (city_id, pool_type, period_start)
);

alter table public.merkato_vip_draws
  add column if not exists draw_audit_id uuid references public.draw_audit_logs(id),
  add column if not exists participant_id uuid references public.merkato_vip_participants(id),
  add column if not exists seat_number integer,
  add column if not exists winner_rank integer not null default 1,
  add column if not exists eligible_ticket_count integer not null default 0;

create unique index if not exists merkato_vip_draws_pool_rank_uidx
  on public.merkato_vip_draws(pool_id, winner_rank);

alter table public.shop_draws
  add column if not exists draw_audit_id uuid references public.draw_audit_logs(id),
  add column if not exists winner_ticket_id uuid references public.shop_tickets(id),
  add column if not exists winner_ticket_number text,
  add column if not exists random_seed text,
  add column if not exists verification_hash text,
  add column if not exists eligible_ticket_count integer not null default 0;
alter table public.shop_draws
  add column if not exists winner_rank integer not null default 1;

create unique index if not exists shop_draws_shop_rank_uidx
  on public.shop_draws(shop_id, winner_rank)
  where shop_id is not null;

alter table public.pools
  add column if not exists drawn_at timestamptz,
  add column if not exists draw_audit_id uuid references public.draw_audit_logs(id);

alter table public.city_vip_participants
  add column if not exists is_winner boolean not null default false;

-- Independent-shop settings: shop owners may configure their own optional commission.
alter table public.shops
  add column if not exists offers_paused boolean not null default false,
  add column if not exists ticket_price numeric not null default 0,
  add column if not exists commission_strategy text not null default 'none',
  add column if not exists commission_value numeric not null default 0,
  add column if not exists total_collected numeric not null default 0,
  add column if not exists fee_cycle_collected numeric not null default 0,
  add column if not exists platform_fee_rate numeric not null default 5,
  add column if not exists platform_fee_threshold numeric not null default 100000,
  add column if not exists platform_fee_due numeric not null default 0,
  add column if not exists platform_fee_paid numeric not null default 0,
  add column if not exists platform_fee_status text not null default 'not_due';

alter table public.shops
  drop constraint if exists shops_commission_strategy_check;
alter table public.shops
  add constraint shops_commission_strategy_check
  check (commission_strategy = any (array['none','percentage','fixed']::text[]));

alter table public.shops
  drop constraint if exists shops_commission_value_check;
alter table public.shops
  add constraint shops_commission_value_check
  check (commission_value >= 0 and (commission_strategy <> 'percentage' or commission_value <= 100));

alter table public.shops
  drop constraint if exists shops_platform_fee_status_check;
alter table public.shops
  add constraint shops_platform_fee_status_check
  check (platform_fee_status = any (array['not_due','due','paid']::text[]));

alter table public.shop_tickets
  add column if not exists base_amount numeric,
  add column if not exists commission_amount numeric not null default 0;

-- Independent shops pay a 5% platform fee on the verified collection cycle after the ETB 100,000 threshold.
create or replace function public.record_shop_collection_and_platform_fee()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_fee_cycle numeric;
  v_threshold numeric;
  v_rate numeric;
begin
  if new.payment_status <> 'verified'
     or (tg_op = 'UPDATE' and old.payment_status is not distinct from 'verified') then
    return new;
  end if;

  select fee_cycle_collected, platform_fee_threshold, platform_fee_rate
    into v_fee_cycle, v_threshold, v_rate
  from public.shops
  where id = new.shop_id
  for update;

  if not found then
    raise exception 'Shop was not found for verified ticket';
  end if;

  v_fee_cycle := coalesce(v_fee_cycle, 0) + coalesce(new.contribution_amount, 0);

  update public.shops
  set total_collected = coalesce(total_collected, 0) + coalesce(new.contribution_amount, 0),
      fee_cycle_collected = v_fee_cycle,
      platform_fee_status = case
        when platform_fee_status = 'due' then 'due'
        when v_fee_cycle >= v_threshold then 'due'
        else platform_fee_status
      end,
      platform_fee_due = case
        when v_fee_cycle >= v_threshold then round(v_fee_cycle * v_rate / 100, 2)
        else platform_fee_due
      end,
      offers_paused = case when v_fee_cycle >= v_threshold then true else offers_paused end,
      updated_at = now()
  where id = new.shop_id;

  return new;
end;
$function$;

drop trigger if exists record_shop_collection_and_platform_fee_trigger on public.shop_tickets;
create trigger record_shop_collection_and_platform_fee_trigger
after insert or update of payment_status on public.shop_tickets
for each row execute function public.record_shop_collection_and_platform_fee();

-- Shop owners may change their own commission strategy, but never platform fee or approval controls.
create or replace function public.protect_shop_platform_fields()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
begin
  if auth.uid() = old.owner_id and not public.is_admin(auth.uid()) then
    -- Platform-controlled balances, thresholds, approval status and counters are never owner-editable.
    new.platform_fee_rate := old.platform_fee_rate;
    new.platform_fee_threshold := old.platform_fee_threshold;
    new.platform_fee_due := old.platform_fee_due;
    new.platform_fee_paid := old.platform_fee_paid;
    new.platform_fee_status := old.platform_fee_status;
    new.fee_cycle_collected := old.fee_cycle_collected;
    new.total_collected := old.total_collected;
    new.offers_paused := old.offers_paused;
    new.status := old.status;
    new.total_participants := old.total_participants;
    new.total_winners := old.total_winners;

    -- Once the first ticket is created, freeze the published offer and payment terms.
    if exists (select 1 from public.shop_tickets where shop_id = old.id) then
      new.shop_name := old.shop_name;
      new.shop_username := old.shop_username;
      new.description := old.description;
      new.prize_type := old.prize_type;
      new.prize_value := old.prize_value;
      new.prize_name := old.prize_name;
      new.prize_description := old.prize_description;
      new.city := old.city;
      new.category := old.category;
      new.offer_type := old.offer_type;
      new.contribution_amount := old.contribution_amount;
      new.ticket_price := old.ticket_price;
      new.total_seats := old.total_seats;
      new.number_of_winners := old.number_of_winners;
      new.cash_equivalent_value := old.cash_equivalent_value;
      new.prize_fulfillment_date := old.prize_fulfillment_date;
      new.merkato_area := old.merkato_area;
      new.customer_commission_rate := old.customer_commission_rate;
      new.commission_strategy := old.commission_strategy;
      new.commission_value := old.commission_value;
      new.bank_name := old.bank_name;
      new.bank_account := old.bank_account;
      new.bank_account_name := old.bank_account_name;
      new.telebirr_number := old.telebirr_number;
      new.payment_instructions := old.payment_instructions;
    end if;
  end if;
  return new;
end;
$function$;

drop trigger if exists protect_shop_platform_fields_trigger on public.shops;
create trigger protect_shop_platform_fields_trigger
before update on public.shops
for each row execute function public.protect_shop_platform_fields();

-- Read policies needed by the admin draw console and by shop owners' private dashboards.
drop policy if exists city_vip_config_select_admin on public.city_vip_config;
create policy city_vip_config_select_admin
on public.city_vip_config for select to authenticated
using (public.is_admin(auth.uid()));

drop policy if exists merkato_vip_pools_select_admin on public.merkato_vip_pools;
create policy merkato_vip_pools_select_admin
on public.merkato_vip_pools for select to authenticated
using (public.is_admin(auth.uid()));

drop policy if exists shops_select_owner_admin on public.shops;
create policy shops_select_owner_admin
on public.shops for select to authenticated
using (public.is_admin(auth.uid()) or owner_id = auth.uid());

drop policy if exists shops_update_owner_admin on public.shops;
create policy shops_update_owner_admin
on public.shops for update to authenticated
using (public.is_admin(auth.uid()) or owner_id = auth.uid())
with check (public.is_admin(auth.uid()) or owner_id = auth.uid());

drop policy if exists shop_tickets_select_owner_admin on public.shop_tickets;
create policy shop_tickets_select_owner_admin
on public.shop_tickets for select to authenticated
using (
  public.is_admin(auth.uid())
  or exists (select 1 from public.shops s where s.id = shop_tickets.shop_id and s.owner_id = auth.uid())
);

drop policy if exists shop_draws_select_owner_admin on public.shop_draws;
create policy shop_draws_select_owner_admin
on public.shop_draws for select to authenticated
using (
  public.is_admin(auth.uid())
  or exists (select 1 from public.shops s where s.id = shop_draws.shop_id and s.owner_id = auth.uid())
);

alter table public.draw_audit_logs enable row level security;
alter table public.pool_winners enable row level security;
alter table public.city_vip_draws enable row level security;

drop policy if exists draw_audit_logs_select_admin on public.draw_audit_logs;
create policy draw_audit_logs_select_admin
on public.draw_audit_logs for select to authenticated
using (public.is_admin(auth.uid()));

drop policy if exists pool_winners_select_admin on public.pool_winners;
create policy pool_winners_select_admin
on public.pool_winners for select to authenticated
using (public.is_admin(auth.uid()));

drop policy if exists city_vip_draws_select_admin on public.city_vip_draws;
create policy city_vip_draws_select_admin
on public.city_vip_draws for select to authenticated
using (public.is_admin(auth.uid()));

drop policy if exists merkato_vip_draws_select_admin on public.merkato_vip_draws;
create policy merkato_vip_draws_select_admin
on public.merkato_vip_draws for select to authenticated
using (public.is_admin(auth.uid()));

-- A deterministic SHA-256 ranking from a cryptographically random seed makes every draw auditable.
create or replace function public.execute_pool_draw(p_pool_id uuid, p_admin_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $function$
declare
  v_pool public.pools%rowtype;
  v_seed text;
  v_audit_id uuid;
  v_verified_total numeric(14,2);
  v_required_collection numeric(14,2);
  v_eligible_count integer;
  v_distinct_users integer;
  v_winner_count integer;
  v_rank integer := 0;
  v_winner record;
  v_prize_entry jsonb;
  v_prize_amount numeric(14,2);
  v_cash_value numeric(14,2);
  v_prize_description text;
  v_winner_hash text;
  v_winners jsonb := '[]'::jsonb;
  v_winner_ids jsonb := '[]'::jsonb;
  v_first_winner_id uuid;
  v_verification_hash text;
  v_result jsonb;
begin
  if p_pool_id is null or p_admin_id is null then
    raise exception 'Pool ID and administrator ID are required';
  end if;

  if not exists (
    select 1 from public.admins
    where user_id = p_admin_id and is_active is true
  ) then
    raise exception 'Administrator authorization required';
  end if;

  select * into v_pool
  from public.pools
  where id = p_pool_id
  for update;

  if not found or v_pool.status <> 'active' or v_pool.winner_id is not null then
    raise exception 'Regular pool is not eligible for drawing';
  end if;
  if exists (
    select 1 from public.draw_audit_logs
    where program_type = 'regular' and pool_id = p_pool_id
  ) then
    raise exception 'This pool has already been drawn';
  end if;
  if coalesce(v_pool.target_amount, 0) <= 0 then
    raise exception 'Pool prize value is invalid';
  end if;

  v_required_collection := coalesce(
    nullif(v_pool.required_collection, 0),
    round(v_pool.target_amount * 1.20, 2)
  );
  v_winner_count := coalesce(v_pool.number_of_winners, 1);

  if v_winner_count < 1 or v_winner_count > 100 then
    raise exception 'Winner count is outside the allowed range';
  end if;
  if jsonb_typeof(coalesce(v_pool.prize_structure, '[]'::jsonb)) <> 'array' then
    raise exception 'Pool prize structure is invalid';
  end if;
  if v_winner_count > 1 and jsonb_array_length(v_pool.prize_structure) < v_winner_count then
    raise exception 'Prize structure must define a prize for every winner';
  end if;

  select
    coalesce(sum(contribution_amount), 0)::numeric(14,2),
    coalesce(sum(cardinality(seat_numbers)), 0)::integer,
    count(distinct user_id)::integer
  into v_verified_total, v_eligible_count, v_distinct_users
  from public.regular_pool_participants
  where pool_id = p_pool_id
    and payment_status = 'verified'
    and coalesce(status, 'active') = 'active';

  if v_verified_total < v_required_collection then
    raise exception 'Pool has not reached its required collection target of % ETB', v_required_collection;
  end if;
  if v_eligible_count < v_winner_count or v_distinct_users < v_winner_count then
    raise exception 'Not enough verified seats and distinct participants for the configured winner count';
  end if;

  v_seed := encode(extensions.gen_random_bytes(32), 'hex');

  insert into public.draw_audit_logs(
    program_type, pool_id, drawn_by, random_seed, verification_hash,
    eligible_ticket_count, winner_count, result
  )
  values(
    'regular', p_pool_id, p_admin_id, v_seed, 'pending',
    v_eligible_count, v_winner_count, '{}'::jsonb
  )
  returning id into v_audit_id;

  for v_winner in
    with candidates as (
      select
        p.id as participant_id,
        p.user_id,
        p.ticket_number,
        seat.seat_number,
        encode(
          extensions.digest(v_seed || ':' || p.id::text || ':' || seat.seat_number::text, 'sha256'),
          'hex'
        ) as rank_hash
      from public.regular_pool_participants p
      cross join lateral unnest(p.seat_numbers) as seat(seat_number)
      where p.pool_id = p_pool_id
        and p.payment_status = 'verified'
        and coalesce(p.status, 'active') = 'active'
    ),
    best_ticket_per_user as (
      select distinct on (user_id)
        participant_id, user_id, ticket_number, seat_number, rank_hash
      from candidates
      order by user_id, rank_hash
    )
    select *
    from best_ticket_per_user
    order by rank_hash
    limit v_winner_count
  loop
    v_rank := v_rank + 1;
    v_prize_entry := null;

    if jsonb_array_length(v_pool.prize_structure) >= v_rank then
      v_prize_entry := v_pool.prize_structure -> (v_rank - 1);
    end if;

    if v_prize_entry is not null then
      v_prize_amount := coalesce(
        nullif(v_prize_entry ->> 'prize_amount', '')::numeric,
        round(v_pool.target_amount / v_winner_count, 2)
      );
      v_cash_value := coalesce(
        nullif(v_prize_entry ->> 'cash_equivalent_value', '')::numeric,
        nullif(v_pool.cash_equivalent_value, 0) / v_winner_count,
        v_prize_amount
      );
      v_prize_description := coalesce(
        nullif(v_prize_entry ->> 'prize_description', ''),
        nullif(v_pool.prize_description, ''),
        v_pool.prize_name
      );
    else
      v_prize_amount := v_pool.target_amount;
      v_cash_value := coalesce(nullif(v_pool.cash_equivalent_value, 0), v_prize_amount);
      v_prize_description := coalesce(nullif(v_pool.prize_description, ''), v_pool.prize_name);
    end if;

    v_winner_hash := encode(
      extensions.digest(
        v_seed || ':' || p_pool_id::text || ':' || v_winner.participant_id::text ||
        ':' || v_winner.seat_number::text || ':' || v_rank::text,
        'sha256'
      ),
      'hex'
    );

    insert into public.pool_winners(
      draw_audit_id, pool_id, participant_id, user_id, winner_rank,
      ticket_number, seat_number, prize_amount, prize_description,
      cash_equivalent_value, random_seed, verification_hash
    )
    values(
      v_audit_id, p_pool_id, v_winner.participant_id, v_winner.user_id, v_rank,
      v_winner.ticket_number, v_winner.seat_number, v_prize_amount, v_prize_description,
      v_cash_value, v_seed, v_winner_hash
    );

    if v_rank = 1 then
      v_first_winner_id := v_winner.user_id;
    end if;

    v_winner_ids := v_winner_ids || jsonb_build_array(v_winner.user_id);
    v_winners := v_winners || jsonb_build_array(jsonb_build_object(
      'user_id', v_winner.user_id,
      'participant_id', v_winner.participant_id,
      'ticket_number', v_winner.ticket_number,
      'seat_number', v_winner.seat_number,
      'winner_rank', v_rank,
      'prize_amount', v_prize_amount,
      'prize_description', v_prize_description,
      'cash_equivalent_value', v_cash_value,
      'verification_hash', v_winner_hash
    ));
  end loop;

  if v_rank <> v_winner_count then
    raise exception 'Draw did not produce the configured number of distinct winners';
  end if;

  v_verification_hash := encode(
    extensions.digest(v_seed || ':' || v_winners::text, 'sha256'),
    'hex'
  );

  update public.pools
  set winner_id = v_first_winner_id,
      status = 'completed',
      lifecycle_status = 'completed',
      drawn_at = now(),
      draw_audit_id = v_audit_id
  where id = p_pool_id;

  v_result := jsonb_build_object(
    'success', true,
    'winner_ids', v_winner_ids,
    'winners', v_winners,
    'drawn_count', v_rank,
    'audit_id', v_audit_id,
    'random_seed', v_seed,
    'verification_hash', v_verification_hash,
    'eligible_ticket_count', v_eligible_count,
    'required_collection', v_required_collection,
    'verified_collection', v_verified_total
  );

  update public.draw_audit_logs
  set result = v_result,
      verification_hash = v_verification_hash,
      winner_count = v_rank
  where id = v_audit_id;

  return v_result;
end;
$function$;

create or replace function public.execute_city_vip_draw(
  p_city_id text,
  p_pool_type text,
  p_period_start date,
  p_admin_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $function$
declare
  v_config public.city_vip_config%rowtype;
  v_period_start date;
  v_prize numeric;
  v_pool_id text;
  v_seed text;
  v_hash text;
  v_audit_id uuid;
  v_eligible_count integer;
  v_verified_seats integer;
  v_winner record;
  v_winners jsonb;
  v_result jsonb;
begin
  if p_admin_id is null or not exists (
    select 1 from public.admins where user_id = p_admin_id and is_active is true
  ) then
    raise exception 'Administrator authorization required';
  end if;
  if p_city_id is null or p_pool_type not in ('daily','weekly','monthly') then
    raise exception 'Invalid City VIP draw request';
  end if;

  select * into v_config from public.city_vip_config
  where city_id = p_city_id and is_active is true
  for update;
  if not found then raise exception 'City VIP is not active for this city'; end if;

  if p_period_start is null then
    select period_start into v_period_start
    from public.city_vip_participants
    where city_id = p_city_id and pool_type = p_pool_type
      and payment_status = 'verified' and status = 'active'
    group by period_start
    having sum(cardinality(seat_numbers)) >= v_config.total_seats
    order by period_start desc
    limit 1;
  else
    v_period_start := p_period_start;
  end if;

  if v_period_start is null then
    raise exception 'No completed City VIP period has enough verified seats';
  end if;

  if exists (
    select 1 from public.city_vip_draws
    where city_id = p_city_id and pool_type = p_pool_type and period_start = v_period_start
  ) then
    raise exception 'This City VIP period has already been drawn';
  end if;

  v_prize := case p_pool_type
    when 'daily' then v_config.daily_prize
    when 'weekly' then v_config.weekly_prize
    else v_config.monthly_prize
  end;
  v_pool_id := 'city_' || p_city_id || '_' || p_pool_type || '_' || v_period_start::text;

  select count(*) into v_eligible_count
  from public.city_vip_participants p
  cross join lateral unnest(p.seat_numbers) as seat(seat_number)
  where p.city_id = p_city_id and p.pool_type = p_pool_type
    and p.period_start = v_period_start and p.payment_status = 'verified'
    and coalesce(p.status, 'active') = 'active';

  v_verified_seats := v_eligible_count;
  if v_verified_seats < v_config.total_seats then
    raise exception 'City VIP period has not reached its verified seat target';
  end if;

  v_seed := encode(extensions.gen_random_bytes(32), 'hex');

  select p.id as participant_id, p.user_id, p.ticket_number, seat.seat_number,
         coalesce(pr.full_name, p.user_name, 'Winner') as full_name,
         coalesce(pr.email, p.user_email, '') as email
    into v_winner
  from public.city_vip_participants p
  cross join lateral unnest(p.seat_numbers) as seat(seat_number)
  left join public.profiles pr on pr.id = p.user_id
  where p.city_id = p_city_id and p.pool_type = p_pool_type
    and p.period_start = v_period_start and p.payment_status = 'verified'
    and coalesce(p.status, 'active') = 'active'
  order by encode(extensions.digest(v_seed || ':' || p.id::text || ':' || seat.seat_number::text, 'sha256'), 'hex')
  limit 1;

  v_hash := encode(extensions.digest(
    v_seed || ':' || p_city_id || ':' || p_pool_type || ':' || v_period_start::text ||
    ':' || v_winner.participant_id::text || ':' || v_winner.ticket_number ||
    ':' || v_winner.seat_number::text,
    'sha256'
  ), 'hex');

  insert into public.draw_audit_logs(
    program_type, city_id, pool_type, period_start, drawn_by, random_seed,
    verification_hash, eligible_ticket_count, winner_count
  )
  values ('city', p_city_id, p_pool_type, v_period_start, p_admin_id, v_seed, v_hash, v_eligible_count, 1)
  returning id into v_audit_id;

  insert into public.city_vip_draws(
    draw_audit_id, city_id, pool_type, period_start, participant_id, user_id,
    winner_name, winner_email, ticket_number, seat_number, prize_amount,
    random_seed, verification_hash
  )
  values (
    v_audit_id, p_city_id, p_pool_type, v_period_start, v_winner.participant_id, v_winner.user_id,
    v_winner.full_name, v_winner.email, v_winner.ticket_number, v_winner.seat_number,
    v_prize, v_seed, v_hash
  );

  update public.city_vip_participants set is_winner = true where id = v_winner.participant_id;

  v_winners := jsonb_build_array(jsonb_build_object(
    'user_id', v_winner.user_id, 'full_name', v_winner.full_name, 'email', v_winner.email,
    'ticket_number', v_winner.ticket_number, 'seat_number', v_winner.seat_number,
    'prize_amount', v_prize, 'winner_rank', 1
  ));

  v_result := jsonb_build_object(
    'success', true, 'winners', v_winners, 'drawn_count', 1,
    'audit_id', v_audit_id, 'random_seed', v_seed,
    'verification_hash', v_hash, 'eligible_ticket_count', v_eligible_count,
    'period_start', v_period_start
  );
  update public.draw_audit_logs set result = v_result where id = v_audit_id;
  return v_result;
end;
$function$;

create or replace function public.execute_merkato_vip_draw(p_pool_id uuid, p_admin_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $function$
declare
  v_pool public.merkato_vip_pools%rowtype;
  v_seed text;
  v_hash text;
  v_audit_id uuid;
  v_eligible_count integer;
  v_verified_seats integer;
  v_distinct_users integer;
  v_winner_count integer;
  v_prize_each numeric;
  v_winner record;
  v_rank integer := 0;
  v_winners jsonb := '[]'::jsonb;
  v_result jsonb;
begin
  if p_admin_id is null or not exists (
    select 1 from public.admins where user_id = p_admin_id and is_active is true
  ) then
    raise exception 'Administrator authorization required';
  end if;

  select * into v_pool from public.merkato_vip_pools where id = p_pool_id for update;
  if not found or v_pool.status <> 'active' then
    raise exception 'Merkato pool is not active';
  end if;
  if exists (select 1 from public.merkato_vip_draws where pool_id = p_pool_id) then
    raise exception 'Merkato pool has already been drawn';
  end if;

  select coalesce(sum(cardinality(seat_numbers)), 0)
    into v_verified_seats
  from public.merkato_vip_participants
  where pool_id = p_pool_id and payment_status = 'verified' and coalesce(status, 'active') = 'active';

  if v_verified_seats < 1 then
    raise exception 'No verified Merkato tickets are eligible';
  end if;
  if coalesce(v_pool.prize_amount, 0) <= 0 then
    raise exception 'Merkato prize amount is not configured';
  end if;
  if v_verified_seats < v_pool.total_seats
     and (v_pool.draw_time is null or timezone('Africa/Addis_Ababa', now()) < v_pool.draw_time) then
    raise exception 'Merkato pool has not reached its draw time or verified seat target';
  end if;

  select count(*) into v_eligible_count
  from public.merkato_vip_participants p
  cross join lateral unnest(p.seat_numbers) as seat(seat_number)
  where p.pool_id = p_pool_id and p.payment_status = 'verified'
    and coalesce(p.status, 'active') = 'active';

  select count(distinct user_id) into v_distinct_users
  from public.merkato_vip_participants
  where pool_id = p_pool_id and payment_status = 'verified' and coalesce(status, 'active') = 'active';
  v_winner_count := greatest(1, least(coalesce(v_pool.winner_count, 1), 50, v_distinct_users));
  v_seed := encode(extensions.gen_random_bytes(32), 'hex');

  v_prize_each := round(coalesce(v_pool.prize_amount, 0)::numeric / v_winner_count, 2);

  insert into public.draw_audit_logs(
    program_type, pool_id, drawn_by, random_seed, verification_hash,
    eligible_ticket_count, winner_count
  )
  values ('merkato', p_pool_id, p_admin_id, v_seed, 'pending', v_eligible_count, v_winner_count)
  returning id into v_audit_id;

  for v_winner in
    with candidates as (
      select p.id as participant_id, p.user_id, p.ticket_number, seat.seat_number,
             coalesce(pr.full_name, p.user_name, 'Winner') as full_name,
             coalesce(pr.email, p.user_email, '') as email,
             encode(extensions.digest(v_seed || ':' || p.id::text || ':' || seat.seat_number::text, 'sha256'), 'hex') as rank_hash
      from public.merkato_vip_participants p
      cross join lateral unnest(p.seat_numbers) as seat(seat_number)
      left join public.profiles pr on pr.id = p.user_id
      where p.pool_id = p_pool_id and p.payment_status = 'verified'
        and coalesce(p.status, 'active') = 'active'
    ),
    best_per_user as (
      select distinct on (user_id) *
      from candidates
      order by user_id, rank_hash
    )
    select * from best_per_user
    order by rank_hash
    limit v_winner_count
  loop
    v_rank := v_rank + 1;
    insert into public.merkato_vip_draws(
      pool_id, winner_id, winner_email, winner_name, prize_amount,
      ticket_number, random_seed, verification_hash, drawn_at,
      draw_audit_id, participant_id, seat_number, winner_rank, eligible_ticket_count
    )
    values (
      p_pool_id, v_winner.user_id, v_winner.email, v_winner.full_name, v_prize_each,
      v_winner.ticket_number, v_seed, v_winner.rank_hash, now(),
      v_audit_id, v_winner.participant_id, v_winner.seat_number, v_rank, v_eligible_count
    );

    v_winners := v_winners || jsonb_build_array(jsonb_build_object(
      'user_id', v_winner.user_id, 'full_name', v_winner.full_name, 'email', v_winner.email,
      'ticket_number', v_winner.ticket_number, 'seat_number', v_winner.seat_number,
      'prize_amount', v_prize_each, 'winner_rank', v_rank
    ));
  end loop;

  if v_rank < 1 then raise exception 'No distinct eligible Merkato winners were found'; end if;

  v_hash := encode(extensions.digest(v_seed || ':' || p_pool_id::text || ':' || v_winners::text, 'sha256'), 'hex');
  update public.merkato_vip_draws set verification_hash = v_hash where draw_audit_id = v_audit_id;
  update public.merkato_vip_pools set status = 'completed', updated_at = now() where id = p_pool_id;

  v_result := jsonb_build_object(
    'success', true, 'winners', v_winners, 'drawn_count', v_rank,
    'audit_id', v_audit_id, 'random_seed', v_seed,
    'verification_hash', v_hash, 'eligible_ticket_count', v_eligible_count
  );
  update public.draw_audit_logs set verification_hash = v_hash, winner_count = v_rank, result = v_result where id = v_audit_id;
  return v_result;
end;
$function$;

create or replace function public.execute_shop_draw(p_shop_id uuid, p_admin_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $function$
declare
  v_shop public.shops%rowtype;
  v_winner record;
  v_seed text;
  v_hash text;
  v_winner_hash text;
  v_audit_id uuid;
  v_eligible_count integer;
  v_distinct_users integer;
  v_winner_count integer;
  v_prize_each numeric;
  v_rank integer := 0;
  v_winners jsonb := '[]'::jsonb;
  v_result jsonb;
  v_draw_id uuid;
begin
  if p_admin_id is null or not exists (
    select 1 from public.admins where user_id = p_admin_id and is_active is true
  ) then
    raise exception 'Administrator authorization required';
  end if;

  select * into v_shop from public.shops where id = p_shop_id for update;
  if not found or v_shop.status <> 'active' or v_shop.offers_paused is true
     or v_shop.platform_fee_status = 'due' then
    raise exception 'Shop offer is not active or its platform fee is unpaid';
  end if;
  if coalesce(v_shop.prize_value, 0) <= 0 or coalesce(v_shop.total_seats, 0) < 1 then
    raise exception 'Shop prize value or seat target is not configured';
  end if;
  if exists (select 1 from public.shop_draws where shop_id = p_shop_id) then
    raise exception 'This shop offer has already been drawn';
  end if;

  select count(*) into v_eligible_count
  from public.shop_tickets
  where shop_id = p_shop_id and payment_status = 'verified'
    and coalesce(is_winner, false) = false;
  if v_eligible_count < v_shop.total_seats then
    raise exception 'Shop offer has not reached its verified seat target';
  end if;

  select count(distinct user_id) into v_distinct_users
  from public.shop_tickets
  where shop_id = p_shop_id and payment_status = 'verified'
    and coalesce(is_winner, false) = false;
  v_winner_count := coalesce(v_shop.number_of_winners, 1);
  if v_winner_count < 1 or v_winner_count > 50 or v_distinct_users < v_winner_count then
    raise exception 'Not enough distinct verified participants for the configured winner count';
  end if;

  v_prize_each := round(v_shop.prize_value / v_winner_count, 2);
  v_seed := encode(extensions.gen_random_bytes(32), 'hex');

  insert into public.draw_audit_logs(
    program_type, shop_id, drawn_by, random_seed, verification_hash,
    eligible_ticket_count, winner_count
  )
  values ('shop', p_shop_id, p_admin_id, v_seed, 'pending', v_eligible_count, v_winner_count)
  returning id into v_audit_id;

  for v_winner in
    with ticket_candidates as (
      select t.id as ticket_id, t.user_id, t.ticket_number,
             encode(extensions.digest(v_seed || ':' || t.id::text || ':' || t.ticket_number, 'sha256'), 'hex') as rank_hash,
             coalesce(pr.full_name, 'Winner') as full_name,
             coalesce(pr.email, '') as email
      from public.shop_tickets t
      left join public.profiles pr on pr.id = t.user_id
      where t.shop_id = p_shop_id and t.payment_status = 'verified'
        and coalesce(t.is_winner, false) = false
    ),
    one_ticket_per_user as (
      select distinct on (user_id) ticket_id, user_id, ticket_number, rank_hash, full_name, email
      from ticket_candidates
      order by user_id, rank_hash
    )
    select * from one_ticket_per_user
    order by rank_hash
    limit v_winner_count
  loop
    v_rank := v_rank + 1;
    v_winner_hash := encode(extensions.digest(
      v_seed || ':' || p_shop_id::text || ':' || v_winner.ticket_id::text ||
      ':' || v_winner.ticket_number || ':' || v_rank::text,
      'sha256'
    ), 'hex');

    insert into public.shop_draws(
      shop_id, draw_date, prize_amount, prize_description, winner_id, status, drawn_at,
      draw_audit_id, winner_ticket_id, winner_ticket_number, random_seed,
      verification_hash, eligible_ticket_count, winner_rank
    )
    values (
      p_shop_id, now(), v_prize_each, v_shop.prize_description, v_winner.user_id,
      'completed', now(), v_audit_id, v_winner.ticket_id, v_winner.ticket_number,
      v_seed, v_winner_hash, v_eligible_count, v_rank
    )
    returning id into v_draw_id;

    update public.shop_tickets set is_winner = true where id = v_winner.ticket_id;

    v_winners := v_winners || jsonb_build_array(jsonb_build_object(
      'user_id', v_winner.user_id,
      'full_name', v_winner.full_name,
      'email', v_winner.email,
      'ticket_number', v_winner.ticket_number,
      'prize_amount', v_prize_each,
      'winner_rank', v_rank,
      'draw_id', v_draw_id,
      'verification_hash', v_winner_hash
    ));
  end loop;

  if v_rank <> v_winner_count then
    raise exception 'Could not select the configured number of distinct winners';
  end if;

  v_hash := encode(extensions.digest(
    v_seed || ':' || p_shop_id::text || ':' || v_winners::text,
    'sha256'
  ), 'hex');

  update public.shops
  set total_winners = coalesce(total_winners, 0) + v_winner_count,
      updated_at = now()
  where id = p_shop_id;

  v_result := jsonb_build_object(
    'success', true,
    'winners', v_winners,
    'drawn_count', v_winner_count,
    'draw_id', (v_winners->0->>'draw_id')::uuid,
    'audit_id', v_audit_id,
    'random_seed', v_seed,
    'verification_hash', v_hash,
    'eligible_ticket_count', v_eligible_count
  );
  update public.draw_audit_logs
  set verification_hash = v_hash, result = v_result
  where id = v_audit_id;
  return v_result;
end;
$function$;

revoke all on function public.record_shop_collection_and_platform_fee() from public, anon, authenticated;
revoke all on function public.protect_shop_platform_fields() from public, anon, authenticated;
revoke all on function public.execute_pool_draw(uuid, uuid) from public, anon, authenticated;
revoke all on function public.execute_city_vip_draw(text, text, date, uuid) from public, anon, authenticated;
revoke all on function public.execute_merkato_vip_draw(uuid, uuid) from public, anon, authenticated;
revoke all on function public.execute_shop_draw(uuid, uuid) from public, anon, authenticated;

grant execute on function public.execute_pool_draw(uuid, uuid) to service_role;
grant execute on function public.execute_city_vip_draw(text, text, date, uuid) to service_role;
grant execute on function public.execute_merkato_vip_draw(uuid, uuid) to service_role;
grant execute on function public.execute_shop_draw(uuid, uuid) to service_role;

commit;
