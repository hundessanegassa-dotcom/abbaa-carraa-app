-- Abbaa Carraa: align partner application forms, approvals, workspace, and Telegram profile preferences.
-- Additive only: no existing records are deleted or made public.

alter table public.profiles
  add column if not exists status text default 'active',
  add column if not exists language text not null default 'en';

alter table public.agents
  add column if not exists business_address text,
  add column if not exists tin_number text,
  add column if not exists digital_id_url text,
  add column if not exists business_license_url text,
  add column if not exists reviewed_by uuid references auth.users(id),
  add column if not exists reviewed_at timestamptz,
  add column if not exists rejection_reason text;

alter table public.vendors
  add column if not exists reviewed_by uuid references auth.users(id),
  add column if not exists reviewed_at timestamptz,
  add column if not exists rejection_reason text;

alter table public.organizations
  add column if not exists tin text,
  add column if not exists address text,
  add column if not exists description text,
  add column if not exists website text,
  add column if not exists reviewed_by uuid references auth.users(id),
  add column if not exists reviewed_at timestamptz,
  add column if not exists rejection_reason text;

create or replace function public.review_partner_application(
  p_role text,
  p_user_id uuid,
  p_status text,
  p_rejection_reason text default null
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_updated integer := 0;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if not exists (
    select 1 from public.admins
    where user_id = auth.uid() and is_active = true
  ) and not exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  ) then
    raise exception 'Admin access required';
  end if;

  if p_role not in ('agent', 'vendor', 'organization') then
    raise exception 'Unsupported application role';
  end if;
  if p_user_id is null or p_status not in ('approved', 'rejected') then
    raise exception 'Invalid application review request';
  end if;

  if p_role = 'agent' then
    update public.agents
      set status = p_status,
          is_approved = (p_status = 'approved'),
          verified = (p_status = 'approved'),
          reviewed_by = auth.uid(),
          reviewed_at = now(),
          rejection_reason = case when p_status = 'rejected' then coalesce(nullif(trim(p_rejection_reason), ''), 'Application rejected') else null end
      where user_id = p_user_id;
    get diagnostics v_updated = row_count;
  elsif p_role = 'vendor' then
    update public.vendors
      set status = p_status,
          is_approved = (p_status = 'approved'),
          verified = (p_status = 'approved'),
          reviewed_by = auth.uid(),
          reviewed_at = now(),
          rejection_reason = case when p_status = 'rejected' then coalesce(nullif(trim(p_rejection_reason), ''), 'Application rejected') else null end
      where user_id = p_user_id;
    get diagnostics v_updated = row_count;
  else
    update public.organizations
      set status = p_status,
          is_approved = (p_status = 'approved'),
          verified = (p_status = 'approved'),
          reviewed_by = auth.uid(),
          reviewed_at = now(),
          rejection_reason = case when p_status = 'rejected' then coalesce(nullif(trim(p_rejection_reason), ''), 'Application rejected') else null end
      where user_id = p_user_id;
    get diagnostics v_updated = row_count;
  end if;

  if v_updated = 0 then
    raise exception 'Application record not found';
  end if;

  if p_status = 'approved' then
    update public.profiles
      set role = p_role,
          user_type = p_role,
          status = 'active',
          updated_at = now()
      where id = p_user_id;
    if not found then
      raise exception 'Applicant profile not found';
    end if;
  end if;

  return jsonb_build_object(
    'success', true,
    'role', p_role,
    'status', p_status,
    'user_id', p_user_id
  );
end;
$$;

revoke all on function public.review_partner_application(text, uuid, text, text) from public, anon;
grant execute on function public.review_partner_application(text, uuid, text, text) to authenticated;
