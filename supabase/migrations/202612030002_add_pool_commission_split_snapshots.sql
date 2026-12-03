alter table public.pools
  add column if not exists creator_commission_rate numeric(5,2),
  add column if not exists platform_commission_rate numeric(5,2),
  add column if not exists creator_commission_amount numeric(14,2),
  add column if not exists platform_commission_amount numeric(14,2);

comment on column public.pools.creator_commission_rate is 'Creator commission percentage snapshotted when the pool is created.';
comment on column public.pools.platform_commission_rate is 'Platform commission percentage snapshotted when the pool is created.';
comment on column public.pools.creator_commission_amount is 'Creator commission amount snapshotted when the pool is created.';
comment on column public.pools.platform_commission_amount is 'Platform commission amount snapshotted when the pool is created.';
