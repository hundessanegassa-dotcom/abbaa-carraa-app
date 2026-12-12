-- Align new Independent Shop approvals with the approved 5% fee trigger.
-- The fee amount and collection trigger must be identical: 5% of the approved
-- collection target. Existing approved shop snapshots and ledgers are untouched.

create or replace function public.review_shop_approval(
  p_shop_id uuid,
  p_admin_id uuid,
  p_decision text,
  p_rejection_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_shop public.shops%rowtype;
  v_target numeric(14,2);
  v_fee numeric(14,2);
begin
  if p_shop_id is null or p_admin_id is null
     or p_decision not in ('approve','reject') then
    raise exception 'Invalid shop approval request';
  end if;

  if not exists (
    select 1 from public.admins
    where user_id = p_admin_id
      and is_active is true
      and role = 'super_admin'
  ) then
    raise exception 'Super Admin authorization required';
  end if;

  select * into v_shop
  from public.shops
  where id = p_shop_id
  for update;

  if not found or v_shop.status <> 'pending_approval' then
    raise exception 'Shop is not awaiting approval';
  end if;

  if exists (select 1 from public.shop_tickets where shop_id = p_shop_id) then
    raise exception 'A shop with ticket activity cannot be approved through this workflow';
  end if;

  if p_decision = 'approve' then
    v_target := round(coalesce(v_shop.contribution_amount,0) * coalesce(v_shop.total_seats,0), 2);
    if v_target <= 0 then
      raise exception 'Shop collection target must be positive before approval';
    end if;
    v_fee := round(v_target * 0.05, 2);

    update public.shops
    set status = 'active',
        approved_by = p_admin_id,
        approved_at = now(),
        rejection_reason = null,
        platform_fee_rate = 5,
        platform_fee_threshold = v_fee,
        platform_fee_amount = v_fee,
        platform_fee_due = 0,
        platform_fee_paid = 0,
        platform_fee_status = 'not_due',
        fee_cycle_collected = 0,
        total_collected = 0,
        offers_paused = false,
        updated_at = now()
    where id = p_shop_id;

    return jsonb_build_object(
      'success', true,
      'decision', 'approved',
      'shop_id', p_shop_id,
      'approved_target', v_target,
      'platform_fee_rate', 5,
      'platform_fee_amount', v_fee,
      'fee_trigger_collection', v_fee,
      'status', 'active'
    );
  end if;

  if length(trim(coalesce(p_rejection_reason,''))) < 5 then
    raise exception 'A clear rejection reason is required';
  end if;

  update public.shops
  set status = 'rejected',
      approved_by = p_admin_id,
      approved_at = now(),
      rejection_reason = left(trim(p_rejection_reason),1000),
      offers_paused = true,
      updated_at = now()
  where id = p_shop_id;

  return jsonb_build_object(
    'success', true,
    'decision', 'rejected',
    'shop_id', p_shop_id,
    'status', 'rejected'
  );
end;
$function$;
