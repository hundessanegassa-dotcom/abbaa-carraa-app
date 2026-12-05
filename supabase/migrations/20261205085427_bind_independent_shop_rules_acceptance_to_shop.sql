-- Bind Independent Shop Rules acceptance to the exact shop and rules version.
-- The reservation RPC checks this shop_id, user_id, agreement_type and version tuple.

alter table public.legal_acceptances
  add column if not exists shop_id uuid references public.shops(id) on delete restrict;

create index if not exists legal_acceptances_shop_user_version_idx
  on public.legal_acceptances (shop_id, user_id, agreement_type, version)
  where shop_id is not null;

comment on column public.legal_acceptances.shop_id is
  'Shop-specific legal acceptance scope. Required for independent_shop_rules acknowledgements.';
