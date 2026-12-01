-- Abbaa Carraa: application-document privacy and approval-field hardening
-- Review this script, then run it in the Supabase SQL Editor.
-- Public marketing images (pool-images, city-images, profile-images, etc.) are intentionally unchanged.

begin;

-- New profiles created directly by a signed-in user must start as ordinary participants.
-- The database defaults are role='individual' and user_type='individual'.
create or replace function public.prevent_profile_privilege_assignment()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, public, auth
as $function$
begin
  if auth.uid() is not null
     and new.id = auth.uid()
     and not public.is_admin(auth.uid()) then
    new.role := 'individual';
    new.user_type := 'individual';
  end if;
  return new;
end;
$function$;

drop trigger if exists prevent_profile_privilege_assignment on public.profiles;
create trigger prevent_profile_privilege_assignment
before insert on public.profiles
for each row execute function public.prevent_profile_privilege_assignment();

-- 1) Applicants may edit their own application details, but cannot approve/verify themselves
-- or change workflow status. Admins retain normal approval controls.
create or replace function public.prevent_self_approval_changes()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, public, auth
as $$
declare
  protected_columns text[] := tg_argv;
  column_name text;
begin
  -- Service-role/server-side operations without an end-user JWT remain supported.
  if auth.uid() is null then
    return new;
  end if;

  if public.is_admin(auth.uid()) then
    return new;
  end if;

  foreach column_name in array protected_columns loop
    if (to_jsonb(old) -> column_name) is distinct from (to_jsonb(new) -> column_name) then
      raise exception 'Only an administrator can change % on %', column_name, tg_table_name
        using errcode = '42501';
    end if;
  end loop;

  return new;
end;
$$;

drop trigger if exists protect_profiles_privileged_fields on public.profiles;
create trigger protect_profiles_privileged_fields
before update on public.profiles
for each row execute function public.prevent_self_approval_changes('role', 'user_type');

drop trigger if exists protect_agents_approval_fields on public.agents;
create trigger protect_agents_approval_fields
before update on public.agents
for each row execute function public.prevent_self_approval_changes('is_approved', 'verified', 'status');

drop trigger if exists protect_vendors_approval_fields on public.vendors;
create trigger protect_vendors_approval_fields
before update on public.vendors
for each row execute function public.prevent_self_approval_changes('is_approved', 'verified', 'status');

drop trigger if exists protect_organizations_approval_fields on public.organizations;
create trigger protect_organizations_approval_fields
before update on public.organizations
for each row execute function public.prevent_self_approval_changes('is_approved', 'verified', 'status');

-- 2) Identity, registration, and application documents must not be public.
update storage.buckets
set public = false
where id in (
  'agent-documents',
  'digital-ids',
  'applications',
  'registration-docs',
  'vendor-documents',
  'vendor-ids',
  'vendor-licenses',
  'verification-docs'
);

-- 3) Private object access: authenticated owners may upload/read their own files;
-- active admins may read files for application review. No public object reads.
do $$
declare
  bucket_name text;
  policy_suffix text;
begin
  foreach bucket_name in array array[
    'agent-documents',
    'digital-ids',
    'applications',
    'registration-docs',
    'vendor-documents',
    'vendor-ids',
    'vendor-licenses',
    'verification-docs'
  ] loop
    policy_suffix := replace(bucket_name, '-', '_');

    execute format('drop policy if exists %I on storage.objects', policy_suffix || '_owner_insert');
    execute format('drop policy if exists %I on storage.objects', policy_suffix || '_owner_select_admin');
    execute format('drop policy if exists %I on storage.objects', policy_suffix || '_owner_update');
    execute format('drop policy if exists %I on storage.objects', policy_suffix || '_owner_delete');

    execute format(
      'create policy %I on storage.objects for insert to authenticated with check (bucket_id = %L and (owner = (select auth.uid()) or owner_id = (select auth.uid())::text))',
      policy_suffix || '_owner_insert', bucket_name
    );
    execute format(
      'create policy %I on storage.objects for select to authenticated using (bucket_id = %L and ((owner = (select auth.uid()) or owner_id = (select auth.uid())::text) or public.is_admin((select auth.uid()))))',
      policy_suffix || '_owner_select_admin', bucket_name
    );
    execute format(
      'create policy %I on storage.objects for update to authenticated using (bucket_id = %L and (owner = (select auth.uid()) or owner_id = (select auth.uid())::text)) with check (bucket_id = %L and (owner = (select auth.uid()) or owner_id = (select auth.uid())::text))',
      policy_suffix || '_owner_update', bucket_name, bucket_name
    );
    execute format(
      'create policy %I on storage.objects for delete to authenticated using (bucket_id = %L and ((owner = (select auth.uid()) or owner_id = (select auth.uid())::text) or public.is_admin((select auth.uid()))))',
      policy_suffix || '_owner_delete', bucket_name
    );
  end loop;
