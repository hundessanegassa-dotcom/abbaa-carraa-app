-- Prevent duplicate simultaneous calls between the same two people in one pool.
create unique index if not exists chat_call_sessions_one_active_pair_idx
on public.chat_call_sessions (
  pool_id,
  least(caller_user_id, callee_user_id),
  greatest(caller_user_id, callee_user_id)
)
where status in ('ringing', 'accepted');

create index if not exists chat_call_signals_target_poll_idx
on public.chat_call_signals (target_user_id, call_id, created_at);
