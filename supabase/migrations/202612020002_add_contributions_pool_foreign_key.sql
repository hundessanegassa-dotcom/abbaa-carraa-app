-- Restore the explicit relationship used by dashboard PostgREST embeds.
-- Preflight confirmed there are currently no contribution rows or orphaned pool references.
ALTER TABLE public.contributions
  ADD CONSTRAINT contributions_pool_id_fkey
  FOREIGN KEY (pool_id)
  REFERENCES public.pools(id)
  ON DELETE RESTRICT;

NOTIFY pgrst, 'reload schema';