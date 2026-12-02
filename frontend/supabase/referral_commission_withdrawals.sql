-- Agent referral attribution, verified 10% commissions, and protected withdrawal accounting.
-- Run after manual_payment_seat_rpcs.sql so City VIP has city_id and pool_type columns.

begin;

alter table public.agents
  add column if not exists referral_code text,
  add column if not exists program_type text not null default 'all',
  add column if not exists city_code text,
  add column if not exists city_name text;

alter table public.agents
  alter column referral_code set default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));

update public.agents
set referral_code = upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))
where referral_code is null or btrim(referral_code) = '';

create unique index if not exists agents_referral_code_unique
  on public.agents(referral_code);
create index if not exists agents_user_approval_idx
  on public.agents(user_id, is_approved);

alter table public.agents
  drop constraint if exists agents_program_type_check;
alter table public.agents
  add constraint agents_program_type_check
  check (program_type = any (array['all','regular','city_vip','merkato_vip']::text[]));

alter table public.agent_referrals
  add column if not exists referral_record_id uuid references public.referrals(id);

do $constraints$
begin
  if not exists (select 1 from pg_constraint where conname = 'agent_referrals_agent_id_fkey') then
    alter table public.agent_referrals add constraint agent_referrals_agent_id_fkey
      foreign key (agent_id) references public.agents(id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'agent_referrals_customer_id_profiles_fkey') then
    alter table public.agent_referrals add constraint agent_referrals_customer_id_profiles_fkey
      foreign key (customer_id) references public.profiles(id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'withdrawals_agent_id_fkey') then
    alter table public.withdrawals add constraint withdrawals_agent_id_fkey
      foreign key (agent_id) references public.agents(id) on delete cascade;
  end if;
end;
$constraints$;

create index if not exists agent_referrals_customer_active_idx
  on public.agent_referrals(customer_id, is_active);
create index if not exists agent_referrals_agent_active_idx
  on public.agent_referrals(agent_id, is_active);

create unique index if not exists agent_referrals_active_customer_agent_program_uidx
  on public.agent_referrals(customer_id, agent_id, program_type)
  where is_active is true;

alter table public.commissions
  add column if not exists agent_id uuid references public.agents(id),
  add column if not exists participant_id uuid references public.profiles(id),
  add column if not exists payment_record_id uuid,
  add column if not exists program_type text,
  add column if not exists city_code text,
  add column if not exists program_pool_id uuid,
  add column if not exists contribution_amount numeric not null default 0,
  add column if not exists commission_rate numeric not null default 10;

alter table public.commissions
  drop constraint if exists commissions_status_check;
alter table public.commissions
  add constraint commissions_status_check
  check (status = any (array['pending','paid','cancelled']::text[]));

alter table public.commissions
  drop constraint if exists commissions_program_type_check;
alter table public.commissions
  add constraint commissions_program_type_check
  check (program_type is null or program_type = any (array['regular','city_vip','merkato_vip']::text[]));

create unique index if not exists commissions_agent_payment_program_uidx
  on public.commissions(agent_id, payment_record_id, program_type)
  where agent_id is not null and payment_record_id is not null;
create index if not exists commissions_agent_status_created_idx
  on public.commissions(agent_id, status, created_at);

alter table public.withdrawals
  add column if not exists account_phone text,
  add column if not exists requested_at timestamptz not null default now(),
  add column if not exists processed_at timestamptz,
  add column if not exists processed_by uuid references auth.users(id);

alter table public.withdrawals
  drop constraint if exists withdrawals_status_check;
alter table public.withdrawals
  add constraint withdrawals_status_check
  check (status = any (array['pending','completed','rejected']::text[]));

alter table public.withdrawals
  drop constraint if exists withdrawals_payment_method_check;
alter table public.withdrawals
  add constraint withdrawals_payment_method_check
  check (payment_method = any (array['telebirr','bank_transfer']::text[]));

create index if not exists withdrawals_agent_status_requested_idx
  on public.withdrawals(agent_id, status, requested_at desc);

