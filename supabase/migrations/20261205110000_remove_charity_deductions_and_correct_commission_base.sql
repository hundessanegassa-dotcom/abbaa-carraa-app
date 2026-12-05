-- Remove legacy charity deductions from current contribution and commission calculations.
-- Historical charity_transactions and existing commission ledger rows are intentionally preserved.

create or replace function public.city_vip_required_seats(p_city_id text, p_pool_type text)
returns integer
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_config public.city_vip_config%rowtype;
  v_entry numeric;
  v_prize numeric;
  v_configured_seats integer;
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
  v_configured_seats := case p_pool_type
    when 'daily' then coalesce(v_config.daily_total_seats, 2400)
    when 'weekly' then coalesce(v_config.weekly_total_seats, 4800)
    else coalesce(v_config.monthly_total_seats, 9600)
  end;

  select coalesce(
    nullif(setting_value->'programs'->'city_vip'->>'total','')::numeric,
    nullif(setting_value->>'admin','')::numeric,
    20
  ) into v_rate
  from public.platform_settings
  where setting_key = 'commission_rates';
  v_rate := coalesce(v_rate,20);

  if v_entry is null or v_entry <= 0 or v_prize is null or v_prize <= 0
     or v_configured_seats < 10 or v_configured_seats > 10000
     or v_rate < 0 or v_rate > 100 then
    raise exception 'City VIP prize, entry fee, tier seat capacity, or commission settings are invalid';
  end if;

  -- The collection target covers the advertised prize plus the configured commission only.
  -- No charity or tax deduction is included in the participant calculation.
  v_required := ceil((v_prize * (1 + v_rate / 100)) / v_entry)::integer;
  v_required := greatest(v_configured_seats, v_required);
  if v_required < 1 or v_required > 10000 then
    raise exception 'Calculated City VIP seat count exceeds the supported 10,000-seat limit';
  end if;
  return v_required;
end;
$function$;

create or replace function public.insert_agent_commission_for_verified_participant(
  p_participant_id uuid,
  p_user_id uuid,
  p_amount numeric,
  p_program_type text,
  p_city_code text,
  p_pool_id uuid,
  p_program_pool_id uuid
)
returns void
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_agent_id uuid;
  v_agent_user_id uuid;
  v_referral_id uuid;
  v_referral_record_id uuid;
  v_commission numeric(14,2);
  v_inserted integer := 0;
begin
  if p_user_id is null or coalesce(p_amount,0) <= 0 then return; end if;

  select ar.id, ar.agent_id, ar.referral_record_id, a.user_id
    into v_referral_id, v_agent_id, v_referral_record_id, v_agent_user_id
  from public.agent_referrals ar
  join public.agents a on a.id = ar.agent_id
  where ar.customer_id = p_user_id
    and ar.is_active is true
    and a.is_approved is true
    and (ar.program_type = 'all' or ar.program_type = p_program_type)
    and (a.program_type = 'all' or a.program_type = p_program_type)
    and (ar.city_code is null or (p_program_type = 'city_vip' and ar.city_code = p_city_code))
    and (a.city_code is null or (p_program_type = 'city_vip' and a.city_code = p_city_code))
    and (ar.pool_id is null or ar.pool_id = p_program_pool_id)
  order by ar.assigned_at desc
  limit 1;

  if v_agent_id is null or v_agent_user_id is null then return; end if;

  -- Referral commission remains 10%; no charity deduction is applied.
  v_commission := round(p_amount * 0.10, 2);
  if v_commission <= 0 then return; end if;

  insert into public.commissions(
    user_id, agent_id, participant_id, payment_record_id, program_type,
    city_code, pool_id, program_pool_id, contribution_amount, commission_rate,
    commission_amount, role, status
  )
  values(
    v_agent_user_id, v_agent_id, p_user_id, p_participant_id, p_program_type,
    p_city_code, p_pool_id, p_program_pool_id, p_amount, 10,
    v_commission, 'agent', 'pending'
  )
  on conflict (agent_id, payment_record_id, program_type)
    where agent_id is not null and payment_record_id is not null
  do nothing;

  get diagnostics v_inserted = row_count;
  if v_inserted = 1 then
    update public.agent_referrals
      set first_contribution_amount = coalesce(first_contribution_amount, p_amount),
          total_contribution_amount = coalesce(total_contribution_amount, 0) + p_amount,
          last_activity_at = now()
    where id = v_referral_id;

    if v_referral_record_id is not null then
      update public.referrals
        set status = 'confirmed',
            amount = coalesce(amount, 0) + p_amount,
            confirmed_at = coalesce(confirmed_at, now())
      where id = v_referral_record_id;
    end if;
  end if;
