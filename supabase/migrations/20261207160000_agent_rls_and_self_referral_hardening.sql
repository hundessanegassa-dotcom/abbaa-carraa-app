-- Harden Agent applications and referral commissions without changing historical ledger rows.
-- Browser users may read only their own application; anonymous users may count approved Agents only.
-- Super Admin review remains through the existing SECURITY DEFINER review RPC.

begin;

-- The homepage only needs the Agent ID for its aggregate count.
-- Clear every inherited table-level privilege first. TRUNCATE bypasses RLS,
-- so leaving an old TRUNCATE grant would defeat row-level security entirely.
revoke all privileges on table public.agents from anon, authenticated, public;

-- Anonymous clients may only count approved Agent IDs. The RLS policy below
-- limits those IDs to approved/verified rows.
grant select (id) on table public.agents to anon;

-- Authenticated applicants and administrators need row-scoped reads; RLS
-- restricts applicants to their own row and administrators to reviewed access.
grant select on table public.agents to authenticated;

drop policy if exists agents_read_approved_or_owner_admin on public.agents;
drop policy if exists agents_public_approved_count on public.agents;
drop policy if exists agents_owner_or_admin_select on public.agents;

create policy agents_public_approved_count
  on public.agents for select to anon
  using (coalesce(is_approved, false) is true or coalesce(verified, false) is true);

create policy agents_owner_or_admin_select
  on public.agents for select to authenticated
  using (user_id = (select auth.uid()) or public.is_admin((select auth.uid())));

-- Remove broad UPDATE privileges that let an applicant edit their own approval,
-- verification, commission rate, reviewer, or referral attribution fields.
revoke update on table public.agents from authenticated;
grant update (
  full_name, email, phone, experience, motivation, city, region,
  business_name, business_type, business_address, tin_number,
  digital_id_front_url, digital_id_back_url, digital_id_url, business_license_url
) on table public.agents to authenticated;

drop policy if exists agents_update_owner_or_admin on public.agents;
drop policy if exists agents_owner_update_safe_profile on public.agents;
drop policy if exists agents_admin_update_safe_profile on public.agents;

create policy agents_owner_update_safe_profile
  on public.agents for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy agents_admin_update_safe_profile
  on public.agents for update to authenticated
  using (public.is_admin((select auth.uid())))
  with check (public.is_admin((select auth.uid())));

-- Applicants cannot insert approval metadata, a chosen commission rate, or a
-- chosen referral code. A database trigger assigns the referral code.
revoke insert on table public.agents from authenticated;
grant insert (
  user_id, full_name, email, phone, experience, motivation,
  digital_id_front_url, digital_id_back_url, city, region,
  business_name, business_type, status, program_type, city_code, city_name,
  business_address, tin_number, digital_id_url, business_license_url,
  is_approved, verified
) on table public.agents to authenticated;

drop policy if exists agents_insert_owner_pending on public.agents;
create policy agents_insert_owner_pending
  on public.agents for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and coalesce(is_approved, false) is false
    and coalesce(verified, false) is false
    and coalesce(status, 'pending') in ('pending', 'submitted')
    and approved_commission_rate is null
    and reviewed_by is null
    and reviewed_at is null
    and rejection_reason is null
  );

create or replace function public.assign_agent_referral_code()
returns trigger
language plpgsql
security invoker
set search_path to 'pg_catalog', 'public', 'extensions'
as $function$
begin
  if new.referral_code is null or btrim(new.referral_code) = '' then
    new.referral_code := 'AG' || upper(substr(encode(gen_random_bytes(6), 'hex'), 1, 8));
  end if;
  return new;
end;
$function$;

drop trigger if exists agents_assign_referral_code on public.agents;
create trigger agents_assign_referral_code
before insert on public.agents
for each row execute function public.assign_agent_referral_code();

-- Independently enforce the no-self-referral rule at the database boundary.
-- This protects commission creation even if an API or client validation is bypassed.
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
  if p_user_id is null or coalesce(p_amount, 0) <= 0 then return; end if;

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
      select 1
      from public.legal_acceptances la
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

revoke all on function public.insert_agent_commission_for_verified_participant(uuid, uuid, numeric, text, text, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.insert_agent_commission_for_verified_participant(uuid, uuid, numeric, text, text, uuid, uuid)
  to service_role;

revoke all on function public.assign_agent_referral_code() from public, anon, authenticated;

commit;
