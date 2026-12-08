-- Restrict admin-only tables to authenticated sessions; RLS remains the row-level authorization boundary.
begin;
revoke all on table public.admins from anon;
revoke all on table public.admin_logs from anon;
revoke all on table public.admin_notifications from anon;
commit;
