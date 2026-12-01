-- PrizeHub reliability follow-up.
-- Apply only after 202611300001_prizehub_payment_ticket_reliability.sql
-- has been reviewed and installed on a dedicated staging database.
-- The first migration already defines the audited multi-winner draw functions
-- and public.pool_winners; this follow-up deliberately does not replace them.

-- The Chapa shop finalizer INSERTs shop_tickets with payment_status='verified'.
-- Therefore the platform-fee trigger must run on INSERT as well as later
-- transitions into verified. The trigger function must not read OLD on INSERT.
create or replace function public.apply_shop_platform_fee_trigger()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop public.shops%rowtype;
  v_config public.shop_fee_config%rowtype;
  v_collected numeric(14,2);
  v_target numeric(14,2);
  v_trigger numeric(14,2);
  v_fee numeric(14,2);
begin
  if new.payment_status <> 'verified' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.payment_status = 'verified' then
    return new;
  end if;

  select * into v_shop
  from public.shops
  where id = new.shop_id
  for update;
  if not found or v_shop.total_seats is null or v_shop.contribution_amount is null then
    return new;
  end if;

  -- Fixed platform rule: both the collection trigger and fee are 2% of
  -- the shop's full advertised collection target. This is independent of
  -- the shop's optional customer commission rate.
  v_target := v_shop.contribution_amount * v_shop.total_seats;
  v_trigger := round(v_target * 0.02, 2);
  v_fee := round(v_target * 0.02, 2);

  select coalesce(sum(contribution_amount), 0)
    into v_collected
    from public.shop_tickets
    where shop_id = new.shop_id and payment_status = 'verified';

  update public.shops
    set platform_fee_target = v_target,
        platform_fee_trigger_amount = v_trigger,
        platform_fee_amount = v_fee
    where id = new.shop_id;

  if v_collected >= v_trigger and not exists (
    select 1 from public.shop_fee_ledger where shop_id = new.shop_id
  ) then
    insert into public.shop_fee_ledger (
      shop_id, offer_target, trigger_amount, fee_amount,
      verified_collection_at_trigger
    ) values (
      new.shop_id, v_target, v_trigger, v_fee, v_collected
    );

    update public.shops
      set platform_fee_status = 'due',
          platform_fee_due_at = now(),
          offers_paused = true
      where id = new.shop_id;
  end if;
  return new;
end;
$$;

drop trigger if exists shop_ticket_fee_trigger on public.shop_tickets;
create trigger shop_ticket_fee_trigger
after insert or update of payment_status on public.shop_tickets
for each row execute function public.apply_shop_platform_fee_trigger();

-- Backfill seat inventory for existing pools without changing pool terms.
-- Verified legacy bank-transfer and previously verified contribution seats
-- stay taken; seats with no verified record become available.
insert into public.pool_seats (pool_id, seat_number, status, user_id)
select
  p.id,
  seat.seat_number,
  case when paid.user_id is not null then 'taken' else 'available' end,
  paid.user_id
from public.pools p
cross join lateral generate_series(1, p.total_seats) as seat(seat_number)
left join lateral (
  select entries.user_id
  from (
    select r.user_id, r.created_at
    from public.regular_pool_participants r
    where r.pool_id = p.id
      and r.payment_status = 'verified'
      and seat.seat_number = any(coalesce(r.seat_numbers, '{}'::integer[]))
    union all
    select c.user_id, c.created_at
    from public.contributions c
    where c.pool_id = p.id
      and c.status = 'completed'
      and seat.seat_number = any(coalesce(c.seat_numbers, '{}'::integer[]))
  ) entries
  order by entries.created_at
  limit 1
) paid on true
where p.total_seats > 0
on conflict (pool_id, seat_number) do nothing;
