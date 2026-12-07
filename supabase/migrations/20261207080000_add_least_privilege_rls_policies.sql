-- Least-privilege RLS policies for the 59 public tables previously protected by
-- RLS but lacking policies. Owner access is limited to auth.uid(); privileged
-- administration is restricted through public.is_super_admin(auth.uid()).
-- Sensitive operational/financial records remain inaccessible to browser roles.
-- service_role retains its normal RLS bypass for trusted server-side operations.
--
-- IMPORTANT: No broad authenticated access is granted by this migration.
-- Public reads are limited to active/public catalogue and content records.
begin;

-- Restrict notification edits to read-state fields; content is created by trusted server/admin workflows.
revoke update on table public.notifications from authenticated;
grant update (is_read, read_at) on table public.notifications to authenticated;

-- RLS administrative access is restricted to active Super Admins.
create or replace function public.is_super_admin(p_user_id uuid)
returns boolean
language sql
stable
security invoker
set search_path to 'pg_catalog', 'public'
as $function$
  select p_user_id = auth.uid()
    and exists (
      select 1
      from public.admins a
      where a.user_id = auth.uid()
        and a.is_active is true
        and lower(coalesce(a.role, '')) = 'super_admin'
    );
$function$;

revoke all on function public.is_super_admin(uuid) from public, anon;
grant execute on function public.is_super_admin(uuid) to authenticated;

create policy activity_logs_owner_select on public.activity_logs for select to authenticated using (user_id = auth.uid());

create policy activity_logs_admin_all on public.activity_logs for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy admin_logs_admin_all on public.admin_logs for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy agent_applications_owner_select on public.agent_applications for select to authenticated using (user_id = auth.uid());

create policy agent_applications_owner_insert on public.agent_applications for insert to authenticated with check (user_id = auth.uid() and coalesce(status, 'pending') = 'pending' and reviewed_by is null and reviewed_at is null and rejection_reason is null);

create policy agent_applications_admin_all on public.agent_applications for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy bank_accounts_public_active_read on public.bank_accounts for select to anon, authenticated using (is_active is true);

create policy bank_accounts_admin_all on public.bank_accounts for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy bank_transfers_owner_select on public.bank_transfers for select to authenticated using (user_id = auth.uid());

create policy bank_transfers_owner_insert on public.bank_transfers for insert to authenticated with check (user_id = auth.uid() and coalesce(status, 'pending') in ('pending', 'pending_verification') and verified_at is null and verified_by is null and ticket_number is null);

create policy bank_transfers_admin_all on public.bank_transfers for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy banners_public_active_read on public.banners for select to anon, authenticated using (is_active is true and (expires_at is null or expires_at > now()));

create policy banners_admin_all on public.banners for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy bot_announcements_admin_all on public.bot_announcements for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy bot_sessions_deny_client_access on public.bot_sessions for all to anon, authenticated using (false) with check (false);

create policy campaigns_public_active_read on public.campaigns for select to anon, authenticated using (is_active is true and (start_date is null or start_date <= now()) and (end_date is null or end_date >= now()));

create policy campaigns_admin_all on public.campaigns for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy charity_transactions_admin_all on public.charity_transactions for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy charity_transfers_admin_all on public.charity_transfers for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy chat_messages_pool_participant_select on public.chat_messages for select to authenticated using (
  exists (select 1 from public.chat_rooms cr where cr.pool_id = chat_messages.pool_id and cr.is_active is true)
  and (
  exists (select 1 from public.regular_pool_participants r where r.pool_id = chat_messages.pool_id and r.user_id = auth.uid() and r.payment_status = 'verified' and coalesce(r.status, 'active') = 'active')
  or exists (select 1 from public.merkato_vip_participants m where m.pool_id = chat_messages.pool_id and m.user_id = auth.uid() and m.payment_status = 'verified' and coalesce(m.status, 'active') = 'active')
  or exists (select 1 from public.contributions c where c.pool_id = chat_messages.pool_id and c.user_id = auth.uid() and c.status = 'completed')
  )
);

