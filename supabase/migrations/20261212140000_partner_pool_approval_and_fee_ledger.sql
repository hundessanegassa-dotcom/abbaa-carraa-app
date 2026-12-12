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
  add column if not exists partner_fee_trigger_amount numeric(14,2);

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
