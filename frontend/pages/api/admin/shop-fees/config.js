import { getSupabaseAdmin, getAuthenticatedUser } from '../../../../lib/server/paymentSecurity';
async function requireAdmin(admin, userId) {
  const { data: profile, error } = await admin.from('profiles').select('user_type,role').eq('id', userId).maybeSingle();
  if (error) throw error;
  if (profile?.user_type === 'admin' || profile?.role === 'admin') return true;
  const { data: adminRecord, error: adminError } = await admin.from('admins').select('user_id').eq('user_id', userId).eq('is_active', true).maybeSingle();
  if (adminError) throw adminError;
  return !!adminRecord;
}

export default async function handler(req, res) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in required' });
    const admin = getSupabaseAdmin();
    if (!(await requireAdmin(admin, user.id))) return res.status(403).json({ error: 'Platform Admin access required' });

    if (req.method === 'GET') {
      const { data, error } = await admin.from('shop_fee_config').select('*').eq('id', true).single();
      if (error) throw error;
      return res.status(200).json(data);
    }
    if (req.method === 'PATCH') {
      const triggerRate = Number(req.body?.triggerRate);
      const feeRate = Number(req.body?.feeRate);
      if (!Number.isFinite(triggerRate) || triggerRate <= 0 || triggerRate > 100 || !Number.isFinite(feeRate) || feeRate <= 0 || feeRate > 100) {
        return res.status(400).json({ error: 'Rates must be greater than 0 and no more than 100' });
      }
      const { data, error } = await admin.from('shop_fee_config').update({
        trigger_rate: triggerRate, fee_rate: feeRate, updated_by: user.id, updated_at: new Date().toISOString()
      }).eq('id', true).select().single();
      if (error) throw error;
      return res.status(200).json(data);
    }
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (error) {
    console.error('Shop fee config failed:', error);
    return res.status(503).json({ error: 'Shop fee configuration service unavailable' });
  }
}
