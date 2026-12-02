import { getSupabaseAdmin, getAuthenticatedUser } from '../../../../lib/server/paymentSecurity';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in required' });
    const admin = getSupabaseAdmin();
    const { data: profile, error: profileError } = await admin.from('profiles')
      .select('user_type,role').eq('id', user.id).maybeSingle();
    if (profileError) throw profileError;
    const { data: adminRecord, error: adminError } = await admin.from('admins')
      .select('user_id').eq('user_id', user.id).eq('is_active', true).maybeSingle();
    if (adminError) throw adminError;
    const isAdmin = profile?.user_type === 'admin' || profile?.role === 'admin' || Boolean(adminRecord);
    if (!isAdmin) return res.status(403).json({ error: 'Only an authorized platform administrator can initiate a draw' });

    const poolId = String(req.body?.poolId || '');
    if (!/^[0-9a-f-]{36}$/i.test(poolId)) return res.status(400).json({ error: 'Valid pool ID required' });
    const { data, error } = await admin.rpc('execute_pool_draw', { p_pool_id: poolId, p_admin_id: user.id });
    if (error) return res.status(409).json({ error: error.message || 'Draw could not be completed' });
    return res.status(200).json(data);
  } catch (error) {
    console.error('Secure pool draw failed:', error);
    return res.status(503).json({ error: 'Secure draw service is unavailable until the draw migration is installed' });
  }
}
