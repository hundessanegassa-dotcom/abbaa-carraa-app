-- PrizeHub reliability follow-up.
-- Apply only after 202611300001_prizehub_payment_ticket_reliability.sql
-- has been reviewed and installed on a dedicated staging database.
-- No existing pool terms, contributions, or payouts are changed.

-- Shop payment finalization inserts already-verified tickets. The fee trigger
-- must therefore run on INSERT as well as a later status transition.
drop trigger if exists shop_ticket_fee_trigger on public.shop_tickets;
create trigger shop_ticket_fee_trigger
after insert or update of payment_status on public.shop_tickets
for each row execute function public.apply_shop_platform_fee_trigger();

-- Backfill seat inventory for existing pools without changing pool terms.
-- Verified legacy seats remain taken; unoccupied seats become available.
insert into public.pool_seats (pool_id, seat_number, status, user_id)
select
  p.id,
  seat.seat_number,
  case when legacy.user_id is not null then 'taken' else 'available' end,
  legacy.user_id
from public.pools p
cross join lateral generate_series(1, p.total_seats) as seat(seat_number)
left join lateral (
  select r.user_id
  from public.regular_pool_participants r
  where r.pool_id = p.id
    and r.payment_status = 'verified'
    and seat.seat_number = any(coalesce(r.seat_numbers, '{}'::integer[]))
  order by r.created_at
  limit 1
) legacy on true
where p.total_seats > 0
on conflict (pool_id, seat_number) do nothing;

-- Prize distribution is fixed before the first entry. If no explicit
-- breakdown is supplied, the pool uses equal shares across its winners.
alter table public.pools
  add column if not exists winner_prizes jsonb;

create table if not exists public.pool_draw_winners (
  id uuid primary key default gen_random_uuid(),
  pool_id uuid not null references public.pools(id) on delete restrict,
  draw_audit_id uuid not null references public.pool_draw_audits(id) on delete restrict,
  winner_number integer not null check (winner_number > 0),
  contribution_id uuid not null references public.contributions(id) on delete restrict,
  seat_number integer not null,
  user_id uuid not null references auth.users(id) on delete restrict,
  prize_amount numeric(14,2) not null check (prize_amount > 0),
  created_at timestamptz not null default now(),
  unique (pool_id, winner_number),
  unique (pool_id, seat_number)
);
alter table public.pool_draw_winners enable row level security;
revoke all on public.pool_draw_winners from anon, authenticated;
grant all on public.pool_draw_winners to service_role;

