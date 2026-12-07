-- Require explicit in-app acceptance of each Agent's individually approved commission rate.
create or replace function public.accept_agent_commission_agreement(p_agreement_version text)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_rate numeric(7,3);
  v_expected_version text;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;

  select approved_commission_rate
    into v_rate
  from public.agents
  where user_id = auth.uid()
    and is_approved is true
    and status = 'active'
  limit 1;

  if v_rate is null then
    raise exception 'No active Agent commission rate has been approved for this account';
  end if;

  v_expected_version := 'agent-commission-v1-rate-' || to_char(v_rate, 'FM999999990.000');
  if p_agreement_version is distinct from v_expected_version then
    raise exception 'The agreement rate has changed. Reload the agreement and review the latest rate.';
  end if;

  insert into public.legal_acceptances (
    user_id, agreement_type, version, accepted, accepted_at, signature_type
  ) values (
    auth.uid(), 'agent_commission', v_expected_version, true, now(), 'in_app_checkbox'
  );

  return jsonb_build_object(
    'success', true,
    'agreement_type', 'agent_commission',
    'version', v_expected_version,
    'approved_commission_rate', v_rate,
    'accepted_at', now()
  );
end;
$function$;

revoke all on function public.accept_agent_commission_agreement(text) from public, anon;
grant execute on function public.accept_agent_commission_agreement(text) to authenticated;

-- Let the Agent dashboard check acceptance without direct table access.
create or replace function public.get_agent_commission_agreement_status()
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_rate numeric(7,3);
  v_expected_version text;
  v_accepted boolean := false;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;

  select approved_commission_rate
    into v_rate
  from public.agents
  where user_id = auth.uid()
    and is_approved is true
    and status = 'active'
  limit 1;

  if v_rate is null then
    return jsonb_build_object('has_approved_rate', false, 'accepted', false);
  end if;

  v_expected_version := 'agent-commission-v1-rate-' || to_char(v_rate, 'FM999999990.000');
  select exists (
    select 1 from public.legal_acceptances
    where user_id = auth.uid()
      and agreement_type = 'agent_commission'
      and version = v_expected_version
      and accepted is true
  ) into v_accepted;

  return jsonb_build_object(
    'has_approved_rate', true,
    'accepted', v_accepted,
    'approved_commission_rate', v_rate,
    'version', v_expected_version
  );
end;
$function$;

revoke all on function public.get_agent_commission_agreement_status() from public, anon;
grant execute on function public.get_agent_commission_agreement_status() to authenticated;
