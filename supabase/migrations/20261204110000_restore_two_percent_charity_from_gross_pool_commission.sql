alter table public.pool_commission_ledger
  add column if not exists charity_amount numeric(14,2) not null default 0,
  add column if not exists net_commission_amount numeric(14,2) not null default 0;

-- Existing ledger rows are historical snapshots. Preserve their original gross,
-- creator and platform amounts; mark them as pre-charity records rather than
-- retroactively charging charity against settled/recorded transactions.
update public.pool_commission_ledger
set charity_amount = 0,
    net_commission_amount = gross_commission_amount
where charity_amount = 0 and net_commission_amount = 0;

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
  net numeric(14,2);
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

  -- Contribution is the participant's share of the total collection (prize + commission).
  gross := case when total_r=0 then 0 else round(amt*total_r/(100+total_r),2) end;
  -- Charity is 2% of the verified participant contribution (the historical public promise),
  -- separate from pool commission. It is not a tax or an extra platform fee.
  charity_amt := round(amt*0.02,2);
  net := gross;
  creator_amt := case when total_r=0 then 0 else round(gross*creator_r/total_r,2) end;
  platform_amt := round(gross-creator_amt,2);

  insert into public.pool_commission_ledger(
    program_type,participant_id,contribution_amount,gross_commission_amount,
    total_rate,creator_rate,platform_rate,creator_commission_amount,
    platform_commission_amount,charity_amount,net_commission_amount
  )
  values(
    prog,new.id,amt,gross,total_r,creator_r,platform_r,
    creator_amt,platform_amt,charity_amt,net
  )
  on conflict(program_type,participant_id) do nothing;

  return new;
end
$function$;

comment on column public.pool_commission_ledger.charity_amount is
  '2% allocation of verified participant contribution; separate from commission, not a tax.';
comment on column public.pool_commission_ledger.net_commission_amount is
  'Gross pool commission before creator/platform split; charity is separately calculated as 2% of participant contribution.';
