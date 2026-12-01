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
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in required' });
    const admin = getSupabaseAdmin();
    if (!(await requireAdmin(admin, user.id))) return res.status(403).json({ error: 'Platform Admin access required' });
    const feeId = String(req.body?.feeId || '');
    const approved = req.body?.approved;
    if (!/^[0-9a-f-]{36}$/i.test(feeId) || typeof approved !== 'boolean') {
      return res.status(400).json({ error: 'A valid fee ID and approval decision are required' });
    }
    const { data, error } = await admin.rpc('verify_shop_fee_payment', {
      p_fee_id: feeId,
      p_admin_id: user.id,
      p_approved: approved
    });
    if (error) throw error;
    if (!data?.success) return res.status(409).json({ error: 'Fee payment could not be verified' });
    return res.status(200).json(data);
  } catch (error) {
    console.error('Shop fee verification failed:', error);
    return res.status(503).json({ error: error.message || 'Shop fee verification service unavailable' });
  }
}
