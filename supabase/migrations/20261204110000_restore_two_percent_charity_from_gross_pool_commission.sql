-- Restore the agreed charity allocation: 2% of each verified participant contribution.
-- Charity is separate from pool commission; the advertised prize is not reduced.
-- Existing commission amounts and prizes remain unchanged; historical charity payables are recorded separately.

alter table public.pool_commission_ledger
  add column if not exists charity_amount numeric(14,2) not null default 0,
  add column if not exists net_commission_amount numeric(14,2) not null default 0;

update public.pool_commission_ledger
set charity_amount = round(contribution_amount * 0.02, 2),
    net_commission_amount = gross_commission_amount
where charity_amount = 0 and net_commission_amount = 0;

create unique index if not exists charity_transactions_contribution_source_uidx
  on public.charity_transactions(contribution_id, source)
  where contribution_id is not null and source = 'contribution_2_percent';

-- Backfill the charity payable for already-verified contributions. This does
-- not alter the participant's payment, prize, or historical commission split.
insert into public.charity_transactions(amount,source,user_id,contribution_id,status)
select round(contribution_amount * 0.02,2),'contribution_2_percent',user_id,id,'pending'
from public.regular_pool_participants
where payment_status='verified' and contribution_amount>0
union all
select round(contribution_amount * 0.02,2),'contribution_2_percent',user_id,id,'pending'
from public.merkato_vip_participants
where payment_status='verified' and contribution_amount>0
union all
select round(contribution_amount * 0.02,2),'contribution_2_percent',user_id,id,'pending'
from public.city_vip_participants
where payment_status='verified' and contribution_amount>0
union all
select round(contribution_amount * 0.02,2),'contribution_2_percent',user_id,id,'pending'
from public.shop_tickets
where payment_status='verified' and contribution_amount>0
on conflict(contribution_id,source)
  where contribution_id is not null and source='contribution_2_percent'
do nothing;

create or replace function public.record_pool_commission_for_verified_participant()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog','public'
as $function$
declare
  prog text;
  pid uuid;
  amt numeric(14,2);
  total_r numeric(7,3) := 20;
  creator_r numeric(7,3) := 0;
  platform_r numeric(7,3) := 20;
  gross numeric(14,2);
  charity_amt numeric(14,2);
  creator_amt numeric(14,2) := 0;
  platform_amt numeric(14,2) := 0;
  p public.pools%rowtype;
  cid text;
  pt text;
  ps date;
  cfg jsonb;