end;
$function$;

-- Keep the existing trigger compatible, but stop creating new charity transactions.
-- Historical charity records, if any, are deliberately preserved.
create or replace function public.record_charity_from_verified_participant()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
begin
  return new;
end;
$function$;

create or replace function public.record_pool_commission_for_verified_participant()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_program text;
  v_pool_id uuid;
  v_amount numeric(14,2);
  v_commissionable numeric(14,2);
  v_total_rate numeric(7,3) := 20;
  v_creator_rate numeric(7,3) := 0;
  v_platform_rate numeric(7,3) := 20;
  v_gross_commission numeric(14,2);
  v_creator_commission numeric(14,2) := 0;
  v_pool public.pools%rowtype;
  v_city_id text;
  v_pool_type text;
  v_period_start date;
  v_settings jsonb;
begin
  if new.payment_status is distinct from 'verified'
     or (tg_op = 'UPDATE' and old.payment_status is not distinct from 'verified') then
    return new;
  end if;

  v_amount := round(coalesce(new.contribution_amount, 0), 2);
  if v_amount <= 0 then return new; end if;
  v_commissionable := v_amount;

  if tg_table_name = 'regular_pool_participants' then
    v_program := 'regular';
    v_pool_id := new.pool_id;
    select * into v_pool from public.pools where id = v_pool_id;
    if not found then raise exception 'Regular pool missing'; end if;
    v_total_rate := coalesce(v_pool.admin_commission_rate, 20);
    v_creator_rate := coalesce(v_pool.creator_commission_rate, 0);
    v_platform_rate := coalesce(v_pool.platform_commission_rate, v_total_rate - v_creator_rate);

  elsif tg_table_name = 'merkato_vip_participants' then
    v_program := 'merkato_vip';
    v_pool_id := new.pool_id;
    select commission_total_rate, commission_creator_rate, commission_platform_rate
      into v_total_rate, v_creator_rate, v_platform_rate
    from public.merkato_vip_pools where id = v_pool_id;
    if not found then raise exception 'Merkato VIP pool missing'; end if;

  elsif tg_table_name = 'city_vip_participants' then
    v_program := 'city_vip';
    v_city_id := coalesce(nullif(new.city_id, ''), nullif(new.city, ''));
    v_pool_type := coalesce(nullif(new.pool_type, ''), nullif(new.tier, ''), 'daily');
    v_period_start := coalesce(new.period_start, new.created_at::date, current_date);
    select total_rate, creator_rate, platform_rate
      into v_total_rate, v_creator_rate, v_platform_rate
    from public.city_vip_commission_snapshots
    where city_id = v_city_id and pool_type = v_pool_type and period_start = v_period_start;

    if not found then
      select setting_value into v_settings
      from public.platform_settings where setting_key = 'commission_rates';
      v_total_rate := coalesce(
        nullif(v_settings->'programs'->'city_vip'->>'total', '')::numeric,
        nullif(v_settings->>'admin', '')::numeric,
        20
      );
      v_creator_rate := 0;
      v_platform_rate := v_total_rate;
      insert into public.city_vip_commission_snapshots
        (city_id, pool_type, period_start, total_rate, creator_rate, platform_rate)
      values
        (v_city_id, v_pool_type, v_period_start, v_total_rate, 0, v_total_rate)
      on conflict (city_id, pool_type, period_start) do nothing;
    end if;
  else
    return new;
  end if;

  if v_total_rate < 0 or v_total_rate > 100
     or v_creator_rate < 0 or v_platform_rate < 0
     or abs(v_creator_rate + v_platform_rate - v_total_rate) > 0.001 then
    raise exception 'Invalid commission split';
  end if;

  -- Extract the commission from the gross contribution using the saved rate only.
  -- No charity or tax amount is subtracted from the participant contribution.
  v_gross_commission := case
    when v_total_rate = 0 then 0
    else round(v_commissionable * v_total_rate / (100 + v_total_rate), 2)
  end;
  v_creator_commission := case
    when v_total_rate = 0 then 0
    else round(v_gross_commission * v_creator_rate / v_total_rate, 2)
  end;

  insert into public.pool_commission_ledger(
    program_type, participant_id, contribution_amount, gross_commission_amount,
    total_rate, creator_rate, platform_rate,
    creator_commission_amount, platform_commission_amount
  )
  values(
    v_program, new.id, v_amount, v_gross_commission,
    v_total_rate, v_creator_rate, v_platform_rate,
    v_creator_commission, round(v_gross_commission - v_creator_commission, 2)
  )
  on conflict (program_type, participant_id) do nothing;

  return new;
end;
$function$;
