-- City VIP configured seat counts are tier-specific; the legacy shared total_seats
-- must not override an administrator's Daily/Weekly/Monthly capacity.
begin;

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

  -- Collection must cover the full prize plus commission after the separate 2% charity allocation.
  v_required := ceil((v_prize * (1 + v_rate / 100) / 0.98) / v_entry)::integer;
  v_required := greatest(v_configured_seats, v_required);
  if v_required < 1 or v_required > 10000 then
    raise exception 'Calculated City VIP seat count exceeds the supported 10,000-seat limit';
  end if;
  return v_required;
end;
$function$;

revoke all on function public.city_vip_required_seats(text, text) from public, anon, authenticated;
grant execute on function public.city_vip_required_seats(text, text) to service_role;

commit;