end;
$$;

-- 4) Seat maps expose availability only, never another participant's user ID.
-- These views intentionally run with their owner privileges and return only safe fields.
create or replace view public.pool_seat_inventory
with (security_barrier = true) as
select
  id, pool_id, seat_number, status, reserved_until, reserved_at,
  (reserved_by = auth.uid()) as is_reserved_by_current_user,
  (user_id = auth.uid()) as is_owned_by_current_user
from public.pool_seats;

create or replace view public.city_vip_seat_inventory
with (security_barrier = true) as
select
  id, pool_id, seat_number, status, reserved_until, reserved_at,
  (reserved_by = auth.uid()) as is_reserved_by_current_user,
  (user_id = auth.uid()) as is_owned_by_current_user
from public.city_vip_seats;

create or replace view public.merkato_vip_seat_inventory
with (security_barrier = true) as
select
  id, pool_id, seat_number, status, reserved_until, reserved_at,
  (reserved_by = auth.uid()) as is_reserved_by_current_user,
  (user_id = auth.uid()) as is_owned_by_current_user
from public.merkato_vip_seats;

-- Base seat tables are never directly readable by anonymous users.
-- RLS still limits authenticated reads to the user's own seats or active admins.
revoke all on public.pool_seats, public.city_vip_seats, public.merkato_vip_seats from public, anon;
-- TRUNCATE bypasses RLS; DELETE/REFERENCES/TRIGGER are not required by the app.
revoke delete, truncate, references, trigger on public.pool_seats, public.city_vip_seats, public.merkato_vip_seats from authenticated;

revoke all on public.pool_seat_inventory from public, anon, authenticated;
revoke all on public.city_vip_seat_inventory from public, anon, authenticated;
revoke all on public.merkato_vip_seat_inventory from public, anon, authenticated;
grant select on public.pool_seat_inventory to anon, authenticated;
grant select on public.city_vip_seat_inventory to anon, authenticated;
grant select on public.merkato_vip_seat_inventory to anon, authenticated;

drop policy if exists pool_seats_public_inventory on public.pool_seats;
drop policy if exists pool_seats_select_owner_admin on public.pool_seats;
create policy pool_seats_select_owner_admin on public.pool_seats
for select to authenticated
using (
  user_id = (select auth.uid())
  or reserved_by = (select auth.uid())
  or public.is_admin((select auth.uid()))
);

drop policy if exists city_vip_seats_public_inventory on public.city_vip_seats;
drop policy if exists city_vip_seats_select_owner_admin on public.city_vip_seats;
create policy city_vip_seats_select_owner_admin on public.city_vip_seats
for select to authenticated
using (
  user_id = (select auth.uid())
  or reserved_by = (select auth.uid())
  or public.is_admin((select auth.uid()))
);

drop policy if exists merkato_vip_seats_public_inventory on public.merkato_vip_seats;
drop policy if exists merkato_vip_seats_select_owner_admin on public.merkato_vip_seats;
create policy merkato_vip_seats_select_owner_admin on public.merkato_vip_seats
for select to authenticated
using (
  user_id = (select auth.uid())
  or reserved_by = (select auth.uid())
  or public.is_admin((select auth.uid()))
);

commit;

-- 5) Verify after execution:
-- select id, public from storage.buckets
-- where id in ('agent-documents','digital-ids','applications','registration-docs',
--              'vendor-documents','vendor-ids','vendor-licenses','verification-docs')
-- order by id;
-- select tgname, tgrelid::regclass
-- from pg_trigger
-- where not tgisinternal and tgname like 'protect_%'
-- order by tgrelid::regclass::text;
