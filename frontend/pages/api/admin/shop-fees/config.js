import { getSupabaseAdmin, getAuthenticatedUser } from '../../../../lib/server/paymentSecurity';

async function requireAdmin(admin, userId) {
  const { data: adminRecord, error } = await admin.from('admins')
    .select('role').eq('user_id', userId).eq('is_active', true).maybeSingle();
  if (error) throw error;
  return adminRecord?.role === 'super_admin';
}

function validPositiveNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

export default async function handler(req, res) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in required' });
    const admin = getSupabaseAdmin();
    if (!(await requireAdmin(admin, user.id))) return res.status(403).json({ error: 'Super Admin access required' });

    if (req.method === 'GET') {
      const { data, error } = await admin.from('platform_settings')
        .select('setting_value')
        .eq('setting_key', 'independent_shop_fee_config')
        .maybeSingle();
      if (error) throw error;
      const config = data?.setting_value || { fee_rate: 5, collection_threshold: 100000 };
      return res.status(200).json({
        fee_rate: 5,
        collection_threshold: Number(config.collection_threshold || 100000),
        locked: true
      });
    }

    if (req.method === 'PATCH') {
      const threshold = Number(req.body?.collection_threshold);
      if (!validPositiveNumber(threshold)) {
        return res.status(400).json({ error: 'Enter a collection threshold greater than zero.' });
      }
      const { error } = await admin.from('platform_settings').upsert({
        setting_key: 'independent_shop_fee_config',
        setting_value: { fee_rate: 5, collection_threshold: threshold },
        description: 'Independent Shop platform fee remains 5% of approved collection target; Super Admin-configurable verified collection trigger.',
        updated_at: new Date().toISOString(),
        updated_by: user.id
      }, { onConflict: 'setting_key' });
      if (error) throw error;
      return res.status(200).json({ success: true, fee_rate: 5, collection_threshold: threshold, locked: true });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (error) {
    console.error('Shop fee config failed:', error);
    return res.status(503).json({ error: 'Shop fee configuration service unavailable' });
  }
}