create table if not exists public.withdrawal_allocations (
  id uuid primary key default gen_random_uuid(),
  withdrawal_id uuid not null references public.withdrawals(id) on delete cascade,
  commission_id uuid not null references public.commissions(id),
  amount numeric not null check (amount > 0),
  created_at timestamptz not null default now(),
  unique (withdrawal_id, commission_id)
);

alter table public.withdrawal_allocations enable row level security;
revoke all on public.withdrawal_allocations from public, anon, authenticated;

-- Referral attribution and commission history are visible only to the assigned agent and active admins.
drop policy if exists agent_referrals_select_owner_admin on public.agent_referrals;
create policy agent_referrals_select_owner_admin
on public.agent_referrals for select to authenticated
using (
  public.is_admin(auth.uid())
  or exists (
    select 1 from public.agents a
    where a.id = agent_referrals.agent_id and a.user_id = auth.uid()
  )
);

-- Prevent agents from self-assigning approval status or changing their referral identity.
create or replace function public.protect_agent_privileged_fields()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
begin
  if auth.uid() = old.user_id and not public.is_admin(auth.uid()) then
    new.is_approved := old.is_approved;
    new.verified := old.verified;
    new.status := old.status;
    new.referral_code := old.referral_code;
    new.program_type := old.program_type;
  end if;
  return new;
end;
$function$;

drop trigger if exists protect_agent_privileged_fields_trigger on public.agents;
create trigger protect_agent_privileged_fields_trigger
before update on public.agents
for each row execute function public.protect_agent_privileged_fields();

-- Create one idempotent 10% commission when a referred participant's payment is verified.
create or replace function public.record_agent_commission_from_verified_participant()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_program_type text;
  v_city_code text;
  v_pool_id uuid;
  v_program_pool_id uuid;
  v_amount numeric;
  v_agent_id uuid;
  v_agent_user_id uuid;
  v_referral_id uuid;
  v_referral_record_id uuid;
  v_commission numeric;
  v_inserted integer := 0;
begin
  if new.payment_status <> 'verified'
     or (tg_op = 'UPDATE' and old.payment_status is not distinct from 'verified') then
    return new;
  end if;

  if tg_table_name = 'regular_pool_participants' then
    v_program_type := 'regular';
    v_pool_id := new.pool_id;
    v_program_pool_id := new.pool_id;
  elsif tg_table_name = 'city_vip_participants' then
    v_program_type := 'city_vip';
    v_city_code := new.city_id;
    v_pool_id := null;
    v_program_pool_id := null;
  elsif tg_table_name = 'merkato_vip_participants' then
    v_program_type := 'merkato_vip';
    v_pool_id := null;
    v_program_pool_id := new.pool_id;
  else
    return new;
  end if;

  v_amount := coalesce(new.contribution_amount, 0);
  if v_amount <= 0 or new.user_id is null then
    return new;
  end if;

  select ar.id, ar.agent_id, ar.referral_record_id, a.user_id
    into v_referral_id, v_agent_id, v_referral_record_id, v_agent_user_id
  from public.agent_referrals ar
  join public.agents a on a.id = ar.agent_id
  where ar.customer_id = new.user_id
    and ar.is_active is true
    and a.is_approved is true
    and (ar.program_type = 'all' or ar.program_type = v_program_type)
    and (a.program_type = 'all' or a.program_type = v_program_type)
    and (ar.city_code is null or (v_program_type = 'city_vip' and ar.city_code = v_city_code))
    and (a.city_code is null or (v_program_type = 'city_vip' and a.city_code = v_city_code))
    and (ar.pool_id is null or ar.pool_id = v_program_pool_id)
  order by ar.assigned_at desc
  limit 1;

  if v_agent_id is null or v_agent_user_id is null then
    return new;
  end if;

  v_commission := round(v_amount * 0.10, 2);

  insert into public.commissions(
    user_id, agent_id, participant_id, payment_record_id, program_type,
    city_code, pool_id, program_pool_id, contribution_amount, commission_rate,
    commission_amount, role, status
  )
  values (
    v_agent_user_id, v_agent_id, new.user_id, new.id, v_program_type,
    v_city_code, v_pool_id, v_program_pool_id, v_amount, 10, v_commission, 'agent', 'pending'
  )
  on conflict (agent_id, payment_record_id, program_type)
    where agent_id is not null and payment_record_id is not null
  do nothing;

  get diagnostics v_inserted = row_count;
  if v_inserted = 1 then
    update public.agent_referrals
    set first_contribution_amount = coalesce(first_contribution_amount, v_amount),
        total_contribution_amount = coalesce(total_contribution_amount, 0) + v_amount,
        last_activity_at = now()
    where id = v_referral_id;

    if v_referral_record_id is not null then
      update public.referrals
      set status = 'confirmed',
          amount = coalesce(amount, 0) + v_amount,
          confirmed_at = coalesce(confirmed_at, now())
      where id = v_referral_record_id;
    end if;
  end if;

  return new;
