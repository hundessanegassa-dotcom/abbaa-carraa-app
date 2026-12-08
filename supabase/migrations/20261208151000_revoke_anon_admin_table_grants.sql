-- Keep admin tables unavailable to anonymous users and grant only the operations required by authenticated admin UI.
begin;
revoke all on table public.admins from anon, authenticated;
grant select on table public.admins to authenticated;

revoke all on table public.admin_logs from anon, authenticated;
grant select, insert on table public.admin_logs to authenticated;

revoke all on table public.admin_notifications from anon, authenticated;
grant select, insert, update, delete on table public.admin_notifications to authenticated;
commit;