begin
  if new.payment_status is distinct from 'verified'
     or (tg_op='UPDATE' and old.payment_status is not distinct from 'verified') then
    return new;
  end if;

  amt := round(coalesce(new.contribution_amount,0),2);
  if amt <= 0 then return new; end if;

  if tg_table_name='regular_pool_participants' then
    prog:='regular'; pid:=new.pool_id;
    select * into p from public.pools where id=pid;
    if not found then raise exception 'Regular pool missing'; end if;
    total_r:=coalesce(p.admin_commission_rate,20);
    creator_r:=coalesce(p.creator_commission_rate,0);
    platform_r:=coalesce(p.platform_commission_rate,total_r-creator_r);
  elsif tg_table_name='merkato_vip_participants' then
    prog:='merkato_vip'; pid:=new.pool_id;
    select commission_total_rate,commission_creator_rate,commission_platform_rate
      into total_r,creator_r,platform_r
    from public.merkato_vip_pools where id=pid;
    if not found then raise exception 'Merkato VIP pool missing'; end if;
  elsif tg_table_name='city_vip_participants' then
    prog:='city_vip';
    cid:=coalesce(nullif(new.city_id,''),nullif(new.city,''));
    pt:=coalesce(nullif(new.pool_type,''),nullif(new.tier,''),'daily');
    ps:=coalesce(new.period_start,new.created_at::date,current_date);
    select total_rate,creator_rate,platform_rate into total_r,creator_r,platform_r
    from public.city_vip_commission_snapshots
    where city_id=cid and pool_type=pt and period_start=ps;
    if not found then
      select setting_value into cfg from public.platform_settings where setting_key='commission_rates';
      total_r:=coalesce(nullif(cfg->'programs'->'city_vip'->>'total','')::numeric,nullif(cfg->>'admin','')::numeric,20);
      creator_r:=0; platform_r:=total_r;
      insert into public.city_vip_commission_snapshots(city_id,pool_type,period_start,total_rate,creator_rate,platform_rate)
      values(cid,pt,ps,total_r,0,total_r)
      on conflict(city_id,pool_type,period_start) do nothing;
    end if;
  else
    return new;
  end if;

  if total_r<0 or total_r>100 or creator_r<0 or platform_r<0
     or abs(creator_r+platform_r-total_r)>0.001 then
    raise exception 'Invalid commission split';
  end if;

  -- First allocate 2% of the actual verified contribution to charity.
  charity_amt := round(amt*0.02,2);
  -- The remaining 98% represents prize plus commission. Extract the
  -- configured commission from that balance; never reduce the prize.
  gross := case when total_r=0 then 0
    else round((amt-charity_amt)*total_r/(100+total_r),2) end;
  creator_amt := case when total_r=0 then 0
    else round(gross*creator_r/total_r,2) end;
  platform_amt := round(gross-creator_amt,2);

  insert into public.pool_commission_ledger(
    program_type,participant_id,contribution_amount,gross_commission_amount,
    total_rate,creator_rate,platform_rate,creator_commission_amount,
    platform_commission_amount,charity_amount,net_commission_amount
  )
  values(
    prog,new.id,amt,gross,total_r,creator_r,platform_r,
    creator_amt,platform_amt,charity_amt,gross
  )
  on conflict(program_type,participant_id) do nothing;

  insert into public.charity_transactions(
    amount,source,user_id,contribution_id,status
  )
  values(
    charity_amt,'contribution_2_percent',new.user_id,new.id,'pending'
  )
  on conflict(contribution_id,source)
    where contribution_id is not null and source='contribution_2_percent'
  do nothing;

  return new;
end
$function$;

comment on column public.pool_commission_ledger.charity_amount is
  '2% allocation of the actual verified participant contribution; separate from commission and not a tax.';
comment on column public.pool_commission_ledger.net_commission_amount is
  'Commission after no charity deduction; charity is separately recorded from the verified contribution.';


-- Financial reporting is visible to active Super Admins only.
alter table public.charity_transactions enable row level security;
drop policy if exists charity_transactions_super_admin_read on public.charity_transactions;
create policy charity_transactions_super_admin_read
on public.charity_transactions
for select
to authenticated
using (
  exists (
    select 1 from public.admins a
    where a.user_id = (select auth.uid())
      and a.is_active is true
      and a.role = 'super_admin'
  )
);

alter table public.platform_earnings enable row level security;
drop policy if exists platform_earnings_super_admin_read on public.platform_earnings;
create policy platform_earnings_super_admin_read
on public.platform_earnings
for select
to authenticated
using (
  exists (
    select 1 from public.admins a
    where a.user_id = (select auth.uid())
      and a.is_active is true
      and a.role = 'super_admin'
  )
);

alter table public.shop_fee_ledger enable row level security;
drop policy if exists shop_fee_ledger_super_admin_read on public.shop_fee_ledger;
create policy shop_fee_ledger_super_admin_read
on public.shop_fee_ledger
for select
to authenticated
using (
  exists (
    select 1 from public.admins a
    where a.user_id = (select auth.uid())
      and a.is_active is true
      and a.role = 'super_admin'
  )
);


-- Independent shop tickets also carry the agreed 2% contribution charity.
-- This does not replace or alter the separate 5% shop platform fee.
create or replace function public.record_charity_for_verified_shop_ticket()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog','public'
as $function$
declare
  v_amount numeric(14,2);
