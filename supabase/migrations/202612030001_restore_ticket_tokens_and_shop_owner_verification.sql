-- Restore secure official ticket issuance and shop-owner payment review.
-- This migration is intentionally limited to the active manual-payment programs.
-- It does not install or enable Chapa checkout.

alter table public.contributions
  add column if not exists ticket_number text,
  add column if not exists ticket_token uuid,
  add column if not exists verified_at timestamptz,
  add column if not exists seat_numbers integer[];

alter table public.regular_pool_participants
  add column if not exists ticket_token uuid;

alter table public.city_vip_participants
  add column if not exists ticket_token uuid;

alter table public.merkato_vip_participants
  add column if not exists ticket_token uuid;

alter table public.shop_tickets
  add column if not exists ticket_token uuid;

create unique index if not exists contributions_ticket_number_uidx
  on public.contributions(ticket_number) where ticket_number is not null;
create unique index if not exists contributions_ticket_token_uidx
  on public.contributions(ticket_token) where ticket_token is not null;
create unique index if not exists regular_pool_participants_ticket_token_uidx
  on public.regular_pool_participants(ticket_token) where ticket_token is not null;
create unique index if not exists city_vip_participants_ticket_token_uidx
  on public.city_vip_participants(ticket_token) where ticket_token is not null;
create unique index if not exists merkato_vip_participants_ticket_token_uidx
  on public.merkato_vip_participants(ticket_token) where ticket_token is not null;
create unique index if not exists shop_tickets_ticket_token_uidx
  on public.shop_tickets(ticket_token) where ticket_token is not null;

