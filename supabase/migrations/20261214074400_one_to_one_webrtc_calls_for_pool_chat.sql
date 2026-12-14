-- Database foundation for one-to-one WebRTC calls inside pool live chat.
create table if not exists public.chat_call_sessions (
  id uuid primary key default gen_random_uuid(),
  pool_id uuid not null references public.pools(id) on delete cascade,
  caller_user_id uuid not null references auth.users(id) on delete cascade,
  callee_user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'ringing' check (status in ('ringing','accepted','rejected','ended','missed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  ended_at timestamptz,
  check (caller_user_id <> callee_user_id)
);
create index if not exists chat_call_sessions_callee_status_idx on public.chat_call_sessions(callee_user_id,status,created_at desc);
create index if not exists chat_call_sessions_caller_status_idx on public.chat_call_sessions(caller_user_id,status,created_at desc);

create table if not exists public.chat_call_signals (
  id uuid primary key default gen_random_uuid(),
  call_id uuid not null references public.chat_call_sessions(id) on delete cascade,
  sender_user_id uuid not null references auth.users(id) on delete cascade,
  target_user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('offer','answer','ice-candidate')),
  payload jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists chat_call_signals_call_created_idx on public.chat_call_signals(call_id,created_at);

alter table public.chat_call_sessions enable row level security;
alter table public.chat_call_signals enable row level security;
revoke all on public.chat_call_sessions, public.chat_call_signals from anon, authenticated;
grant select on public.chat_call_sessions, public.chat_call_signals to authenticated;
grant select,insert,update,delete on public.chat_call_sessions, public.chat_call_signals to service_role;

drop policy if exists chat_call_sessions_participant_read on public.chat_call_sessions;
create policy chat_call_sessions_participant_read on public.chat_call_sessions
for select to authenticated using (auth.uid() in (caller_user_id,callee_user_id));

drop policy if exists chat_call_signals_participant_read on public.chat_call_signals;
create policy chat_call_signals_participant_read on public.chat_call_signals
for select to authenticated using (
  exists (select 1 from public.chat_call_sessions s
          where s.id=call_id and auth.uid() in (s.caller_user_id,s.callee_user_id))
);

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='chat_call_sessions') then
    alter publication supabase_realtime add table public.chat_call_sessions;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='chat_call_signals') then
    alter publication supabase_realtime add table public.chat_call_signals;
  end if;
end $$;