create policy chat_messages_pool_participant_insert on public.chat_messages for insert to authenticated with check (
  exists (select 1 from public.chat_rooms cr where cr.pool_id = chat_messages.pool_id and cr.is_active is true)
  and (
  user_id = auth.uid()
  and length(trim(message)) between 1 and 2000
  and (
    exists (select 1 from public.regular_pool_participants r where r.pool_id = chat_messages.pool_id and r.user_id = auth.uid() and r.payment_status = 'verified' and coalesce(r.status, 'active') = 'active')
    or exists (select 1 from public.merkato_vip_participants m where m.pool_id = chat_messages.pool_id and m.user_id = auth.uid() and m.payment_status = 'verified' and coalesce(m.status, 'active') = 'active')
    or exists (select 1 from public.contributions c where c.pool_id = chat_messages.pool_id and c.user_id = auth.uid() and c.status = 'completed')
    )
  )
);


create policy chat_messages_admin_all on public.chat_messages for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy chat_rooms_active_read on public.chat_rooms for select to authenticated using (is_active is true);

create policy chat_rooms_admin_all on public.chat_rooms for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy city_vip_commission_snapshots_deny_client_access on public.city_vip_commission_snapshots for all to anon, authenticated using (false) with check (false);

create policy commission_requests_owner_select on public.commission_requests for select to authenticated using (user_id = auth.uid() or exists (select 1 from public.agents a where a.id = commission_requests.agent_id and a.user_id = auth.uid()));

create policy commission_requests_owner_insert on public.commission_requests for insert to authenticated with check (user_id = auth.uid() and amount > 0 and coalesce(status, 'pending') = 'pending' and processed_at is null and (agent_id is null or exists (select 1 from public.agents a where a.id = commission_requests.agent_id and a.user_id = auth.uid())));

create policy commission_requests_admin_all on public.commission_requests for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy corporate_accounts_owner_select on public.corporate_accounts for select to authenticated using (user_id = auth.uid());

create policy corporate_accounts_owner_insert on public.corporate_accounts for insert to authenticated with check (user_id = auth.uid() and coalesce(status, 'pending') = 'pending');



create policy corporate_accounts_admin_all on public.corporate_accounts for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy creator_payouts_owner_select on public.creator_payouts for select to authenticated using (exists (select 1 from public.pool_creators pc where pc.id = creator_payouts.creator_id and pc.user_id = auth.uid()));

create policy creator_payouts_admin_all on public.creator_payouts for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy customer_agent_assignments_participant_read on public.customer_agent_assignments for select to authenticated using (customer_id = auth.uid() or exists (select 1 from public.agents a where a.id = customer_agent_assignments.agent_id and a.user_id = auth.uid()));

create policy customer_agent_assignments_admin_all on public.customer_agent_assignments for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy disputes_owner_select on public.disputes for select to authenticated using (user_id = auth.uid());

create policy disputes_owner_insert on public.disputes for insert to authenticated with check (user_id = auth.uid() and coalesce(status, 'open') in ('open', 'pending') and resolved_at is null and resolution_notes is null);

create policy disputes_admin_all on public.disputes for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy draws_deny_client_access on public.draws for all to anon, authenticated using (false) with check (false);

create policy email_templates_admin_all on public.email_templates for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy influencer_performance_deny_client_access on public.influencer_performance for all to anon, authenticated using (false) with check (false);

create policy legal_acceptances_owner_select on public.legal_acceptances for select to authenticated using (user_id = auth.uid());



create policy legal_acceptances_admin_all on public.legal_acceptances for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy listings_public_active_read on public.listings for select to anon, authenticated using (status = 'active');

create policy listings_agent_owner_manage on public.listings for all to authenticated using (exists (select 1 from public.agents a where a.id = listings.agent_id and a.user_id = auth.uid() and a.is_approved is true and a.status = 'active')) with check (exists (select 1 from public.agents a where a.id = listings.agent_id and a.user_id = auth.uid() and a.is_approved is true and a.status = 'active'));

