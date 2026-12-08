-- Secure newsletter subscriptions: public signup goes through a server-side service-role endpoint.
-- Subscriber addresses remain private; only active administrators can manage the list.

begin;

alter table public.newsletter_subscribers enable row level security;

drop policy if exists newsletter_subscribers_admin_manage on public.newsletter_subscribers;
create policy newsletter_subscribers_admin_manage
  on public.newsletter_subscribers
  for all
  to authenticated
  using (public.is_admin(auth.uid()))
  with check (public.is_admin(auth.uid()));

revoke all on table public.newsletter_subscribers from anon;
revoke all on table public.newsletter_subscribers from authenticated;
grant select, insert, update, delete on table public.newsletter_subscribers to authenticated;

commit;