begin
  if new.payment_status is distinct from 'verified'
     or (tg_op='UPDATE' and old.payment_status is not distinct from 'verified') then
    return new;
  end if;
  v_amount := round(coalesce(new.contribution_amount,0),2);
  if v_amount <= 0 then return new; end if;

  insert into public.charity_transactions(amount,source,user_id,contribution_id,status)
  values(round(v_amount*0.02,2),'contribution_2_percent',new.user_id,new.id,'pending')
  on conflict(contribution_id,source)
    where contribution_id is not null and source='contribution_2_percent'
  do nothing;
  return new;
end
$function$;

drop trigger if exists shop_tickets_record_charity on public.shop_tickets;
create trigger shop_tickets_record_charity
after insert or update of payment_status on public.shop_tickets
for each row execute function public.record_charity_for_verified_shop_ticket();

-- The agreed agent referral base is the verified contribution after the
-- separate 2% charity allocation. The referral remains 10% of that net base.
create or replace function public.record_agent_commission_from_verified_participant()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog','public'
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
     or (tg_op='UPDATE' and old.payment_status is not distinct from 'verified') then
    return new;
  end if;

  if tg_table_name='regular_pool_participants' then
    v_program_type:='regular'; v_pool_id:=new.pool_id; v_program_pool_id:=new.pool_id;
  elsif tg_table_name='city_vip_participants' then
    v_program_type:='city_vip'; v_city_code:=new.city_id; v_pool_id:=null; v_program_pool_id:=null;
  elsif tg_table_name='merkato_vip_participants' then
    v_program_type:='merkato_vip'; v_pool_id:=null; v_program_pool_id:=new.pool_id;
  elsif tg_table_name='shop_tickets' then
    v_program_type:='shop'; v_pool_id:=null; v_program_pool_id:=new.shop_id;
  else
    return new;
  end if;

  v_amount:=coalesce(new.contribution_amount,0);
  if v_amount<=0 or new.user_id is null then return new; end if;

  select ar.id,ar.agent_id,ar.referral_record_id,a.user_id
    into v_referral_id,v_agent_id,v_referral_record_id,v_agent_user_id
  from public.agent_referrals ar
  join public.agents a on a.id=ar.agent_id
  where ar.customer_id=new.user_id
    and ar.is_active is true
    and a.is_approved is true
    and (ar.program_type='all' or ar.program_type=v_program_type)
    and (a.program_type='all' or a.program_type=v_program_type)
    and (ar.city_code is null or (v_program_type='city_vip' and ar.city_code=v_city_code))
    and (a.city_code is null or (v_program_type='city_vip' and a.city_code=v_city_code))
    and (ar.pool_id is null or ar.pool_id=v_program_pool_id)
  order by ar.assigned_at desc
  limit 1;

  if v_agent_id is null or v_agent_user_id is null then return new; end if;

  -- Charity is allocated first; referral commission is 10% of the remaining 98%.
  v_commission:=round((v_amount-round(v_amount*0.02,2))*0.10,2);

  insert into public.commissions(
    user_id,agent_id,participant_id,payment_record_id,program_type,
    city_code,pool_id,program_pool_id,contribution_amount,commission_rate,
    commission_amount,role,status
  )
  values(
    v_agent_user_id,v_agent_id,new.user_id,new.id,v_program_type,
    v_city_code,v_pool_id,v_program_pool_id,v_amount,10,v_commission,'agent','pending'
  )
  on conflict(agent_id,payment_record_id,program_type)
    where agent_id is not null and payment_record_id is not null
  do nothing;

  get diagnostics v_inserted = row_count;
  if v_inserted=1 then
    update public.agent_referrals
    set first_contribution_amount=coalesce(first_contribution_amount,v_amount),
        total_contribution_amount=coalesce(total_contribution_amount,0)+v_amount,
        last_activity_at=now()
    where id=v_referral_id;

    if v_referral_record_id is not null then
      update public.referrals
      set status='confirmed',
          amount=coalesce(amount,0)+v_amount,
          confirmed_at=coalesce(confirmed_at,now())
      where id=v_referral_record_id;
    end if;
  end if;
  return new;
end
$function$;
