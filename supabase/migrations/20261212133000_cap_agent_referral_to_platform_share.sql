-- Cap each Agent referral payout to the platform share available on that verified payment.
-- This applies only to platform-operated Regular, City VIP, and Merkato VIP pools.
-- Independent Shop and partner-operated pools do not generate Agent referral payouts
-- from this platform-operated pool commission function.
alter table public.commissions
  add column if not exists platform_share_cap_amount numeric(14,2) not null default 0,
  add column if not exists cap_applied boolean not null default false;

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
  v_agent_rate numeric(7,3);
  v_referral_id uuid;
  v_referral_record_id uuid;
  v_commission numeric(14,2);
  v_requested_commission numeric(14,2);
  v_platform_cap numeric(14,2) := 0;
  v_total_rate numeric(7,3) := 0;
  v_platform_rate numeric(7,3) := 0;
  v_inserted integer := 0;
  v_city text;
  v_pool_type text;
  v_period_start date;
begin
  if p_user_id is null or coalesce(p_amount, 0) <= 0 then return; end if;

  -- Resolve the available platform share for this specific verified payment.
  if p_program_type = 'regular' then
    select coalesce(p.admin_commission_rate, 0),
           coalesce(p.platform_commission_rate, p.admin_commission_rate, 0)
      into v_total_rate, v_platform_rate
    from public.pools p
    where p.id = p_pool_id
      and exists (
        select 1 from public.admins a
        where a.user_id = p.created_by and a.is_active is true
      );
    if not found then return; end if;

  elsif p_program_type = 'merkato_vip' then
    select coalesce(m.commission_total_rate, 0),
           coalesce(m.commission_platform_rate, m.commission_total_rate, 0)
      into v_total_rate, v_platform_rate
    from public.merkato_vip_pools m
    where m.id = p_program_pool_id;
    if not found then return; end if;

  elsif p_program_type = 'city_vip' then
    select coalesce(nullif(c.city_id, ''), nullif(c.city, '')),
           coalesce(nullif(c.pool_type, ''), nullif(c.tier, ''), 'daily'),
           coalesce(c.period_start, c.created_at::date, current_date)
      into v_city, v_pool_type, v_period_start
    from public.city_vip_participants c
    where c.id = p_participant_id;
    if not found then return; end if;

    select coalesce(s.total_rate, 0), coalesce(s.platform_rate, s.total_rate, 0)
      into v_total_rate, v_platform_rate
    from public.city_vip_commission_snapshots s
    where s.city_id = v_city
      and s.pool_type = v_pool_type
      and s.period_start = v_period_start;
    if not found then return; end if;

  else
    -- Do not fund Agent referrals from partner or Independent Shop fees.
    return;
  end if;

  if v_total_rate < 0 or v_total_rate > 100
     or v_platform_rate < 0 or v_platform_rate > v_total_rate then
    raise exception 'Invalid platform commission snapshot for Agent referral';
  end if;

  -- The pool ledger extracts the fee from gross participant payments:
  -- platform share = gross payment * platform rate / (100 + total rate).
  v_platform_cap := case
    when v_total_rate = 0 or v_platform_rate = 0 then 0
    else round(p_amount * v_platform_rate / (100 + v_total_rate), 2)
  end;
  if v_platform_cap <= 0 then return; end if;

  select ar.id, ar.agent_id, ar.referral_record_id, a.user_id, a.approved_commission_rate
    into v_referral_id, v_agent_id, v_referral_record_id, v_agent_user_id, v_agent_rate
  from public.agent_referrals ar
  join public.agents a on a.id = ar.agent_id
  where ar.customer_id = p_user_id
    and a.user_id is not null
    and a.user_id <> p_user_id
    and ar.is_active is true
    and a.is_approved is true
    and a.status = 'active'
    and a.approved_commission_rate is not null
    and exists (
      select 1 from public.legal_acceptances la
      where la.user_id = a.user_id
        and la.agreement_type = 'agent_commission'
        and la.version = 'agent-commission-v1-rate-' || to_char(a.approved_commission_rate, 'FM999999990.000')
        and la.accepted is true
    )
    and (ar.program_type = 'all' or ar.program_type = p_program_type)
    and (a.program_type = 'all' or a.program_type = p_program_type)
    and (ar.city_code is null or (p_program_type = 'city_vip' and ar.city_code = p_city_code))
    and (a.city_code is null or (p_program_type = 'city_vip' and a.city_code = p_city_code))
    and (ar.pool_id is null or ar.pool_id = p_program_pool_id)
  order by ar.assigned_at desc
  limit 1;

  if v_agent_id is null or v_agent_user_id is null or v_agent_rate is null then return; end if;
  if v_agent_rate < 0 or v_agent_rate > 100 then
    raise exception 'Approved Agent commission rate is invalid';
  end if;

  v_requested_commission := round(p_amount * v_agent_rate / 100, 2);
  v_commission := least(v_requested_commission, v_platform_cap);
  if v_commission <= 0 then return; end if;

  insert into public.commissions(
    user_id, agent_id, participant_id, payment_record_id, program_type,
    city_code, pool_id, program_pool_id, contribution_amount, commission_rate,
    commission_amount, role, status, platform_share_cap_amount, cap_applied
  )
  values(
    v_agent_user_id, v_agent_id, p_user_id, p_participant_id, p_program_type,
    p_city_code, p_pool_id, p_program_pool_id, p_amount, v_agent_rate,
    v_commission, 'agent', 'pending', v_platform_cap,
    v_commission < v_requested_commission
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

revoke all on function public.insert_agent_commission_for_verified_participant(uuid,uuid,numeric,text,text,uuid,uuid) from public, anon, authenticated;
