-- Role-neutral approval and fee records for Agent, Vendor and Organization pools.
create table if not exists public.partner_pool_approval_requests (
  id uuid primary key default gen_random_uuid(),
  pool_id uuid not null unique references public.pools(id) on delete cascade,
  creator_user_id uuid not null,
  creator_role text not null check (creator_role in ('agent','vendor','organization','creator')),
  approved_collection_target numeric(14,2) not null check (approved_collection_target > 0),
  platform_fee_rate numeric(7,3) not null default 5 check (platform_fee_rate = 5),
  platform_fee_amount numeric(14,2) not null check (platform_fee_amount >= 0),
  fee_trigger_amount numeric(14,2) not null check (fee_trigger_amount >= 0),
  payout_destination jsonb not null,
  agreement_version text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  fee_status text not null default 'not_due' check (fee_status in ('not_due','due','pending','paid')),
  verified_collection numeric(14,2) not null default 0 check (verified_collection >= 0),
  fee_due_at timestamptz,
  fee_paid_at timestamptz,
  fee_verified_by uuid,
  fee_proof_url text,
  reviewed_by uuid,
  reviewed_at timestamptz,
  admin_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists partner_pool_approval_requests_status_created_idx
  on public.partner_pool_approval_requests(status, created_at desc);
create index if not exists partner_pool_approval_requests_creator_idx
  on public.partner_pool_approval_requests(creator_user_id, created_at desc);
alter table public.partner_pool_approval_requests enable row level security;
revoke all on public.partner_pool_approval_requests from anon, authenticated;
grant select, insert, update, delete on public.partner_pool_approval_requests to service_role;

alter table public.pools
  add column if not exists offers_paused boolean not null default false,
  add column if not exists pool_creator_role text,
  add column if not exists partner_fee_status text not null default 'not_applicable',
  add column if not exists approved_collection_target numeric(14,2),
  add column if not exists partner_platform_fee_amount numeric(14,2),
  add column if not exists partner_fee_trigger_amount numeric(14,2),
  add column if not exists bank_account_name text;

create table if not exists public.partner_pool_fee_ledger (
  id uuid primary key default gen_random_uuid(),
  pool_id uuid not null references public.pools(id) on delete restrict,
  approval_request_id uuid not null references public.partner_pool_approval_requests(id) on delete restrict,
  creator_user_id uuid not null,
  fee_rate numeric(7,3) not null default 5,
  approved_collection_target numeric(14,2) not null,
  fee_amount numeric(14,2) not null,
  trigger_amount numeric(14,2) not null,
  collection_at_trigger numeric(14,2),
  status text not null default 'not_due' check (status in ('not_due','due','pending','paid')),
  proof_url text,
  submitted_at timestamptz,
  verified_at timestamptz,
  verified_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(pool_id)
);
alter table public.partner_pool_fee_ledger enable row level security;
revoke all on public.partner_pool_fee_ledger from anon, authenticated;
grant select, insert, update, delete on public.partner_pool_fee_ledger to service_role;


-- Enforce the pause at the database boundary so all regular-pool reservation
-- paths (including direct RPC calls) are blocked while the partner fee is due.
create or replace function public.guard_partner_pool_seat_reservation()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog','public'
as $function$
declare
  v_pool public.pools%rowtype;
begin
  if new.status = 'reserved' and (tg_op = 'INSERT' or old.status is distinct from 'reserved') then
    select * into v_pool from public.pools where id = new.pool_id for update;
    if not found or coalesce(v_pool.offers_paused,false)
       or coalesce(v_pool.partner_fee_status,'not_applicable') in ('due','pending') then
      raise exception 'This pool is temporarily paused and cannot accept new reservations';
    end if;
  end if;
  return new;
end;
$function$;

drop trigger if exists guard_partner_pool_seat_reservation on public.pool_seats;
create trigger guard_partner_pool_seat_reservation
before insert or update of status on public.pool_seats
for each row execute function public.guard_partner_pool_seat_reservation();

-- A verified participant payment advances only the partner pool's base
-- collection. At the fee trigger, pause reservations while keeping the pool
-- itself active and publicly visible.
create or replace function public.record_partner_pool_fee_trigger()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog','public'
as $function$
declare
  v_request public.partner_pool_approval_requests%rowtype;
  v_total numeric(14,2);
begin
  if new.payment_status is distinct from 'verified' then return new; end if;
  if tg_op = 'UPDATE' and old.payment_status is not distinct from 'verified' then return new; end if;

  select r.* into v_request
  from public.partner_pool_approval_requests r
  where r.pool_id = new.pool_id and r.status = 'approved'
  for update;

  if not found or v_request.fee_status in ('due','pending','paid') then return new; end if;

  v_total := round(coalesce(v_request.verified_collection,0) + coalesce(new.contribution_amount,0),2);
  update public.partner_pool_approval_requests
    set verified_collection = v_total, updated_at = now()
    where id = v_request.id;

  if v_request.fee_trigger_amount > 0 and v_total >= v_request.fee_trigger_amount then
    update public.partner_pool_approval_requests
      set fee_status = 'due', fee_due_at = now(), updated_at = now()
      where id = v_request.id;

    update public.partner_pool_fee_ledger
      set status = 'due', collection_at_trigger = v_total, updated_at = now()
      where pool_id = new.pool_id and status = 'not_due';

    update public.pools
      set offers_paused = true, partner_fee_status = 'due'
      where id = new.pool_id;
  end if;
  return new;
end;
$function$;

drop trigger if exists record_partner_pool_fee_trigger on public.regular_pool_participants;
create trigger record_partner_pool_fee_trigger
after insert or update of payment_status on public.regular_pool_participants
for each row execute function public.record_partner_pool_fee_trigger();

revoke all on function public.guard_partner_pool_seat_reservation() from public, anon, authenticated;
revoke all on function public.record_partner_pool_fee_trigger() from public, anon, authenticated;
