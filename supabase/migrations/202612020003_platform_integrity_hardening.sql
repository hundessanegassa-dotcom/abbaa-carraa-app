-- Final platform integrity hardening.
-- Preserve read-only public inventory/listing projections while removing
-- unnecessary write privileges and stop duplicate shop collection accounting.

-- A duplicate trigger was attached to the same function and same payment
-- events. Both triggers incremented total_collected and fee_cycle_collected,
-- effectively counting each verified shop ticket twice. Keep the canonical
-- trigger and remove the duplicate alias.
drop trigger if exists shop_tickets_record_collection_fee_trigger on public.shop_tickets;

-- These are read-only projection views. Public clients need SELECT only;
-- writes must go through authenticated server endpoints and guarded RPCs.
revoke all privileges on table
  public.city_vip_seat_inventory,
  public.merkato_vip_seat_inventory,
  public.pool_seat_inventory,
  public.public_shop_listings,
  public.shop_seat_inventory
from anon, authenticated;

grant select on table
  public.city_vip_seat_inventory,
  public.merkato_vip_seat_inventory,
  public.pool_seat_inventory,
  public.public_shop_listings,
  public.shop_seat_inventory
to anon, authenticated;

-- This is a trigger-only function. It must not be exposed as a callable
-- PostgREST RPC to anonymous or signed-in users.
revoke execute on function public.create_regular_pool_seat_inventory_after_insert()
from public, anon, authenticated;

-- Fail the migration if duplicate accounting or public write access remains.
do $$
declare
  v_trigger_count integer;
begin
  select count(*)
    into v_trigger_count
  from pg_trigger t
  join pg_proc p on p.oid = t.tgfoid
  where t.tgrelid = 'public.shop_tickets'::regclass
    and p.proname = 'record_shop_collection_and_platform_fee'
    and not t.tgisinternal;

  if v_trigger_count <> 1 then
    raise exception 'Expected exactly one shop collection fee trigger; found %', v_trigger_count;
  end if;

  if has_table_privilege('anon', 'public.public_shop_listings', 'INSERT')
     or has_table_privilege('anon', 'public.shop_seat_inventory', 'UPDATE')
     or has_table_privilege('authenticated', 'public.public_shop_listings', 'DELETE')
     or has_function_privilege('anon', 'public.create_regular_pool_seat_inventory_after_insert()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.create_regular_pool_seat_inventory_after_insert()', 'EXECUTE') then
    raise exception 'Unexpected public write or trigger-function execute privilege remains';
  end if;

  if not has_table_privilege('anon', 'public.public_shop_listings', 'SELECT')
     or not has_table_privilege('anon', 'public.pool_seat_inventory', 'SELECT')
     or not has_table_privilege('authenticated', 'public.shop_seat_inventory', 'SELECT') then
    raise exception 'Required public inventory read access was not preserved';
  end if;
end;
$$;

notify pgrst, 'reload schema';
