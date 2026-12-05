-- Allow authenticated active administrators to manage City VIP configurations.
-- Participant and payment records remain protected by their own policies.
begin;

drop policy if exists city_vip_config_insert_admin on public.city_vip_config;
create policy city_vip_config_insert_admin
on public.city_vip_config
for insert to authenticated
with check (public.is_admin((select auth.uid())));

drop policy if exists city_vip_config_update_admin on public.city_vip_config;
create policy city_vip_config_update_admin
on public.city_vip_config
for update to authenticated
using (public.is_admin((select auth.uid())))
with check (public.is_admin((select auth.uid())));

drop policy if exists city_vip_config_delete_admin on public.city_vip_config;
create policy city_vip_config_delete_admin
on public.city_vip_config
for delete to authenticated
using (public.is_admin((select auth.uid())));

commit;
