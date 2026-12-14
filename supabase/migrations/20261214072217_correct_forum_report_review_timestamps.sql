-- A report is unreviewed until a Super Admin changes its status.
alter table public.forum_reports
  alter column reviewed_at drop not null,
  alter column reviewed_at drop default;
