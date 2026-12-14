-- A City VIP seat-pool reference is a text key; chat_messages.pool_id is UUID.
-- Keep a stable UUID mapping for each city / tier / period.
create table if not exists public.city_vip_chat_rooms (
  chat_pool_id uuid primary key default gen_random_uuid(),
  city_id text not null,
  pool_type text not null check (pool_type in ('daily','weekly','monthly')),
  period_start date not null,
  created_at timestamptz not null default now(),
  unique (city_id, pool_type, period_start)
);
alter table public.city_vip_chat_rooms enable row level security;
revoke all on public.city_vip_chat_rooms from anon, authenticated;
grant all on public.city_vip_chat_rooms to service_role;

-- Ensure every live pool/shop has a chat room, and authorize only verified active participants.
-- Admin access remains governed by the existing chat_messages_admin_all policy.

create or replace function public.sync_pool_chat_room()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_active boolean;
begin
  if tg_table_name = 'pools' then
    v_active := coalesce(new.status, 'active') = 'active'
      and coalesce(new.lifecycle_status, 'active') = 'active'
      and not coalesce(new.offers_paused, false)
      and not coalesce(new.non_fee_hold, false)
      and not coalesce(new.partner_fee_pause_active, false);
  elsif tg_table_name = 'shops' then
    v_active := coalesce(new.status, '') = 'active'
      and not coalesce(new.offers_paused, false);
  elsif tg_table_name = 'merkato_vip_pools' then
    v_active := coalesce(new.status, '') = 'active';
  else
    raise exception 'Unsupported chat room source table: %', tg_table_name;
  end if;

  insert into public.chat_rooms (pool_id, is_active)
  values (new.id, v_active)
  on conflict (pool_id)
  do update set is_active = excluded.is_active;

  return new;
end;
$$;

revoke all on function public.sync_pool_chat_room() from public, anon, authenticated;

drop trigger if exists pools_sync_chat_room on public.pools;
create trigger pools_sync_chat_room
after insert or update of status, lifecycle_status, offers_paused, non_fee_hold, partner_fee_pause_active
on public.pools
for each row execute function public.sync_pool_chat_room();

drop trigger if exists merkato_vip_pools_sync_chat_room on public.merkato_vip_pools;
create trigger merkato_vip_pools_sync_chat_room
after insert or update of status on public.merkato_vip_pools
for each row execute function public.sync_pool_chat_room();

insert into public.chat_rooms (pool_id, is_active)
select m.id, coalesce(m.status, '') = 'active'
from public.merkato_vip_pools m
on conflict (pool_id) do update set is_active = excluded.is_active;

drop trigger if exists shops_sync_chat_room on public.shops;
create trigger shops_sync_chat_room
after insert or update of status, offers_paused
on public.shops
for each row execute function public.sync_pool_chat_room();

-- Backfill rooms for existing pools and approved shops.
insert into public.chat_rooms (pool_id, is_active)
select p.id,
       coalesce(p.status, 'active') = 'active'
       and coalesce(p.lifecycle_status, 'active') = 'active'
       and not coalesce(p.offers_paused, false)
       and not coalesce(p.non_fee_hold, false)
       and not coalesce(p.partner_fee_pause_active, false)
from public.pools p
on conflict (pool_id) do update set is_active = excluded.is_active;

insert into public.chat_rooms (pool_id, is_active)
select s.id,
       coalesce(s.status, '') = 'active'
       and not coalesce(s.offers_paused, false)
from public.shops s
on conflict (pool_id) do update set is_active = excluded.is_active;

drop policy if exists chat_messages_pool_participant_select on public.chat_messages;
create policy chat_messages_pool_participant_select
on public.chat_messages
for select to authenticated
using (
  exists (
    select 1 from public.chat_rooms cr
    where cr.pool_id = chat_messages.pool_id and cr.is_active is true
  )
  and (
    exists (
      select 1 from public.regular_pool_participants r
      where r.pool_id = chat_messages.pool_id and r.user_id = auth.uid()
        and r.payment_status = 'verified' and coalesce(r.status, 'active') = 'active'
    )
    or exists (
      select 1 from public.merkato_vip_participants m
      where m.pool_id = chat_messages.pool_id and m.user_id = auth.uid()
        and m.payment_status = 'verified' and coalesce(m.status, 'active') = 'active'
    )
    or exists (
      select 1 from public.city_vip_chat_rooms room
      join public.city_vip_participants c
        on c.city_id = room.city_id
       and c.pool_type = room.pool_type
       and c.period_start = room.period_start
      where room.chat_pool_id = chat_messages.pool_id
        and c.user_id = auth.uid()
        and c.payment_status = 'verified'
        and coalesce(c.status, 'active') = 'active'
    )
    or exists (
      select 1 from public.contributions c
      where c.pool_id = chat_messages.pool_id and c.user_id = auth.uid()
        and c.status = 'completed'
    )
    or exists (
      select 1 from public.shop_participants sp
      where sp.shop_id = chat_messages.pool_id and sp.user_id = auth.uid()
        and sp.status = 'active'
    )
  )
);

drop policy if exists chat_messages_pool_participant_insert on public.chat_messages;
create policy chat_messages_pool_participant_insert
on public.chat_messages
for insert to authenticated
with check (
  exists (
    select 1 from public.chat_rooms cr
    where cr.pool_id = chat_messages.pool_id and cr.is_active is true
  )
  and user_id = auth.uid()
  and length(trim(message)) between 1 and 2000
  and (
    exists (
      select 1 from public.regular_pool_participants r
      where r.pool_id = chat_messages.pool_id and r.user_id = auth.uid()
        and r.payment_status = 'verified' and coalesce(r.status, 'active') = 'active'
    )
    or exists (
      select 1 from public.merkato_vip_participants m
      where m.pool_id = chat_messages.pool_id and m.user_id = auth.uid()
        and m.payment_status = 'verified' and coalesce(m.status, 'active') = 'active'
    )
    or exists (
      select 1 from public.city_vip_chat_rooms room
      join public.city_vip_participants c
        on c.city_id = room.city_id
       and c.pool_type = room.pool_type
       and c.period_start = room.period_start
      where room.chat_pool_id = chat_messages.pool_id
        and c.user_id = auth.uid()
        and c.payment_status = 'verified'
        and coalesce(c.status, 'active') = 'active'
    )
    or exists (
      select 1 from public.contributions c
      where c.pool_id = chat_messages.pool_id and c.user_id = auth.uid()
        and c.status = 'completed'
    )
    or exists (
      select 1 from public.shop_participants sp
      where sp.shop_id = chat_messages.pool_id and sp.user_id = auth.uid()
        and sp.status = 'active'
    )
  )
);
