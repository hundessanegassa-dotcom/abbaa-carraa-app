import { getSupabaseAdmin, getAuthenticatedUser } from '../../../../lib/server/paymentSecurity';

async function requireSuperAdmin(admin, userId) {
  const { data, error } = await admin.from('admins')
    .select('role').eq('user_id', userId).eq('is_active', true).maybeSingle();
  if (error) throw error;
  return data?.role === 'super_admin';
}

export default async function handler(req, res) {
  try {
    if (!['GET', 'PATCH'].includes(req.method)) {
      return res.status(405).json({ error: 'Method not allowed' });
    }
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in required' });
    const admin = getSupabaseAdmin();
    if (!(await requireSuperAdmin(admin, user.id))) {
      return res.status(403).json({ error: 'Super Admin access required' });
    }

    if (req.method === 'GET') {
      return res.status(200).json({
        fee_rate: 5,
        trigger_rule: 'The verified-collection trigger equals the locked 5% fee amount calculated from the approved total collection target.',
        configurable: false,
        locked: true
      });
    }

    // The fee trigger must never be independently configurable. Each new
    // approval snapshots its 5% fee and uses that same amount as the trigger.
    return res.status(409).json({
      error: 'The collection trigger is fixed to the approved 5% Platform Fee amount and cannot be configured separately.',
      fee_rate: 5,
      configurable: false
    });
  } catch (error) {
    console.error('Shop fee config failed:', error);
    return res.status(503).json({ error: 'Shop fee configuration service unavailable' });
  }
}
