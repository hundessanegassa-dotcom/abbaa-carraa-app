import { getSupabaseAdmin, getAuthenticatedUser } from '../../../lib/server/paymentSecurity';

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in required' });
    const admin = getSupabaseAdmin();
    const { data: profile, error: profileError } = await admin.from('profiles').select('role,user_type,full_name').eq('id', user.id).maybeSingle();
    if (profileError) throw profileError;
    const { data: adminRecord, error: adminError } = await admin.from('admins').select('user_id').eq('user_id', user.id).eq('is_active', true).maybeSingle();
    if (adminError) throw adminError;
    const isAdmin = profile?.role === 'admin' || profile?.user_type === 'admin' || !!adminRecord;

    const roles = [{ role: 'individual', label: 'Individual', href: '/dashboard', active: true }];
    const applications = [];
    for (const role of ['agent','vendor','organization']) {
      const table = role === 'organization' ? 'organizations' : role === 'agent' ? 'agents' : 'vendors';
      const { data: record, error: recordError } = await admin.from(table).select('id,status,is_approved,verified').eq('user_id', user.id).maybeSingle();
      if (recordError) throw recordError;
      if (!record) {
        applications.push({ role, label: role[0].toUpperCase()+role.slice(1), href: '/become-' + role, status: 'not applied' });
        continue;
      }
      const approved = record.is_approved === true || record.verified === true || record.status === 'approved' || record.status === 'active';
      const { data: acceptance, error: acceptanceError } = await admin.from('legal_acceptances').select('id')
        .eq('user_id', user.id).eq('agreement_type', role).eq('version', '1.1-draft-2026-11-30').eq('accepted', true)
        .order('accepted_at', { ascending: false }).limit(1).maybeSingle();
      if (acceptanceError) throw acceptanceError;
      if (approved && acceptance) roles.push({ role, label: role[0].toUpperCase()+role.slice(1), href: '/' + role + '/dashboard', active: true });
      else applications.push({
        role,
        label: role[0].toUpperCase()+role.slice(1),
        href: '/become-' + role,
        status: approved && !acceptance ? 'agreement required' : (record.status || 'pending'),
        agreementAccepted: !!acceptance
      });
    }

    const { data: shops, error: shopsError } = await admin.from('shops')
      .select('id,shop_name,shop_username,status,offers_paused,platform_fee_status,rejection_reason,approved_at,customer_commission_rate,contribution_amount,total_collected,fee_cycle_collected')
      .eq('owner_id', user.id).order('created_at', { ascending: false });
    if (shopsError) throw shopsError;
    if (shops?.length) roles.push({ role: 'shop', label: 'Independent Shops', href: '/shop/dashboard', active: true, count: shops.length });
    if (isAdmin) roles.push({ role: 'admin', label: 'Platform Admin', href: '/admin/dashboard', active: true });

    return res.status(200).json({ user: { id: user.id, name: profile?.full_name || user.user_metadata?.full_name || user.email }, roles, applications, shops: shops || [] });
  } catch (error) {
    console.error('Workspace list failed:', error);
    return res.status(503).json({ error: 'Workspace information is unavailable' });
  }
}
