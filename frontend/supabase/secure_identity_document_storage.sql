-- Run this script in the Supabase SQL Editor after deploying the matching application code.
-- It makes identity/application document buckets private while preserving owner uploads,
-- owner reads, and active-admin reads through the authenticated storage API.
begin;

do $$
declare
  bucket_name text;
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
    if not exists (select 1 from storage.buckets where id = bucket_name) then
      raise exception 'Expected private document bucket % does not exist', bucket_name;
    end if;
  end loop;
end $$;

-- Public object URLs must stop working for identity and application files.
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

-- Replace earlier bucket-specific policies with one narrow, owner-based policy set.
drop policy if exists agent_docs_insert_owner on storage.objects;
drop policy if exists agent_docs_select_admin on storage.objects;
drop policy if exists agent_docs_select_owner on storage.objects;

drop policy if exists private_identity_docs_select_owner_admin on storage.objects;
drop policy if exists private_identity_docs_insert_owner on storage.objects;
drop policy if exists private_identity_docs_update_owner on storage.objects;
drop policy if exists private_identity_docs_delete_owner on storage.objects;

create policy private_identity_docs_select_owner_admin
on storage.objects
for select
to authenticated
using (
  bucket_id in (
    'agent-documents',
    'digital-ids',
    'applications',
    'registration-docs',
    'vendor-documents',
    'vendor-ids',
    'vendor-licenses',
    'verification-docs'
  )
  and (
    owner = (select auth.uid())::text
    or exists (
      select 1
      from public.admins a
      where a.user_id = (select auth.uid())
        and a.is_active = true
    )
  )
);

create policy private_identity_docs_insert_owner
on storage.objects
for insert
to authenticated
with check (
  bucket_id in (
    'agent-documents',
    'digital-ids',
    'applications',
    'registration-docs',
    'vendor-documents',
    'vendor-ids',
    'vendor-licenses',
    'verification-docs'
  )
  and owner = (select auth.uid())::text
);

create policy private_identity_docs_update_owner
on storage.objects
for update
to authenticated
using (
  bucket_id in (
    'agent-documents',
    'digital-ids',
    'applications',
    'registration-docs',
    'vendor-documents',
    'vendor-ids',
    'vendor-licenses',
    'verification-docs'
  )
  and owner = (select auth.uid())::text
)
with check (
  bucket_id in (
    'agent-documents',
    'digital-ids',
    'applications',
    'registration-docs',
    'vendor-documents',
    'vendor-ids',
    'vendor-licenses',
    'verification-docs'
  )
  and owner = (select auth.uid())::text
);

create policy private_identity_docs_delete_owner
on storage.objects
for delete
to authenticated
using (
  bucket_id in (
    'agent-documents',
    'digital-ids',
    'applications',
    'registration-docs',
    'vendor-documents',
    'vendor-ids',
    'vendor-licenses',
    'verification-docs'
  )
  and owner = (select auth.uid())::text
);

commit;