create policy listings_admin_all on public.listings for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy login_tokens_deny_client_access on public.login_tokens for all to anon, authenticated using (false) with check (false);

create policy newsletter_subscribers_public_insert on public.newsletter_subscribers for insert to anon, authenticated with check (length(trim(email)) between 5 and 320);

create policy newsletter_subscribers_admin_all on public.newsletter_subscribers for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy notifications_owner_select on public.notifications for select to authenticated using (user_id = auth.uid());

create policy notifications_owner_update on public.notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy notifications_admin_all on public.notifications for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy orders_buyer_vendor_read on public.orders for select to authenticated using (buyer_id = auth.uid() or exists (select 1 from public.vendors v where v.id = orders.vendor_id and v.user_id = auth.uid()));

create policy orders_admin_all on public.orders for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy organization_applications_owner_select on public.organization_applications for select to authenticated using (user_id = auth.uid());

create policy organization_applications_owner_insert on public.organization_applications for insert to authenticated with check (user_id = auth.uid() and coalesce(status, 'pending') = 'pending' and reviewed_by is null and reviewed_at is null and rejection_reason is null);

create policy organization_applications_admin_all on public.organization_applications for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy organization_members_self_read on public.organization_members for select to authenticated using (user_id = auth.uid());

create policy organization_members_admin_all on public.organization_members for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy payout_requests_owner_select on public.payout_requests for select to authenticated using (user_id = auth.uid());

create policy payout_requests_owner_insert on public.payout_requests for insert to authenticated with check (user_id = auth.uid() and amount > 0 and coalesce(status, 'pending') = 'pending' and processed_at is null and coalesce(withholding_tax, 0) = 0 and coalesce(net_amount, 0) = 0);

create policy payout_requests_admin_all on public.payout_requests for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy platform_earnings_admin_all on public.platform_earnings for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy platform_fees_admin_all on public.platform_fees for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy platform_settings_admin_all on public.platform_settings for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy pool_activity_logs_creator_read on public.pool_activity_logs for select to authenticated using (exists (select 1 from public.pool_creators pc where pc.id = pool_activity_logs.creator_id and pc.user_id = auth.uid()));

create policy pool_activity_logs_admin_all on public.pool_activity_logs for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy pool_approval_queue_creator_read on public.pool_approval_queue for select to authenticated using (exists (select 1 from public.pool_creators pc where pc.id = pool_approval_queue.creator_id and pc.user_id = auth.uid()));

create policy pool_approval_queue_creator_insert on public.pool_approval_queue for insert to authenticated with check (coalesce(status, 'pending') = 'pending' and reviewed_at is null and reviewed_by is null and admin_notes is null and exists (select 1 from public.pool_creators pc where pc.id = pool_approval_queue.creator_id and pc.user_id = auth.uid()));

create policy pool_approval_queue_admin_all on public.pool_approval_queue for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy pool_creators_owner_read on public.pool_creators for select to authenticated using (user_id = auth.uid());

create policy pool_creators_owner_insert on public.pool_creators for insert to authenticated with check (user_id = auth.uid() and coalesce(verification_status, 'pending') in ('pending', 'unverified') and verified_at is null and payment_details_verified is not true and coalesce(total_collected,0) = 0 and coalesce(total_earnings,0) = 0 and coalesce(total_platform_fee_paid,0) = 0);

create policy pool_creators_admin_all on public.pool_creators for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy pool_views_owner_read on public.pool_views for select to authenticated using (user_id = auth.uid());


create policy pool_views_admin_all on public.pool_views for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy products_public_active_read on public.products for select to anon, authenticated using (status = 'active');

create policy products_vendor_manage on public.products for all to authenticated using (exists (select 1 from public.vendors v where v.id = products.vendor_id and v.user_id = auth.uid() and v.is_approved is true)) with check (exists (select 1 from public.vendors v where v.id = products.vendor_id and v.user_id = auth.uid() and v.is_approved is true));

