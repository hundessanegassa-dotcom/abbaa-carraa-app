import { getSupabaseAdmin, getAuthenticatedUser } from '../../../../lib/server/paymentSecurity';

async function requireSuperAdmin(admin, userId) {
  const { data, error } = await admin.from('admins')
    .select('role').eq('user_id', userId).eq('is_active', true).maybeSingle();
  if (error) throw error;
  return data?.role === 'super_admin';
}

export default async function handler(req, res) {
  if (!['GET', 'POST'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in required' });
    const admin = getSupabaseAdmin();
    if (!(await requireSuperAdmin(admin, user.id))) {
      return res.status(403).json({ error: 'Super Admin access required' });
    }

    if (req.method === 'GET') {
      const { data, error } = await admin.from('shops')
        .select('id,owner_id,shop_name,shop_username,description,offer_type,contribution_amount,total_seats,number_of_winners,prize_value,prize_description,cash_equivalent_value,prize_fulfillment_date,city,category,shop_image_url,banner_url,status,created_at')
        .eq('status', 'pending_approval')
        .order('created_at', { ascending: true })
        .limit(100);
      if (error) throw error;
      return res.status(200).json({ shops: data || [] });
    }

    const shopId = String(req.body?.shopId || '');
    const decision = String(req.body?.decision || '');
    const reason = String(req.body?.reason || '').trim();
    if (!/^[0-9a-f-]{36}$/i.test(shopId) || !['approve', 'reject'].includes(decision)) {
      return res.status(400).json({ error: 'A valid shop and approval decision are required' });
    }
    if (decision === 'reject' && reason.length < 5) {
      return res.status(400).json({ error: 'Provide a clear reason for rejecting this shop' });
    }

    const { data, error } = await admin.rpc('review_shop_approval', {
      p_shop_id: shopId,
      p_admin_id: user.id,
      p_decision: decision,
      p_rejection_reason: reason || null
    });
    if (error) return res.status(409).json({ error: error.message || 'Shop approval could not be completed' });
    if (!data?.success) return res.status(409).json({ error: 'Shop approval could not be completed' });
    return res.status(200).json(data);
  } catch (error) {
    console.error('Shop approval request failed:', error);
    return res.status(503).json({ error: error.message || 'Shop approval service unavailable' });
  }
}
