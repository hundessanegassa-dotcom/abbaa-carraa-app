-- The existing newsletter RLS policy allows only validated public inserts.
-- Grant the matching table privilege so the Data API can evaluate that policy.
grant insert on table public.newsletter_subscribers to anon, authenticated;
