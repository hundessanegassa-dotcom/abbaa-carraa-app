-- Remove legacy public newsletter access and overlapping admin policies.
begin;
drop policy if exists newsletter_subscribers_admin_manage on public.newsletter_subscribers;
drop policy if exists newsletter_subscribers_admin_all on public.newsletter_subscribers;
drop policy if exists newsletter_subscribers_public_insert on public.newsletter_subscribers;
drop policy if exists newsletter_subscribers_super_admin_all on public.newsletter_subscribers;
create policy newsletter_subscribers_super_admin_all on public.newsletter_subscribers
  for all to authenticated
  using (public.is_super_admin(auth.uid()))
  with check (public.is_super_admin(auth.uid()));
revoke all on table public.newsletter_subscribers from anon;
revoke all on table public.newsletter_subscribers from authenticated;
grant select, insert, update, delete on table public.newsletter_subscribers to authenticated;

revoke all on table public.admins from anon, authenticated;
grant select on table public.admins to authenticated;
revoke all on table public.admin_logs from anon, authenticated;
grant select, insert on table public.admin_logs to authenticated;
revoke all on table public.admin_notifications from anon, authenticated;
grant select, insert, update, delete on table public.admin_notifications to authenticated;
commit;