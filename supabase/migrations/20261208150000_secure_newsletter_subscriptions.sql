-- Newsletter subscriptions are written only through the server-side service-role API.
-- The subscriber list is private and visible only to Super Admins.

begin;
alter table public.newsletter_subscribers enable row level security;

drop policy if exists newsletter_subscribers_admin_manage on public.newsletter_subscribers;
drop policy if exists newsletter_subscribers_admin_all on public.newsletter_subscribers;
drop policy if exists newsletter_subscribers_public_insert on public.newsletter_subscribers;

create policy newsletter_subscribers_super_admin_all
  on public.newsletter_subscribers
  for all
  to authenticated
  using (public.is_super_admin(auth.uid()))
  with check (public.is_super_admin(auth.uid()));

revoke all on table public.newsletter_subscribers from anon;
revoke all on table public.newsletter_subscribers from authenticated;
grant select, insert, update, delete on table public.newsletter_subscribers to authenticated;
commit;
