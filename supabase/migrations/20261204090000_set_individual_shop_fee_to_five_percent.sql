-- Individual shop platform fee: enforce the agreed 5% rate for future fees.
-- Existing paid/pending fee ledger rows are historical snapshots and are intentionally preserved.
begin;

alter table public.shops
  alter column platform_fee_rate set default 5;

alter table public.shop_fee_ledger
  alter column fee_rate set default 5;

-- New shops and future fee cycles use 5%, while keeping the ETB 100,000 threshold.
update public.shops
set platform_fee_rate = 5,
    updated_at = now()
where platform_fee_rate is distinct from 5;

-- Correct the legacy locked configuration if it exists; it is not a historical ledger.
do $$
begin
  if to_regclass('public.shop_fee_config') is not null then
    execute 'update public.shop_fee_config set trigger_rate = 5, fee_rate = 5, updated_at = now() where id = true';
  end if;
end $$;

commit;
