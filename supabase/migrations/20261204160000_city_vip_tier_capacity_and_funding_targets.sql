-- Tier-specific City VIP seat capacity aligned to prize, saved commission, and separate charity.
-- Existing participant and seat records are preserved; inventory is extended idempotently.
begin;

alter table public.city_vip_config
  add column if not exists daily_total_seats integer not null default 2400,
  add column if not exists weekly_total_seats integer not null default 4800,
  add column if not exists monthly_total_seats integer not null default 9600;

create or replace function public.city_vip_required_seats(p_city_id text, p_pool_type text)
returns integer
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_config public.city_vip_config%rowtype;
  v_entry numeric;
  v_prize numeric;
  v_minimum integer;
  v_rate numeric := 20;
  v_required integer;
begin
  if p_city_id is null or p_pool_type not in ('daily','weekly','monthly') then
    raise exception 'Invalid City VIP seat calculation request';
  end if;

  select * into v_config
  from public.city_vip_config
  where city_id = p_city_id and is_active is true;
  if not found then raise exception 'City VIP is not active for this city'; end if;

  v_entry := case p_pool_type
    when 'daily' then v_config.daily_entry
    when 'weekly' then v_config.weekly_entry
    else v_config.monthly_entry
  end;
  v_prize := case p_pool_type
    when 'daily' then v_config.daily_prize
    when 'weekly' then v_config.weekly_prize
    else v_config.monthly_prize
  end;
  v_minimum := greatest(
    coalesce(v_config.total_seats, 1),
    case p_pool_type
      when 'daily' then coalesce(v_config.daily_total_seats, 2400)
      when 'weekly' then coalesce(v_config.weekly_total_seats, 4800)
      else coalesce(v_config.monthly_total_seats, 9600)
    end
  );

  select coalesce(
    nullif(setting_value->'programs'->'city_vip'->>'total','')::numeric,
    nullif(setting_value->>'admin','')::numeric,
    20
  ) into v_rate
  from public.platform_settings
  where setting_key = 'commission_rates';
  v_rate := coalesce(v_rate,20);

  if v_entry is null or v_entry <= 0 or v_prize is null or v_prize <= 0
     or v_rate < 0 or v_rate > 100 then
    raise exception 'City VIP prize, entry fee, or commission settings are invalid';
  end if;

  v_required := ceil((v_prize * (1 + v_rate / 100) / 0.98) / v_entry)::integer;
  v_required := greatest(v_minimum, v_required);
  if v_required < 1 or v_required > 10000 then
    raise exception 'Calculated City VIP seat count exceeds the supported 10,000-seat limit';
  end if;
  return v_required;
end;
$function$;

CREATE OR REPLACE FUNCTION public.ensure_city_vip_seat_inventory(p_city_id text, p_pool_type text, p_period_start date)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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

  v_total_seats := public.city_vip_required_seats(p_city_id, p_pool_type);
  if v_total_seats is null or v_total_seats < 1 or v_total_seats > 10000 then
    raise exception 'Invalid City VIP seat count';
  end if;

  v_pool_id := 'city_' || p_city_id || '_' || p_pool_type || '_' || p_period_start::text;
  insert into public.city_vip_seats(pool_id, seat_number, status)
  select v_pool_id, seats.seat_number, 'available'
  from generate_series(1, v_total_seats) as seats(seat_number)
  on conflict (pool_id, seat_number) do nothing;

  get diagnostics v_inserted = row_count;
  return v_inserted;
end;
$function$


CREATE OR REPLACE FUNCTION public.reserve_city_vip_seats(p_city_id text, p_pool_type text, p_period_start date, p_user_id uuid, p_seat_numbers integer[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
  v_existing record;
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

  v_total_seats := public.city_vip_required_seats(p_city_id, p_pool_type);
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

  delete from public.city_vip_participants p
  where p.city_id = p_city_id and p.pool_type = p_pool_type
    and p.period_start = p_period_start and p.payment_status = 'pending'
    and exists (
      select 1 from public.city_vip_seats s
      where s.pool_id = v_pool_id and s.seat_number = any(p.seat_numbers)
        and s.status = 'reserved' and s.reserved_by = p.user_id
        and s.reserved_until is not null and s.reserved_until <= now()
    );

  update public.city_vip_seats
  set status = 'available', user_id = null, reserved_by = null,
      reserved_at = null, reserved_until = null
  where pool_id = v_pool_id and status = 'reserved'
    and reserved_until is not null and reserved_until <= now();

  select id, seat_numbers, contribution_amount into v_existing
  from public.city_vip_participants
  where city_id = p_city_id and pool_type = p_pool_type
    and period_start = p_period_start and user_id = p_user_id
    and payment_status = 'pending' and cardinality(seat_numbers) = v_seat_count
    and seat_numbers @> p_seat_numbers and p_seat_numbers @> seat_numbers
  order by created_at desc
  limit 1
  for update;

  if found then
    select count(*) into v_reserved
    from public.city_vip_seats
    where pool_id = v_pool_id and seat_number = any(p_seat_numbers)
      and (
        (reserved_by = p_user_id and status = 'reserved' and (reserved_until is null or reserved_until > now()))
        or (user_id = p_user_id and status = 'taken')
      );
    if v_reserved = v_seat_count then
      update public.city_vip_seats
      set reserved_until = case when reserved_until is null then null else now() + interval '10 minutes' end
      where pool_id = v_pool_id and seat_number = any(p_seat_numbers)
        and reserved_by = p_user_id and status = 'reserved';
      return jsonb_build_object(
        'success', true, 'participant_id', v_existing.id,
        'amount', v_existing.contribution_amount,
        'seat_numbers', v_existing.seat_numbers, 'reused', true
      );
    end if;
    delete from public.city_vip_participants where id = v_existing.id;
  end if;

  update public.city_vip_seats
  set status = 'reserved', user_id = p_user_id, reserved_by = p_user_id,
      reserved_at = now(), reserved_until = now() + interval '10 minutes'
  where pool_id = v_pool_id and seat_number = any(p_seat_numbers)
    and status = 'available';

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
    'success', true, 'participant_id', v_participant_id,
    'amount', v_amount, 'seat_numbers', p_seat_numbers
  );
end;
$function$


commit;