end;
$function$;

revoke all on function public.record_agent_commission_from_verified_participant() from public, anon, authenticated;
revoke all on function public.protect_agent_privileged_fields() from public, anon, authenticated;

drop trigger if exists record_regular_agent_commission on public.regular_pool_participants;
create trigger record_regular_agent_commission
after insert or update of payment_status on public.regular_pool_participants
for each row execute function public.record_agent_commission_from_verified_participant();

drop trigger if exists record_city_agent_commission on public.city_vip_participants;
create trigger record_city_agent_commission
after insert or update of payment_status on public.city_vip_participants
for each row execute function public.record_agent_commission_from_verified_participant();

drop trigger if exists record_merkato_agent_commission on public.merkato_vip_participants;
create trigger record_merkato_agent_commission
after insert or update of payment_status on public.merkato_vip_participants
for each row execute function public.record_agent_commission_from_verified_participant();

-- Direct client inserts are replaced by the authenticated server endpoint, which reserves funds atomically.
drop policy if exists withdrawals_insert_owner_pending on public.withdrawals;

create or replace function public.request_agent_withdrawal(
  p_user_id uuid,
  p_amount numeric,
  p_payment_method text,
  p_account_number text,
  p_account_name text,
  p_account_phone text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_agent public.agents%rowtype;
  v_withdrawal_id uuid;
  v_available numeric := 0;
  v_remaining numeric;
  v_commission record;
  v_allocated numeric;
  v_take numeric;
begin
  if p_user_id is null or p_amount is null or p_amount < 100
     or p_payment_method is null or p_payment_method not in ('telebirr','bank_transfer')
     or (p_payment_method = 'bank_transfer' and coalesce(trim(p_account_number), '') = '')
     or (p_payment_method = 'telebirr' and coalesce(trim(p_account_phone), '') = '') then
    raise exception 'Invalid withdrawal request';
  end if;

  select * into v_agent
  from public.agents
  where user_id = p_user_id and is_approved is true
  for update;

  if not found then
    raise exception 'Approved agent account required';
  end if;

  select coalesce(sum(c.commission_amount - coalesce(a.allocated, 0)), 0)
    into v_available
  from public.commissions c
  left join lateral (
    select sum(wa.amount) as allocated
    from public.withdrawal_allocations wa
    join public.withdrawals w on w.id = wa.withdrawal_id
    where wa.commission_id = c.id and w.status in ('pending','completed')
  ) a on true
  where c.agent_id = v_agent.id and c.status = 'pending';

  if p_amount > v_available then
    raise exception 'Withdrawal amount exceeds available commission balance';
  end if;

  insert into public.withdrawals(
    agent_id, amount, payment_method, account_number, account_name,
    account_phone, status, requested_at
  )
  values (
    v_agent.id, p_amount, p_payment_method,
    case when p_payment_method = 'telebirr' then p_account_phone else trim(p_account_number) end,
    coalesce(nullif(trim(p_account_name), ''), v_agent.full_name, 'Agent'),
    nullif(trim(p_account_phone), ''), 'pending', now()
  )
  returning id into v_withdrawal_id;

  v_remaining := p_amount;
  for v_commission in
    select c.id, c.commission_amount,
      coalesce((
        select sum(wa.amount)
        from public.withdrawal_allocations wa
        join public.withdrawals w on w.id = wa.withdrawal_id
        where wa.commission_id = c.id and w.status in ('pending','completed')
      ), 0) as allocated
    from public.commissions c
    where c.agent_id = v_agent.id and c.status = 'pending'
    order by c.created_at, c.id
    for update
  loop
    exit when v_remaining <= 0;
    v_allocated := coalesce(v_commission.allocated, 0);
    v_take := least(v_remaining, greatest(v_commission.commission_amount - v_allocated, 0));
    if v_take > 0 then
      insert into public.withdrawal_allocations(withdrawal_id, commission_id, amount)
      values (v_withdrawal_id, v_commission.id, v_take);
      v_remaining := v_remaining - v_take;
    end if;
  end loop;

  if v_remaining > 0 then
    raise exception 'Could not reserve the full withdrawal amount';
  end if;

  return jsonb_build_object(
    'success', true,
    'withdrawal_id', v_withdrawal_id,
    'amount', p_amount,
    'available_after', v_available - p_amount
  );
end;
$function$;

create or replace function public.get_agent_available_balance(p_user_id uuid)
returns numeric
language sql
security definer
set search_path = pg_catalog, public
as $function$
  select coalesce(sum(c.commission_amount - coalesce(a.allocated, 0)), 0)
  from public.commissions c
  join public.agents ag on ag.id = c.agent_id
  left join lateral (
    select sum(wa.amount) as allocated
    from public.withdrawal_allocations wa
    join public.withdrawals w on w.id = wa.withdrawal_id
    where wa.commission_id = c.id and w.status in ('pending','completed')
  ) a on true
  where ag.user_id = p_user_id and ag.is_approved is true and c.status = 'pending';
$function$;

create or replace function public.process_agent_withdrawal(
  p_withdrawal_id uuid,
  p_admin_id uuid,
  p_approved boolean
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_withdrawal public.withdrawals%rowtype;
  v_agent public.agents%rowtype;
begin
  if p_admin_id is null or p_approved is null or not exists (
    select 1 from public.admins where user_id = p_admin_id and is_active is true
  ) then
    raise exception 'Administrator authorization required';
  end if;

  select * into v_withdrawal
  from public.withdrawals
  where id = p_withdrawal_id
  for update;

  if not found or v_withdrawal.status <> 'pending' then
    raise exception 'Withdrawal is no longer pending';
  end if;

  select * into v_agent from public.agents where id = v_withdrawal.agent_id for update;
  if not found then
    raise exception 'Agent account not found';
  end if;

  update public.withdrawals
  set status = case when p_approved then 'completed' else 'rejected' end,
      processed_at = now(),
      processed_by = p_admin_id
  where id = p_withdrawal_id;

  if p_approved then
    update public.commissions c
    set status = 'paid'
    where c.agent_id = v_agent.id
      and c.status = 'pending'
      and (
        select coalesce(sum(wa.amount), 0)
        from public.withdrawal_allocations wa
        join public.withdrawals w on w.id = wa.withdrawal_id
        where wa.commission_id = c.id and w.status = 'completed'
      ) >= c.commission_amount;
  end if;

  return jsonb_build_object('success', true, 'status', case when p_approved then 'completed' else 'rejected' end);
end;
$function$;

revoke all on function public.request_agent_withdrawal(uuid, numeric, text, text, text, text) from public, anon, authenticated;
revoke all on function public.get_agent_available_balance(uuid) from public, anon, authenticated;
revoke all on function public.process_agent_withdrawal(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.request_agent_withdrawal(uuid, numeric, text, text, text, text) to service_role;
grant execute on function public.get_agent_available_balance(uuid) to service_role;
grant execute on function public.process_agent_withdrawal(uuid, uuid, boolean) to service_role;

commit;
