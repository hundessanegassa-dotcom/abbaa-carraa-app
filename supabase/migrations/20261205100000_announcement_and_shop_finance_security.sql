-- Keep the homepage announcement banner readable by visitors while
-- restricting announcement management to authenticated active administrators.
alter table public.announcements enable row level security;

grant select on public.announcements to anon, authenticated;
grant insert, update, delete on public.announcements to authenticated;

drop policy if exists "Anyone can view announcements" on public.announcements;
drop policy if exists "Active admins can create announcements" on public.announcements;
drop policy if exists "Active admins can update announcements" on public.announcements;
drop policy if exists "Active admins can delete announcements" on public.announcements;
drop policy if exists announcements_public_active_read on public.announcements;
drop policy if exists announcements_admin_read on public.announcements;
drop policy if exists announcements_admin_insert on public.announcements;
drop policy if exists announcements_admin_update on public.announcements;
drop policy if exists announcements_admin_delete on public.announcements;

create policy announcements_public_active_read
on public.announcements
for select
to anon, authenticated
using (is_active is true and (expires_at is null or expires_at > now()));

create policy announcements_admin_read
on public.announcements
for select
to authenticated
using ((select public.is_admin(auth.uid())));

create policy announcements_admin_insert
on public.announcements
for insert
to authenticated
with check ((select public.is_admin(auth.uid())));

create policy announcements_admin_update
on public.announcements
for update
to authenticated
using ((select public.is_admin(auth.uid())))
with check ((select public.is_admin(auth.uid())));

create policy announcements_admin_delete
on public.announcements
for delete
to authenticated
using ((select public.is_admin(auth.uid())));

create index if not exists announcements_active_expiry_created_idx
on public.announcements (is_active, expires_at, created_at desc);

-- Only a Super Admin may approve a shop platform-fee payment. Do not
-- unpause a shop that was separately paused for a non-fee reason.
create or replace function public.verify_shop_fee_payment(
  p_fee_id uuid,
  p_admin_id uuid,
  p_approved boolean
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_fee public.shop_fee_ledger%rowtype;
  v_shop public.shops%rowtype;
  v_locked_fee numeric(14,2);
begin
  if p_admin_id is null or p_approved is null
     or not exists (
       select 1 from public.admins
       where user_id = p_admin_id
         and is_active is true
         and role = 'super_admin'
     ) then
    raise exception 'Super Admin authorization required';
  end if;

  select * into v_fee
  from public.shop_fee_ledger
  where id = p_fee_id
  for update;

  if not found or v_fee.status <> 'pending' then
    raise exception 'Shop fee payment is no longer pending';
  end if;

  select * into v_shop
  from public.shops
  where id = v_fee.shop_id
  for update;

  if not found then raise exception 'Shop was not found'; end if;

  v_locked_fee := coalesce(v_shop.platform_fee_amount, v_shop.platform_fee_due, v_fee.fee_amount);

  if p_approved then
    update public.shop_fee_ledger
    set status = 'paid', verified_by = p_admin_id,
        verified_at = now(), updated_at = now()
    where id = p_fee_id;

    update public.shops
    set platform_fee_paid = v_locked_fee,
        platform_fee_due = 0,
        platform_fee_status = 'paid',
        updated_at = now()
    where id = v_fee.shop_id;
  else
    update public.shop_fee_ledger
    set status = 'rejected', verified_by = p_admin_id,
        verified_at = now(), updated_at = now()
    where id = p_fee_id;

    update public.shops
    set platform_fee_due = v_locked_fee,
        platform_fee_status = 'due',
        offers_paused = true,
        updated_at = now()
    where id = v_fee.shop_id;
  end if;

  return jsonb_build_object(
    'success', true,
    'status', case when p_approved then 'paid' else 'rejected' end,
    'remaining_fee_due', case when p_approved then 0 else v_locked_fee end,
    'offers_paused', (select offers_paused from public.shops where id = v_fee.shop_id)
  );
end;
$function$;

revoke all on function public.verify_shop_fee_payment(uuid,uuid,boolean)
from public, anon, authenticated;
grant execute on function public.verify_shop_fee_payment(uuid,uuid,boolean)
to service_role;
