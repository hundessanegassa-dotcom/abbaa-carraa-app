-- Store each Agent's Super Admin-approved referral commission rate.
-- Existing commission ledger rows are preserved; null rates cannot generate new commissions.
alter table public.agents
  add column if not exists approved_commission_rate numeric(7,3);

alter table public.agents
  drop constraint if exists agents_approved_commission_rate_range;

alter table public.agents
  add constraint agents_approved_commission_rate_range
  check (approved_commission_rate is null or (approved_commission_rate >= 0 and approved_commission_rate <= 100));

comment on column public.agents.approved_commission_rate is
  'Referral commission percentage individually approved by a Super Admin; null means no rate has been approved.';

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
  v_inserted integer := 0;
begin
  if p_user_id is null or coalesce(p_amount,0) <= 0 then return; end if;

  select ar.id, ar.agent_id, ar.referral_record_id, a.user_id, a.approved_commission_rate
    into v_referral_id, v_agent_id, v_referral_record_id, v_agent_user_id, v_agent_rate
  from public.agent_referrals ar
  join public.agents a on a.id = ar.agent_id
  where ar.customer_id = p_user_id
    and ar.is_active is true
    and a.is_approved is true
    and a.status = 'active'
    and a.approved_commission_rate is not null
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

  v_commission := round(p_amount * v_agent_rate / 100, 2);
  if v_commission <= 0 then return; end if;

  insert into public.commissions(
    user_id, agent_id, participant_id, payment_record_id, program_type,
    city_code, pool_id, program_pool_id, contribution_amount, commission_rate,
    commission_amount, role, status
  )
  values(
    v_agent_user_id, v_agent_id, p_user_id, p_participant_id, p_program_type,
    p_city_code, p_pool_id, p_program_pool_id, p_amount, v_agent_rate,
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

revoke all on function public.insert_agent_commission_for_verified_participant(uuid, uuid, numeric, text, text, uuid, uuid) from public, anon;
grant execute on function public.insert_agent_commission_for_verified_participant(uuid, uuid, numeric, text, text, uuid, uuid) to authenticated, service_role;

create or replace function public.review_agent_application(
  p_user_id uuid,
  p_status text,
  p_commission_rate numeric default null,
  p_rejection_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_updated integer := 0;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not exists (
    select 1 from public.admins
    where user_id = auth.uid() and is_active is true and role = 'super_admin'
  ) then raise exception 'Super Admin access required'; end if;
  if p_user_id is null or p_status not in ('approved', 'rejected') then
    raise exception 'Invalid Agent review request';
  end if;
  if p_status = 'approved' and (p_commission_rate is null or p_commission_rate < 0 or p_commission_rate > 100) then
    raise exception 'Set an approved Agent commission rate between 0 and 100 percent';
  end if;

  update public.agents
    set status = p_status,
        is_approved = (p_status = 'approved'),
        verified = (p_status = 'approved'),
        approved_commission_rate = case when p_status = 'approved' then p_commission_rate else null end,
        reviewed_by = auth.uid(),
        reviewed_at = now(),
        rejection_reason = case when p_status = 'rejected' then coalesce(nullif(trim(p_rejection_reason), ''), 'Application rejected') else null end
    where user_id = p_user_id;
  get diagnostics v_updated = row_count;
  if v_updated = 0 then raise exception 'Agent application not found'; end if;

  if p_status = 'approved' then
    update public.profiles
      set role = 'agent', user_type = 'agent', status = 'active', updated_at = now()
      where id = p_user_id;
    if not found then raise exception 'Applicant profile not found'; end if;
  end if;

  return jsonb_build_object(
    'success', true, 'user_id', p_user_id, 'status', p_status,
    'approved_commission_rate', case when p_status = 'approved' then p_commission_rate else null end
  );
end;
$function$;

revoke all on function public.review_agent_application(uuid, text, numeric, text) from public, anon;
grant execute on function public.review_agent_application(uuid, text, numeric, text) to authenticated;