create policy products_admin_all on public.products for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy push_subscriptions_owner_manage on public.push_subscriptions for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy push_subscriptions_admin_all on public.push_subscriptions for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy referral_earnings_owner_read on public.referral_earnings for select to authenticated using (user_id = auth.uid());

create policy referral_earnings_admin_all on public.referral_earnings for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy referrals_participant_read on public.referrals for select to authenticated using (referrer_id = auth.uid() or referred_user_id = auth.uid());

create policy referrals_admin_all on public.referrals for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy shop_fee_ledger_owner_read on public.shop_fee_ledger for select to authenticated using (exists (select 1 from public.shops s where s.id = shop_fee_ledger.shop_id and s.owner_id = auth.uid()));

create policy shop_fee_ledger_admin_all on public.shop_fee_ledger for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy shop_participants_owner_or_participant_read on public.shop_participants for select to authenticated using (user_id = auth.uid() or exists (select 1 from public.shops s where s.id = shop_participants.shop_id and s.owner_id = auth.uid()));

create policy shop_participants_admin_all on public.shop_participants for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy site_content_public_read on public.site_content for select to anon, authenticated using (true);

create policy site_content_admin_all on public.site_content for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy sms_templates_admin_all on public.sms_templates for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy social_links_public_active_read on public.social_links for select to anon, authenticated using (is_active is true);

create policy social_links_admin_all on public.social_links for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy system_logs_admin_all on public.system_logs for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy tax_entities_owner_select on public.tax_entities for select to authenticated using (user_id = auth.uid());

create policy tax_entities_owner_insert on public.tax_entities for insert to authenticated with check (user_id = auth.uid() and coalesce(verified,false) is false);
create policy tax_entities_owner_update on public.tax_entities for update to authenticated using (user_id = auth.uid() and coalesce(verified,false) is false) with check (user_id = auth.uid() and coalesce(verified,false) is false);



create policy tax_entities_admin_all on public.tax_entities for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy testimonials_public_active_read on public.testimonials for select to anon, authenticated using (is_active is true);

create policy testimonials_admin_all on public.testimonials for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy ticket_delivery_logs_admin_all on public.ticket_delivery_logs for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy tiktok_analytics_logs_admin_all on public.tiktok_analytics_logs for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy tiktok_campaigns_admin_all on public.tiktok_campaigns for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy tiktok_referrals_participant_read on public.tiktok_referrals for select to authenticated using (referrer_id = auth.uid() or referred_id = auth.uid());



create policy tiktok_referrals_admin_all on public.tiktok_referrals for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy user_badges_owner_read on public.user_badges for select to authenticated using (user_id = auth.uid());

create policy user_badges_admin_all on public.user_badges for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy user_settings_owner_manage on public.user_settings for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy user_settings_admin_all on public.user_settings for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy vendor_applications_owner_select on public.vendor_applications for select to authenticated using (user_id = auth.uid());

create policy vendor_applications_owner_insert on public.vendor_applications for insert to authenticated with check (user_id = auth.uid() and coalesce(status, 'pending') = 'pending' and reviewed_by is null and reviewed_at is null and rejection_reason is null);

create policy vendor_applications_admin_all on public.vendor_applications for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy withdrawal_allocations_admin_all on public.withdrawal_allocations for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

create policy withdrawal_requests_owner_select on public.withdrawal_requests for select to authenticated using (user_id = auth.uid());

create policy withdrawal_requests_owner_insert on public.withdrawal_requests for insert to authenticated with check (user_id = auth.uid() and amount > 0 and coalesce(status, 'pending') = 'pending' and processed_at is null and processed_by is null and rejection_reason is null);

create policy withdrawal_requests_admin_all on public.withdrawal_requests for all to authenticated using (public.is_super_admin(auth.uid())) with check (public.is_super_admin(auth.uid()));

commit;