create or replace function public.execute_pool_draw(p_pool_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_pool public.pools%rowtype;
  v_contribution_ids uuid[];
  v_seat_numbers integer[];
  v_user_ids uuid[];
  v_count integer;
  v_winner_count integer;
  v_remaining integer[];
  v_position integer;
  v_limit numeric;
  v_candidate numeric;
  v_entropy bytea;
  v_entropy_log text := '';
  v_first_index integer;
  v_first_selection_index integer;
  v_first_contribution uuid;
  v_first_seat integer;
  v_first_user uuid;
  v_hash text;
  v_prizes jsonb;
  v_prize numeric;
  v_prize_sum numeric := 0;
  v_winners jsonb := '[]'::jsonb;
  v_winner_user uuid;
  v_winner_contribution uuid;
  v_winner_seat integer;
  v_audit_id uuid;
  i integer;
begin
  select * into v_pool from public.pools where id = p_pool_id for update;
  if not found then raise exception 'Pool not found'; end if;
  if v_pool.status <> 'active' then raise exception 'Pool is not active'; end if;
  if exists (select 1 from public.pool_draw_audits where pool_id = p_pool_id) then
    raise exception 'A draw has already been recorded for this pool';
  end if;
  if coalesce(v_pool.current_amount, 0) < coalesce(v_pool.required_collection, v_pool.target_amount * 1.2) then
    raise exception 'Pool has not reached its required collection';
  end if;

  select
    array_agg(c.id order by c.id, seat.seat_number),
    array_agg(seat.seat_number order by c.id, seat.seat_number),
    array_agg(c.user_id order by c.id, seat.seat_number)
  into v_contribution_ids, v_seat_numbers, v_user_ids
  from public.contributions c
  cross join lateral unnest(c.seat_numbers) as seat(seat_number)
  where c.pool_id = p_pool_id
    and c.status = 'completed'
    and c.ticket_number is not null
    and c.ticket_token is not null;

  v_count := coalesce(array_length(v_contribution_ids, 1), 0);
  v_winner_count := coalesce(v_pool.number_of_winners, 1);
  if v_count < 1 then raise exception 'No verified paid seats are eligible'; end if;
  if v_winner_count < 1 or v_winner_count > v_count then
    raise exception 'Winner count exceeds the number of eligible paid seats';
  end if;

  if v_pool.winner_prizes is null then
    select jsonb_agg(
      case
        when n < v_winner_count then round(v_pool.target_amount / v_winner_count, 2)
        else v_pool.target_amount - (round(v_pool.target_amount / v_winner_count, 2) * (v_winner_count - 1))
      end order by n
    ) into v_prizes from generate_series(1, v_winner_count) n;
  else
    if jsonb_typeof(v_pool.winner_prizes) <> 'array'
       or jsonb_array_length(v_pool.winner_prizes) <> v_winner_count then
      raise exception 'Prize breakdown must contain one amount for each winner';
    end if;
    v_prizes := v_pool.winner_prizes;
  end if;

  select coalesce(sum(value::numeric), 0) into v_prize_sum
  from jsonb_array_elements_text(v_prizes) as prizes(value);
  if abs(v_prize_sum - v_pool.target_amount) > 0.01
     or exists (
       select 1 from jsonb_array_elements_text(v_prizes) as prizes(value)
       where value !~ '^[0-9]+([.][0-9]{1,2})?$' or value::numeric <= 0
     ) then
    raise exception 'Winner prize amounts must be positive and add up exactly to the advertised prize total';
  end if;

  v_hash := encode(
    digest((
      select string_agg(v_contribution_ids[n]::text || ':' || v_seat_numbers[n]::text, ',' order by n)
      from generate_series(1, v_count) n
    ), 'sha256'),
    'hex'
  );
  v_remaining := array(select generate_series(1, v_count));

  for i in 1..v_winner_count loop
    v_limit := floor(4294967296::numeric / cardinality(v_remaining)) * cardinality(v_remaining);
    loop
      v_entropy := gen_random_bytes(4);
      v_candidate :=
        get_byte(v_entropy, 0)::numeric * 16777216 +
        get_byte(v_entropy, 1)::numeric * 65536 +
        get_byte(v_entropy, 2)::numeric * 256 +
        get_byte(v_entropy, 3)::numeric;
      exit when v_candidate < v_limit;
    end loop;

    v_position := mod(v_candidate, cardinality(v_remaining))::integer + 1;
    v_first_index := v_remaining[v_position];
    v_remaining := v_remaining[1:v_position - 1] || v_remaining[v_position + 1:cardinality(v_remaining)];
    v_entropy_log := v_entropy_log || encode(v_entropy, 'hex');

    v_winner_contribution := v_contribution_ids[v_first_index];
    v_winner_seat := v_seat_numbers[v_first_index];
    v_winner_user := v_user_ids[v_first_index];
    v_prize := (v_prizes ->> (i - 1))::numeric;

    if i = 1 then
      v_first_selection_index := v_first_index;
      v_first_contribution := v_winner_contribution;
      v_first_seat := v_winner_seat;
      v_first_user := v_winner_user;
    end if;

    v_winners := v_winners || jsonb_build_array(jsonb_build_object(
      'winner_number', i,
      'user_id', v_winner_user,
      'contribution_id', v_winner_contribution,
      'seat_number', v_winner_seat,
      'prize_amount', v_prize
    ));
  end loop;

  insert into public.pool_draw_audits (
    pool_id, eligible_contribution_ids, eligible_seat_numbers,
    eligible_ticket_count, eligible_set_sha256, entropy_hex,
    selection_index, winning_contribution_id, winning_seat_number, winner_user_id
  ) values (
    p_pool_id, v_contribution_ids, v_seat_numbers,
    v_count, v_hash, v_entropy_log,
    v_first_selection_index - 1, v_first_contribution, v_first_seat, v_first_user
  ) returning id into v_audit_id;

  for i in 0..jsonb_array_length(v_winners) - 1 loop
    insert into public.pool_draw_winners (
      pool_id, draw_audit_id, winner_number, contribution_id,
      seat_number, user_id, prize_amount
    ) values (
      p_pool_id, v_audit_id, i + 1,
      (v_winners -> i ->> 'contribution_id')::uuid,
      (v_winners -> i ->> 'seat_number')::integer,
      (v_winners -> i ->> 'user_id')::uuid,
      (v_winners -> i ->> 'prize_amount')::numeric
    );
  end loop;

  update public.pools
    set winner_id = v_first_user, status = 'completed', lifecycle_status = 'completed'
    where id = p_pool_id;

  return jsonb_build_object(
    'success', true,
    'pool_id', p_pool_id,
    'winner_count', v_winner_count,
    'winners', v_winners,
    'eligible_ticket_count', v_count,
    'eligible_set_sha256', v_hash,
    'entropy_hex', v_entropy_log,
    'algorithm', 'pgcrypto-gen_random_bytes-uint32-rejection-without-replacement-v1'
  );
end;
$$;
revoke all on function public.execute_pool_draw(uuid) from public, anon, authenticated;
grant execute on function public.execute_pool_draw(uuid) to service_role;
