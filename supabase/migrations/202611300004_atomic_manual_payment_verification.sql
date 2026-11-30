-- Atomic manual payment verification for Regular, City VIP and Merkato VIP.
-- Install only after migrations 001 and 003 have been reviewed on staging.
create or replace function public.verify_manual_pool_payment(
  p_program_type text,
  p_participant_id uuid,
  p_admin_id uuid,
  p_approved boolean
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid;
  v_pool_id uuid;
  v_amount numeric(14,2);
  v_seats integer[];
  v_status text;
  v_ticket_token uuid;
  v_city text;
  v_tier text;
  v_pool_type text;
  v_seat_pool_id text;
  v_updated integer;
  v_allocation jsonb;
begin
  if p_program_type not in ('regular','city','merkato') then
    raise exception 'Unsupported manual payment program';
  end if;
  if p_participant_id is null or p_admin_id is null or p_approved is null then
    raise exception 'Missing manual payment verification details';
  end if;

  if p_program_type='regular' then
    select user_id,pool_id,contribution_amount,coalesce(seat_numbers,'{}'::integer[]),
           payment_status,ticket_token
      into v_user_id,v_pool_id,v_amount,v_seats,v_status,v_ticket_token
      from public.regular_pool_participants
      where id=p_participant_id
      for update;
  elsif p_program_type='city' then
    select user_id,contribution_amount,coalesce(seat_numbers,'{}'::integer[]),
           payment_status,ticket_token,city,pool_type
      into v_user_id,v_amount,v_seats,v_status,v_ticket_token,v_city,v_pool_type
      from public.city_vip_participants
      where id=p_participant_id
      for update;
  else
    select user_id,contribution_amount,coalesce(seat_numbers,'{}'::integer[]),
           payment_status,ticket_token,tier,pool_type
      into v_user_id,v_amount,v_seats,v_status,v_ticket_token,v_tier,v_pool_type
      from public.merkato_vip_participants
      where id=p_participant_id
      for update;
  end if;

  if not found then raise exception 'Participant payment record not found'; end if;
  if v_user_id is null or v_amount is null or v_amount<=0 then
    raise exception 'Participant payment record is incomplete';
  end if;

  if v_status='verified' then
    if p_approved then
      return jsonb_build_object('success',true,'already_verified',true,'ticket_token',v_ticket_token);
    end if;
    raise exception 'Verified payment cannot be rejected here; use audited reversal process';
  end if;
  if v_status not in ('pending','pending_verification') then
    raise exception 'Only pending payment proofs can be reviewed';
  end if;
  if p_approved and cardinality(v_seats)<1 then
    raise exception 'No reserved seats are linked to this payment';
  end if;

  if p_program_type='regular' then
    update public.regular_pool_participants
      set payment_status=case when p_approved then 'verified' else 'rejected' end,
          status=case when p_approved then 'active' else 'cancelled' end,
          verified_at=case when p_approved then coalesce(verified_at,now()) else verified_at end,
          verified_by=case when p_approved then p_admin_id else verified_by end,
          ticket_token=case when p_approved then coalesce(ticket_token,gen_random_uuid()) else ticket_token end
      where id=p_participant_id;
    update public.pool_seats
      set status=case when p_approved then 'taken' else 'available' end,
          user_id=case when p_approved then v_user_id else null end,
          reserved_by=null,reserved_until=null,reserved_at=null,
          updated_at=now()
      where pool_id=v_pool_id and seat_number=any(v_seats) and reserved_by=v_user_id;
    get diagnostics v_updated=row_count;
  elsif p_program_type='city' then
    update public.city_vip_participants
      set payment_status=case when p_approved then 'verified' else 'rejected' end,
          status=case when p_approved then 'active' else 'cancelled' end,
          verified_at=case when p_approved then coalesce(verified_at,now()) else verified_at end,
          verified_by=case when p_approved then p_admin_id else verified_by end,
          ticket_token=case when p_approved then coalesce(ticket_token,gen_random_uuid()) else ticket_token end
      where id=p_participant_id;
    select pool_id into v_seat_pool_id
      from public.city_vip_seats
      where seat_number=any(v_seats) and reserved_by=v_user_id and status='reserved'
      group by pool_id
      having count(distinct seat_number)=cardinality(v_seats)
      order by max(reserved_at) desc
      limit 1;
    if v_seat_pool_id is null then
      if p_approved then raise exception 'City seat reservation could not be matched to this payment'; end if;
    else
      update public.city_vip_seats
        set status=case when p_approved then 'taken' else 'available' end,
            user_id=case when p_approved then v_user_id else null end,
            reserved_by=null,reserved_until=null,reserved_at=null
        where pool_id=v_seat_pool_id and seat_number=any(v_seats) and reserved_by=v_user_id;
    end if;
    get diagnostics v_updated=row_count;
  else
    update public.merkato_vip_participants
      set payment_status=case when p_approved then 'verified' else 'rejected' end,
          status=case when p_approved then 'active' else 'cancelled' end,
          verified_at=case when p_approved then coalesce(verified_at,now()) else verified_at end,
          verified_by=case when p_approved then p_admin_id else verified_by end,
          ticket_token=case when p_approved then coalesce(ticket_token,gen_random_uuid()) else ticket_token end
      where id=p_participant_id;
    select pool_id into v_seat_pool_id
      from public.merkato_vip_seats
      where seat_number=any(v_seats) and reserved_by=v_user_id and status='reserved'
      group by pool_id
      having count(distinct seat_number)=cardinality(v_seats)
      order by max(reserved_at) desc
      limit 1;
    if v_seat_pool_id is null then
      if p_approved then raise exception 'Merkato seat reservation could not be matched to this payment'; end if;
    else
      update public.merkato_vip_seats
        set status=case when p_approved then 'taken' else 'available' end,
            user_id=case when p_approved then v_user_id else null end,
            reserved_by=null,reserved_until=null,reserved_at=null
        where pool_id=v_seat_pool_id and seat_number=any(v_seats) and reserved_by=v_user_id;
    end if;
    get diagnostics v_updated=row_count;
  end if;

  if p_approved and cardinality(v_seats)>0 and v_updated<>cardinality(v_seats) then
    raise exception 'Seat reservation mismatch: expected %, updated %. No changes were committed',
      cardinality(v_seats),v_updated;
  end if;

  if p_approved then
    if p_program_type='regular' then
      update public.pools
        set current_amount=coalesce(current_amount,0)+v_amount
        where id=v_pool_id;
      if not found then raise exception 'Regular pool was not found'; end if;
    end if;
    v_allocation:=public.allocate_pool_commission(
      p_participant_id,v_pool_id,v_user_id,v_amount,
      case when p_program_type='regular' then 'regular'
           when p_program_type='city' then 'city_vip'
           else 'merkato_vip' end,
      v_city
    );
  end if;

  return jsonb_build_object(
    'success',true,
    'payment_status',case when p_approved then 'verified' else 'rejected' end,
    'ticket_token',case when p_approved then v_ticket_token else null end,
    'commission_allocation',v_allocation
  );
end;
$$;

revoke all on function public.verify_manual_pool_payment(text,uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.verify_manual_pool_payment(text,uuid,uuid,boolean) to service_role;

-- Server-authoritative seat reservation and participant creation for Regular pools.
create or replace function public.reserve_regular_pool_seats(
  p_pool_id uuid,
  p_user_id uuid,
  p_seat_numbers integer[]
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_pool public.pools%rowtype;
  v_price numeric(14,2);
  v_count integer;
  v_participant_id uuid;
  v_ticket_number text;
begin
  if p_pool_id is null or p_user_id is null or p_seat_numbers is null
     or cardinality(p_seat_numbers)<1 or cardinality(p_seat_numbers)>50 then
    raise exception 'Choose between 1 and 50 seats';
  end if;
  if cardinality(p_seat_numbers)<>(select count(distinct seat) from unnest(p_seat_numbers) as u(seat))
     or exists(select 1 from unnest(p_seat_numbers) as u(seat) where seat is null or seat<1) then
    raise exception 'Seat numbers must be unique positive integers';
  end if;

  select * into v_pool from public.pools where id=p_pool_id for update;
  if not found or v_pool.status<>'active' then raise exception 'Pool is not open'; end if;
  v_price:=coalesce(v_pool.contribution_amount,v_pool.entry_fee);
  if v_price is null or v_price<=0 then raise exception 'Pool contribution price is not configured'; end if;

  perform 1 from public.pool_seats
    where pool_id=p_pool_id and seat_number=any(p_seat_numbers)
    order by seat_number for update;
  select count(*) into v_count from public.pool_seats
    where pool_id=p_pool_id and seat_number=any(p_seat_numbers)
      and (status='available' or (status='reserved' and reserved_until<=now()));
  if v_count<>cardinality(p_seat_numbers) then
    raise exception 'One or more selected seats are no longer available';
  end if;

  v_ticket_number:='PH-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,12));
  insert into public.regular_pool_participants(
    user_id,user_email,user_name,pool_id,pool_name,seat_numbers,
    contribution_amount,prize_amount,payment_status,ticket_number,status,created_at
  ) values(
    p_user_id,
    (select email from auth.users where id=p_user_id),
    coalesce((select raw_user_meta_data->>'full_name' from auth.users where id=p_user_id),'Participant'),
    p_pool_id,coalesce(v_pool.prize_name,v_pool.name),p_seat_numbers,
    v_price*cardinality(p_seat_numbers),v_pool.target_amount,'pending',
    v_ticket_number,'active',now()
  ) returning id into v_participant_id;

  update public.pool_seats set status='reserved',user_id=null,reserved_by=p_user_id,
    reserved_at=now(),reserved_until=now()+interval '15 minutes',updated_at=now()
    where pool_id=p_pool_id and seat_number=any(p_seat_numbers);

  return jsonb_build_object(
    'success',true,'participant_id',v_participant_id,'ticket_number',v_ticket_number,
    'amount',v_price*cardinality(p_seat_numbers),'seat_numbers',p_seat_numbers
  );
end;
$$;
revoke all on function public.reserve_regular_pool_seats(uuid,uuid,integer[]) from public,anon,authenticated;
grant execute on function public.reserve_regular_pool_seats(uuid,uuid,integer[]) to service_role;

-- Submit a manual payment proof and extend only the submitter's reserved seats atomically.
create or replace function public.submit_manual_pool_payment_proof(
  p_program_type text,
  p_participant_id uuid,
  p_user_id uuid,
  p_payment_method text,
  p_reference text,
  p_proof_url text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_owner uuid;
  v_status text;
  v_seats integer[];
  v_pool_id uuid;
  v_city text;
  v_pool_type text;
  v_tier text;
  v_seat_pool_id text;
  v_updated integer;
  v_existing_url text;
begin
  if p_program_type not in ('regular','city','merkato') then
    raise exception 'Unsupported payment program';
  end if;
  if p_payment_method not in ('telebirr','bank_transfer') then
    raise exception 'Choose TeleBirr or CBE bank transfer';
  end if;
  if p_proof_url is null or length(trim(p_proof_url))=0 then
    raise exception 'Payment screenshot is required';
  end if;
  if p_reference is not null and length(p_reference)>120 then
    raise exception 'Transaction reference is too long';
  end if;

  if p_program_type='regular' then
    select user_id,payment_status,coalesce(seat_numbers,'{}'::integer[]),pool_id,payment_proof_url
      into v_owner,v_status,v_seats,v_pool_id,v_existing_url
      from public.regular_pool_participants where id=p_participant_id for update;
  elsif p_program_type='city' then
    select user_id,payment_status,coalesce(seat_numbers,'{}'::integer[]),city,pool_type,payment_proof_url
      into v_owner,v_status,v_seats,v_city,v_pool_type,v_existing_url
      from public.city_vip_participants where id=p_participant_id for update;
  else
    select user_id,payment_status,coalesce(seat_numbers,'{}'::integer[]),tier,pool_type,payment_proof_url
      into v_owner,v_status,v_seats,v_tier,v_pool_type,v_existing_url
      from public.merkato_vip_participants where id=p_participant_id for update;
  end if;

  if not found or v_owner is distinct from p_user_id then
    raise exception 'Payment record not found for this account';
  end if;
  if v_status='pending_verification' and v_existing_url=p_proof_url then
    return jsonb_build_object('success',true,'already_submitted',true);
  end if;
  if v_status<>'pending' then
    raise exception 'Only a pending payment record can receive proof';
  end if;
  if cardinality(v_seats)<1 then raise exception 'No reserved seats are linked to this payment'; end if;

  if p_program_type='regular' then
    update public.regular_pool_participants
      set payment_status='pending_verification',payment_proof_url=p_proof_url,
          payment_method=p_payment_method,reference=nullif(trim(coalesce(p_reference,'')),''),
          payment_submitted_at=now()
      where id=p_participant_id and user_id=p_user_id;
    update public.pool_seats set reserved_until=now()+interval '24 hours',updated_at=now()
      where pool_id=v_pool_id and seat_number=any(v_seats) and reserved_by=p_user_id and status='reserved';
  elsif p_program_type='city' then
    update public.city_vip_participants
      set payment_status='pending_verification',payment_proof_url=p_proof_url,
          payment_method=p_payment_method,reference=nullif(trim(coalesce(p_reference,'')),''),
          payment_submitted_at=now()
      where id=p_participant_id and user_id=p_user_id;
    select pool_id into v_seat_pool_id
      from public.city_vip_seats
      where seat_number=any(v_seats) and reserved_by=p_user_id and status='reserved'
      group by pool_id
      having count(distinct seat_number)=cardinality(v_seats)
      order by max(reserved_at) desc
      limit 1;
    if v_seat_pool_id is null then raise exception 'City seat reservation could not be matched to this payment'; end if;
    update public.city_vip_seats set reserved_until=now()+interval '24 hours'
      where pool_id=v_seat_pool_id and seat_number=any(v_seats) and reserved_by=p_user_id and status='reserved';
  else
    update public.merkato_vip_participants
      set payment_status='pending_verification',payment_proof_url=p_proof_url,
          payment_method=p_payment_method,reference=nullif(trim(coalesce(p_reference,'')),''),
          payment_submitted_at=now()
      where id=p_participant_id and user_id=p_user_id;
    select pool_id into v_seat_pool_id
      from public.merkato_vip_seats
      where seat_number=any(v_seats) and reserved_by=p_user_id and status='reserved'
      group by pool_id
      having count(distinct seat_number)=cardinality(v_seats)
      order by max(reserved_at) desc
      limit 1;
    if v_seat_pool_id is null then raise exception 'Merkato seat reservation could not be matched to this payment'; end if;
    update public.merkato_vip_seats set reserved_until=now()+interval '24 hours'
      where pool_id=v_seat_pool_id and seat_number=any(v_seats) and reserved_by=p_user_id and status='reserved';
  end if;
  get diagnostics v_updated=row_count;
  if v_updated<>cardinality(v_seats) then
    raise exception 'Seat reservation mismatch: expected %, updated %. No payment proof was submitted',
      cardinality(v_seats),v_updated;
  end if;
  return jsonb_build_object('success',true,'payment_status','pending_verification');
end;
$$;
revoke all on function public.submit_manual_pool_payment_proof(text,uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.submit_manual_pool_payment_proof(text,uuid,uuid,text,text,text) to service_role;

-- Server-authoritative City VIP seat reservation using the Platform Admin city configuration.
create or replace function public.reserve_city_vip_seats(
  p_city_id text,
  p_pool_type text,
  p_user_id uuid,
  p_seat_numbers integer[]
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_config public.city_vip_config%rowtype;
  v_price numeric(14,2);
  v_prize numeric(14,2);
  v_enabled boolean;
  v_total integer;
  v_count integer;
  v_participant_id uuid;
  v_ticket_number text;
  v_pool_id text;
begin
  if p_city_id is null or p_pool_type is null or p_pool_type not in ('daily','weekly','monthly')
     or p_user_id is null or p_seat_numbers is null
     or cardinality(p_seat_numbers)<1 or cardinality(p_seat_numbers)>50 then
    raise exception 'Invalid City VIP seat reservation';
  end if;
  if cardinality(p_seat_numbers)<>(select count(distinct seat) from unnest(p_seat_numbers) as u(seat))
     or exists(select 1 from unnest(p_seat_numbers) as u(seat) where seat is null or seat<1) then
    raise exception 'Seat numbers must be unique positive integers';
  end if;

  select * into v_config from public.city_vip_config
    where city_id=p_city_id and is_active=true for update;
  if not found then raise exception 'City VIP program is not active for this city'; end if;

  if p_pool_type='daily' then
    v_enabled:=v_config.daily_pool_enabled;
    v_total:=v_config.daily_total_seats;
    v_price:=v_config.daily_entry;
    v_prize:=v_config.daily_prize;
  elsif p_pool_type='weekly' then
    v_enabled:=v_config.weekly_pool_enabled;
    v_total:=v_config.weekly_total_seats;
    v_price:=v_config.weekly_entry;
    v_prize:=v_config.weekly_prize;
  else
    v_enabled:=v_config.monthly_pool_enabled;
    v_total:=v_config.monthly_total_seats;
    v_price:=v_config.monthly_entry;
    v_prize:=v_config.monthly_prize;
  end if;
  if not coalesce(v_enabled,false) or coalesce(v_price,0)<=0 or coalesce(v_prize,0)<=0
     or coalesce(v_total,0)<1 or v_total>50000 then
    raise exception 'This City VIP pool period is not available';
  end if;
  if exists(select 1 from unnest(p_seat_numbers) as u(seat) where seat>v_total) then
    raise exception 'A selected seat is outside the configured City VIP inventory';
  end if;

  v_pool_id:='city_'||p_city_id||'_'||p_pool_type;
  perform 1 from public.city_vip_seats
    where pool_id=v_pool_id and seat_number=any(p_seat_numbers)
    order by seat_number for update;
  select count(*) into v_count from public.city_vip_seats
    where pool_id=v_pool_id and seat_number=any(p_seat_numbers)
      and (status='available' or (status='reserved' and reserved_until<=now()));
  if v_count<>cardinality(p_seat_numbers) then
    raise exception 'One or more selected City VIP seats are no longer available';
  end if;

  v_ticket_number:='CT-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,12));
  insert into public.city_vip_participants(
    user_id,user_email,user_name,city,tier,pool_type,seat_numbers,
    contribution_amount,prize_amount,payment_status,ticket_number,status,created_at
  ) values(
    p_user_id,
    (select email from auth.users where id=p_user_id),
    coalesce((select raw_user_meta_data->>'full_name' from auth.users where id=p_user_id),'Participant'),
    p_city_id,p_pool_type,p_pool_type,p_seat_numbers,
    v_price*cardinality(p_seat_numbers),v_prize,'pending',v_ticket_number,'active',now()
  ) returning id into v_participant_id;

  update public.city_vip_seats set status='reserved',user_id=null,reserved_by=p_user_id,
    reserved_at=now(),reserved_until=now()+interval '15 minutes'
    where pool_id=v_pool_id and seat_number=any(p_seat_numbers);

  return jsonb_build_object(
    'success',true,'participant_id',v_participant_id,'ticket_number',v_ticket_number,
    'amount',v_price*cardinality(p_seat_numbers),'seat_numbers',p_seat_numbers,
    'city_id',p_city_id,'pool_type',p_pool_type
  );
end;
$$;
revoke all on function public.reserve_city_vip_seats(text,text,uuid,integer[]) from public,anon,authenticated;
grant execute on function public.reserve_city_vip_seats(text,text,uuid,integer[]) to service_role;

-- Seed the three current Merkato periods only when an admin has not configured them yet.
insert into public.merkato_vip_pools(
  tier,name,contribution_amount,prize_amount,winner_count,draw_frequency,status,total_seats,seats_per_row
)
select v.tier,v.name,v.contribution_amount,v.prize_amount,1,v.draw_frequency,'active',v.total_seats,20
from (values
  ('daily','Daily Millionaire',500,1000000,'daily',2400),
  ('weekly','Weekly Mega Winner',2500,10000000,'weekly',4800),
  ('monthly','Monthly Legend',5000,40000000,'monthly',9600)
) as v(tier,name,contribution_amount,prize_amount,draw_frequency,total_seats)
where not exists (
  select 1 from public.merkato_vip_pools existing where existing.tier=v.tier
);

create or replace function public.reserve_merkato_vip_seats(
  p_pool_type text,
  p_user_id uuid,
  p_seat_numbers integer[]
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_pool public.merkato_vip_pools%rowtype;
  v_count integer;
  v_participant_id uuid;
  v_ticket_number text;
  v_pool_id text;
begin
  if p_pool_type is null or p_pool_type not in ('daily','weekly','monthly')
     or p_user_id is null or p_seat_numbers is null
     or cardinality(p_seat_numbers)<1 or cardinality(p_seat_numbers)>50 then
    raise exception 'Invalid Merkato VIP seat reservation';
  end if;
  if cardinality(p_seat_numbers)<>(select count(distinct seat) from unnest(p_seat_numbers) as u(seat))
     or exists(select 1 from unnest(p_seat_numbers) as u(seat) where seat is null or seat<1) then
    raise exception 'Seat numbers must be unique positive integers';
  end if;

  select * into v_pool from public.merkato_vip_pools
    where tier=p_pool_type and status='active' for update;
  if not found or v_pool.contribution_amount<=0 or v_pool.prize_amount<=0 then
    raise exception 'This Merkato VIP pool is not configured or active';
  end if;
  v_pool_id:='merkato_'||p_pool_type;

  perform 1 from public.merkato_vip_seats
    where pool_id=v_pool_id and seat_number=any(p_seat_numbers)
    order by seat_number for update;
  select count(*) into v_count from public.merkato_vip_seats
    where pool_id=v_pool_id and seat_number=any(p_seat_numbers)
      and (status='available' or (status='reserved' and reserved_until<=now()));
  if v_count<>cardinality(p_seat_numbers) then
    raise exception 'One or more selected Merkato VIP seats are no longer available';
  end if;

  v_ticket_number:='MK-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,12));
  insert into public.merkato_vip_participants(
    user_id,user_email,user_name,city,tier,pool_type,seat_numbers,
    contribution_amount,prize_amount,payment_status,ticket_number,status,created_at
  ) values(
    p_user_id,
    (select email from auth.users where id=p_user_id),
    coalesce((select raw_user_meta_data->>'full_name' from auth.users where id=p_user_id),'Participant'),
    'Merkato',p_pool_type,p_pool_type,p_seat_numbers,
    v_pool.contribution_amount*cardinality(p_seat_numbers),v_pool.prize_amount,
    'pending',v_ticket_number,'active',now()
  ) returning id into v_participant_id;

  update public.merkato_vip_seats set status='reserved',user_id=null,reserved_by=p_user_id,
    reserved_at=now(),reserved_until=now()+interval '15 minutes'
    where pool_id=v_pool_id and seat_number=any(p_seat_numbers);

  return jsonb_build_object(
    'success',true,'participant_id',v_participant_id,'ticket_number',v_ticket_number,
    'amount',v_pool.contribution_amount*cardinality(p_seat_numbers),
    'seat_numbers',p_seat_numbers,'pool_type',p_pool_type
  );
end;
$$;
revoke all on function public.reserve_merkato_vip_seats(text,uuid,integer[]) from public,anon,authenticated;
grant execute on function public.reserve_merkato_vip_seats(text,uuid,integer[]) to service_role;

-- City seat inventory is created lazily per active city and pool period to avoid
-- pre-generating millions of rows for every city before the feature is used.
alter table public.city_vip_config
  add column if not exists daily_total_seats integer not null default 2400,
  add column if not exists weekly_total_seats integer not null default 4800,
  add column if not exists monthly_total_seats integer not null default 9600;

create or replace function public.ensure_city_vip_seat_inventory(
  p_city_id text,
  p_pool_type text
) returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_config public.city_vip_config%rowtype;
  v_enabled boolean;
  v_total integer;
  v_pool_id text;
  v_inserted integer;
begin
  if p_city_id is null or p_pool_type is null or p_pool_type not in ('daily','weekly','monthly') then
    raise exception 'Invalid City VIP inventory request';
  end if;
  select * into v_config from public.city_vip_config
    where city_id=p_city_id and is_active=true;
  if not found then raise exception 'City VIP is not active for this city'; end if;

  if p_pool_type='daily' then
    v_enabled:=v_config.daily_pool_enabled; v_total:=v_config.daily_total_seats;
  elsif p_pool_type='weekly' then
    v_enabled:=v_config.weekly_pool_enabled; v_total:=v_config.weekly_total_seats;
  else
    v_enabled:=v_config.monthly_pool_enabled; v_total:=v_config.monthly_total_seats;
  end if;
  if not coalesce(v_enabled,false) or coalesce(v_total,0)<1 or v_total>50000 then
    raise exception 'This City VIP pool period is disabled or has invalid seat count';
  end if;

  v_pool_id:='city_'||p_city_id||'_'||p_pool_type;
  insert into public.city_vip_seats(pool_id,seat_number,status)
    select v_pool_id,seat_number,'available'
    from generate_series(1,v_total) as g(seat_number)
    on conflict (pool_id,seat_number) do nothing;
  get diagnostics v_inserted=row_count;
  return v_inserted;
end;
$$;
revoke all on function public.ensure_city_vip_seat_inventory(text,text) from public,anon,authenticated;
grant execute on function public.ensure_city_vip_seat_inventory(text,text) to service_role;

-- Read-only seat availability views expose seat state without user IDs or private participant data.
create or replace view public.pool_seat_availability as
  select pool_id,seat_number,status,reserved_until from public.pool_seats;
create or replace view public.city_vip_seat_availability as
  select pool_id,seat_number,status,reserved_until from public.city_vip_seats;
create or replace view public.merkato_vip_seat_availability as
  select pool_id,seat_number,status,reserved_until from public.merkato_vip_seats;
grant select on public.pool_seat_availability to anon,authenticated;
grant select on public.city_vip_seat_availability to anon,authenticated;
grant select on public.merkato_vip_seat_availability to anon,authenticated;

-- Lazily initialize Regular pool seat inventory from the pool's configured total_seats.
create or replace function public.ensure_regular_pool_seat_inventory(
  p_pool_id uuid
) returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_pool public.pools%rowtype;
  v_inserted integer;
begin
  if p_pool_id is null then raise exception 'Pool ID is required'; end if;
  select * into v_pool from public.pools where id=p_pool_id;
  if not found or v_pool.status<>'active' then raise exception 'Pool is not active'; end if;
  if coalesce(v_pool.total_seats,0)<1 or v_pool.total_seats>50000 then
    raise exception 'Pool has an invalid seat count';
  end if;
  insert into public.pool_seats(pool_id,seat_number,status)
    select p_pool_id,seat_number,'available'
    from generate_series(1,v_pool.total_seats) as g(seat_number)
    on conflict (pool_id,seat_number) do nothing;
  get diagnostics v_inserted=row_count;
  return v_inserted;
end;
$$;
revoke all on function public.ensure_regular_pool_seat_inventory(uuid) from public,anon,authenticated;
grant execute on function public.ensure_regular_pool_seat_inventory(uuid) to service_role;

create or replace function public.ensure_merkato_vip_seat_inventory(
  p_pool_type text
) returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_pool public.merkato_vip_pools%rowtype;
  v_pool_id text;
  v_inserted integer;
begin
  if p_pool_type is null or p_pool_type not in ('daily','weekly','monthly') then
    raise exception 'Invalid Merkato VIP inventory request';
  end if;
  select * into v_pool from public.merkato_vip_pools
    where tier=p_pool_type and status='active';
  if not found or coalesce(v_pool.total_seats,0)<1 or v_pool.total_seats>50000 then
    raise exception 'Merkato VIP pool is not configured or has invalid seat count';
  end if;
  v_pool_id:='merkato_'||p_pool_type;
  insert into public.merkato_vip_seats(pool_id,seat_number,status)
    select v_pool_id,seat_number,'available'
    from generate_series(1,v_pool.total_seats) as g(seat_number)
    on conflict (pool_id,seat_number) do nothing;
  get diagnostics v_inserted=row_count;
  return v_inserted;
end;
$$;
revoke all on function public.ensure_merkato_vip_seat_inventory(text) from public,anon,authenticated;
grant execute on function public.ensure_merkato_vip_seat_inventory(text) to service_role;
