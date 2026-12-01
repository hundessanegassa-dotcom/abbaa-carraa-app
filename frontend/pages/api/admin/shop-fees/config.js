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
      return res.status(200).json({ id: true, trigger_rate: 2, fee_rate: 2, locked: true });
    }
    if (req.method === 'PATCH') {
      return res.status(409).json({ error: 'The independent-shop platform fee is 2% of accumulated verified collections once they reach ETB 100,000. Customer commission remains optional and separate.' });
    }
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (error) {
    console.error('Shop fee config failed:', error);
    return res.status(503).json({ error: 'Shop fee configuration service unavailable' });
  }
}
