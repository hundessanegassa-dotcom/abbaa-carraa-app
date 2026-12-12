-- The shop owner's optional customer commission is added to the participant's seat payment,
-- but it is not part of the base collection used to calculate or trigger the 5% Platform Fee.
-- Preserve gross totals for accounting; use base_amount for fee-trigger eligibility.

create or replace function public.record_shop_collection_and_platform_fee()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_shop public.shops%rowtype;
  v_verified_gross_total numeric;
  v_verified_base_total numeric;
  v_locked_fee numeric;
  v_trigger_amount numeric;
begin
  if new.payment_status is distinct from 'verified' then return new; end if;
  if tg_op = 'UPDATE' and old.payment_status is not distinct from 'verified' then return new; end if;

  select * into v_shop from public.shops where id = new.shop_id for update;
  if not found then raise exception 'Shop not found for verified ticket'; end if;

  v_verified_gross_total := coalesce(v_shop.total_collected, 0) + coalesce(new.contribution_amount, 0);
  v_verified_base_total := coalesce(v_shop.fee_cycle_collected, 0)
    + coalesce(new.base_amount, new.contribution_amount, 0);
  v_locked_fee := coalesce(v_shop.platform_fee_amount, v_shop.platform_fee_due, 0);
  v_trigger_amount := coalesce(v_shop.platform_fee_threshold, v_locked_fee);

  update public.shops
  set total_collected = v_verified_gross_total,
      fee_cycle_collected = v_verified_base_total,
      updated_at = now()
  where id = new.shop_id;

  if v_shop.platform_fee_status in ('paid', 'due', 'pending') then
    return new;
  end if;

  if v_locked_fee > 0 and v_trigger_amount > 0 and v_verified_base_total >= v_trigger_amount then
    update public.shops
    set platform_fee_due = v_locked_fee,
        platform_fee_amount = v_locked_fee,
        platform_fee_status = 'due',
        offers_paused = true,
        updated_at = now()
    where id = new.shop_id;

    insert into public.shop_fee_ledger(
      shop_id, fee_amount, fee_rate, fee_threshold, collection_amount, status
    )
    values (
      new.shop_id, v_locked_fee, 5, v_trigger_amount, v_verified_base_total, 'due'
    )
    on conflict do nothing;
  end if;

  return new;
end;
$function$;

drop trigger if exists shop_ticket_fee_trigger on public.shop_tickets;
drop trigger if exists record_shop_collection_and_platform_fee_trigger on public.shop_tickets;
drop trigger if exists shop_tickets_record_collection_fee on public.shop_tickets;
drop trigger if exists shop_tickets_record_collection_fee_trigger on public.shop_tickets;
create trigger record_shop_collection_and_platform_fee_trigger
after insert or update of payment_status on public.shop_tickets
for each row execute function public.record_shop_collection_and_platform_fee();

revoke all on function public.record_shop_collection_and_platform_fee() from public, anon, authenticated;
