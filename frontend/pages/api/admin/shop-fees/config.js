import { getSupabaseAdmin, getAuthenticatedUser } from '../../../../lib/server/paymentSecurity';
async function requireAdmin(admin, userId) {
  const { data: adminRecord, error } = await admin.from('admins')
    .select('role').eq('user_id', userId).eq('is_active', true).maybeSingle();
  if (error) throw error;
  return adminRecord?.role === 'super_admin';
}

export default async function handler(req, res) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in required' });
    const admin = getSupabaseAdmin();
    if (!(await requireAdmin(admin, user.id))) return res.status(403).json({ error: 'Platform Admin access required' });

    if (req.method === 'GET') {
      return res.status(200).json({ id: true, trigger_rate: 5, fee_rate: 5, locked: true });
    }
    if (req.method === 'PATCH') {
      return res.status(409).json({ error: 'The independent-shop platform fee is 5% of the Super Admin-approved collection target. The one-time fee becomes payable when verified collections reach the locked fee amount. No separate ETB 100,000 threshold applies. Customer commission remains optional and separate.' });
    }
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (error) {
    console.error('Shop fee config failed:', error);
    return res.status(503).json({ error: 'Shop fee configuration service unavailable' });
  }
}