create or replace function public.get_ticket_verification(p_ticket_token uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_result jsonb;
begin
  if p_ticket_token is null then
    return jsonb_build_object('valid', false);
  end if;

  select jsonb_build_object(
    'valid', true, 'program_type', 'regular',
    'ticket_number', c.ticket_number,
    'pool_name', coalesce(p.prize_name, p.name, 'Regular Pool'),
    'amount', c.amount, 'seat_numbers', c.seat_numbers,
    'verified_at', c.verified_at
  ) into v_result
  from public.contributions c
  join public.pools p on p.id = c.pool_id
  where c.ticket_token = p_ticket_token and c.status = 'completed'
  limit 1;
  if v_result is not null then return v_result; end if;

  select jsonb_build_object(
    'valid', true, 'program_type', 'regular',
    'ticket_number', r.ticket_number,
    'pool_name', coalesce(r.pool_name, p.prize_name, p.name, 'Regular Pool'),
    'amount', r.contribution_amount, 'seat_numbers', r.seat_numbers,
    'verified_at', r.verified_at
  ) into v_result
  from public.regular_pool_participants r
  left join public.pools p on p.id = r.pool_id
  where r.ticket_token = p_ticket_token and r.payment_status = 'verified'
  limit 1;
  if v_result is not null then return v_result; end if;

  select jsonb_build_object(
    'valid', true, 'program_type', 'city',
    'ticket_number', c.ticket_number,
    'pool_name', coalesce(c.city, 'City') || ' City VIP ' || coalesce(c.pool_type, c.tier, ''),
    'amount', c.contribution_amount, 'seat_numbers', c.seat_numbers,
    'verified_at', c.verified_at
  ) into v_result
  from public.city_vip_participants c
  where c.ticket_token = p_ticket_token and c.payment_status = 'verified'
  limit 1;
  if v_result is not null then return v_result; end if;

  select jsonb_build_object(
    'valid', true, 'program_type', 'merkato',
    'ticket_number', m.ticket_number,
    'pool_name', 'Merkato VIP ' || coalesce(m.tier, ''),
    'amount', m.contribution_amount, 'seat_numbers', m.seat_numbers,
    'verified_at', m.verified_at
  ) into v_result
  from public.merkato_vip_participants m
  where m.ticket_token = p_ticket_token and m.payment_status = 'verified'
  limit 1;
  if v_result is not null then return v_result; end if;

  select jsonb_build_object(
    'valid', true, 'program_type', 'shop',
    'ticket_number', t.ticket_number,
    'pool_name', coalesce(s.shop_name, 'Independent Shop'),
    'amount', t.contribution_amount, 'seat_numbers', jsonb_build_array(t.seat_number),
    'verified_at', t.verified_at
  ) into v_result
  from public.shop_tickets t
  join public.shops s on s.id = t.shop_id
  where t.ticket_token = p_ticket_token and t.payment_status = 'verified'
  limit 1;

  return coalesce(v_result, jsonb_build_object('valid', false));
end;
$$;

revoke all on function public.get_ticket_verification(uuid) from public, anon, authenticated;
grant execute on function public.get_ticket_verification(uuid) to service_role;

-- A shop owner can approve only tickets belonging to their own shop.
-- Active platform admins retain a controlled support override.
create or replace function public.verify_shop_payment(
  p_shop_id uuid,
  p_ticket_ids uuid[],
  p_admin_id uuid,
  p_approved boolean
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_owner_id uuid;
  v_count integer;
begin
  if p_shop_id is null or p_ticket_ids is null or cardinality(p_ticket_ids) < 1
     or cardinality(p_ticket_ids) > 50 or p_admin_id is null or p_approved is null then
    raise exception 'Invalid shop payment verification request';
  end if;

  if cardinality(p_ticket_ids) <> (
    select count(distinct x) from unnest(p_ticket_ids) as ids(x)
  ) then
    raise exception 'Duplicate shop ticket IDs are not allowed';
  end if;

  select owner_id into v_owner_id
  from public.shops
  where id = p_shop_id
  for update;

  if not found then
    raise exception 'Shop not found';
  end if;

  if v_owner_id <> p_admin_id and not exists (
    select 1 from public.admins
    where user_id = p_admin_id and is_active is true
  ) then
    raise exception 'Only this shop owner or an active platform administrator can verify its payments';
  end if;

  perform id
  from public.shop_tickets
  where id = any(p_ticket_ids)
    and shop_id = p_shop_id
    and payment_status = 'pending'
    and status = 'pending_payment'
  for update;
  get diagnostics v_count = row_count;

  if v_count <> cardinality(p_ticket_ids) then
    raise exception 'One or more shop tickets are not pending verification for this shop';
  end if;

  update public.shop_tickets
  set payment_status = case when p_approved then 'verified' else 'rejected' end,
      status = case when p_approved then 'active' else 'rejected' end,
      verified_at = now(),
      verified_by = p_admin_id,
      ticket_token = case when p_approved then coalesce(ticket_token, gen_random_uuid()) else ticket_token end
  where id = any(p_ticket_ids) and shop_id = p_shop_id;

  update public.shop_seats s
  set status = case when p_approved then 'taken' else 'available' end,
      user_id = case when p_approved then t.user_id else null end,
      reserved_by = null,
      reserved_at = case when p_approved then s.reserved_at else null end,
      reserved_until = null,
      updated_at = now()
  from public.shop_tickets t
  where t.id = any(p_ticket_ids)
    and t.shop_id = p_shop_id
    and s.shop_id = p_shop_id
    and s.seat_number = t.seat_number;

  update public.shop_participants sp
  set status = case when exists (
    select 1 from public.shop_tickets t
    where t.shop_id = p_shop_id
      and t.user_id = sp.user_id
      and t.payment_status = 'verified'
  ) then 'active' else 'inactive' end
  where sp.shop_id = p_shop_id
    and sp.user_id in (
      select distinct user_id from public.shop_tickets where id = any(p_ticket_ids)
    );

  update public.shops
  set total_participants = (
    select count(distinct user_id)
    from public.shop_tickets
    where shop_id = p_shop_id and payment_status = 'verified'
  )
  where id = p_shop_id;

  return jsonb_build_object(
    'success', true,
    'status', case when p_approved then 'verified' else 'rejected' end,
    'ticket_count', v_count,
    'shop_id', p_shop_id
  );
end;
$$;

revoke all on function public.verify_shop_payment(uuid, uuid[], uuid, boolean) from public, anon, authenticated;
grant execute on function public.verify_shop_payment(uuid, uuid[], uuid, boolean) to service_role;
