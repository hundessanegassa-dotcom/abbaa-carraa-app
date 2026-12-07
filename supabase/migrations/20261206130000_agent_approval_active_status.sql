-- Keep approved Agents eligible for the verified-contribution commission function.
-- The commission function intentionally requires agents.status = 'active'.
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
    set status = case when p_status = 'approved' then 'active' else 'rejected' end,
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
    'agent_status', case when p_status = 'approved' then 'active' else 'rejected' end,
    'approved_commission_rate', case when p_status = 'approved' then p_commission_rate else null end
  );
end;
$function$;

revoke all on function public.review_agent_application(uuid, text, numeric, text) from public, anon;
grant execute on function public.review_agent_application(uuid, text, numeric, text) to authenticated;
