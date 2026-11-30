-- Manual payment proof metadata used by TeleBirr and bank-transfer flows.
-- Review and apply to staging first. This migration is not applied automatically.
alter table public.city_vip_participants
  add column if not exists reference text,
  add column if not exists payment_method text,
  add column if not exists verified_at timestamptz,
  add column if not exists verified_by uuid references auth.users(id),
  add column if not exists ticket_token uuid;

alter table public.merkato_vip_participants
  add column if not exists reference text,
  add column if not exists payment_method text,
  add column if not exists verified_at timestamptz,
  add column if not exists verified_by uuid references auth.users(id),
  add column if not exists ticket_token uuid;

alter table public.regular_pool_participants
  add column if not exists reference text,
  add column if not exists payment_method text,
  add column if not exists verified_at timestamptz,
  add column if not exists verified_by uuid references auth.users(id),
  add column if not exists ticket_token uuid;

create unique index if not exists city_vip_participants_ticket_token_uidx
  on public.city_vip_participants(ticket_token) where ticket_token is not null;
create unique index if not exists merkato_vip_participants_ticket_token_uidx
  on public.merkato_vip_participants(ticket_token) where ticket_token is not null;
create unique index if not exists regular_pool_participants_ticket_token_uidx
  on public.regular_pool_participants(ticket_token) where ticket_token is not null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'city_vip_payment_method_check') then
    alter table public.city_vip_participants add constraint city_vip_payment_method_check
      check (payment_method is null or payment_method in ('telebirr','bank_transfer'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'merkato_vip_payment_method_check') then
    alter table public.merkato_vip_participants add constraint merkato_vip_payment_method_check
      check (payment_method is null or payment_method in ('telebirr','bank_transfer'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'regular_vip_payment_method_check') then
    alter table public.regular_pool_participants add constraint regular_vip_payment_method_check
      check (payment_method is null or payment_method in ('telebirr','bank_transfer'));
  end if;
end $$;
