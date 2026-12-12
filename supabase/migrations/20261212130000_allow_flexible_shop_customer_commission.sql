-- Independent Shop customer commission is optional: 0 disables it; 1% and above is allowed.
-- There is no platform-imposed upper percentage cap. This is separate from the 5% shop Platform Fee.
-- Existing customer commission values are preserved.

alter table public.shops
  alter column customer_commission_rate type numeric
  using customer_commission_rate::numeric;

alter table public.shops
  drop constraint if exists shops_customer_commission_rate_check;

alter table public.shops
  add constraint shops_customer_commission_rate_check
  check (customer_commission_rate >= 0);

comment on column public.shops.customer_commission_rate is
  'Optional shop-owner customer commission percentage. 0 disables it; enabled rates start at 1%. Added to the base seat contribution and disclosed before payment. Separate from the 5% Platform Fee.';
