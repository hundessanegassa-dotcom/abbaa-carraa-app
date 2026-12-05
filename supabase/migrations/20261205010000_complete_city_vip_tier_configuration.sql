-- Complete City VIP configuration fields used by the Super Admin tier editor.
-- This migration only extends configuration; it does not alter participant or payment history.
begin;

alter table public.city_vip_config
  add column if not exists daily_cash_equivalent numeric(14,2),
  add column if not exists weekly_cash_equivalent numeric(14,2),
  add column if not exists monthly_cash_equivalent numeric(14,2),
  add column if not exists daily_fulfillment_date date,
  add column if not exists weekly_fulfillment_date date,
  add column if not exists monthly_fulfillment_date date,
  add column if not exists daily_winner_count integer not null default 1,
  add column if not exists weekly_winner_count integer not null default 1,
  add column if not exists monthly_winner_count integer not null default 1,
  add column if not exists description text,
  add column if not exists prize_description text,
  add column if not exists banner_url text,
  add column if not exists created_by uuid,
  add column if not exists updated_by uuid;

alter table public.city_vip_config
  drop constraint if exists city_vip_config_daily_winner_count_positive,
  drop constraint if exists city_vip_config_weekly_winner_count_positive,
  drop constraint if exists city_vip_config_monthly_winner_count_positive;

alter table public.city_vip_config
  add constraint city_vip_config_daily_winner_count_positive check (daily_winner_count > 0),
  add constraint city_vip_config_weekly_winner_count_positive check (weekly_winner_count > 0),
  add constraint city_vip_config_monthly_winner_count_positive check (monthly_winner_count > 0);

commit;
