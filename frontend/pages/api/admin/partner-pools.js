import { getSupabaseAdmin, getAuthenticatedUser } from '../../../lib/server/paymentSecurity';

async function requireSuperAdmin(admin, userId) {
  const { data, error } = await admin.from('admins').select('role')
    .eq('user_id', userId).eq('is_active', true).maybeSingle();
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
      const { data, error } = await admin.from('partner_pool_approval_requests')
        .select('*, pool:pools(*)').eq('status', 'pending')
        .order('created_at', { ascending: true }).limit(100);
      if (error) throw error;
      return res.status(200).json({ requests: data || [] });
    }
    const requestId = String(req.body?.requestId || '');
    const decision = String(req.body?.decision || '');
    const notes = String(req.body?.notes || '').trim();
    if (!/^[0-9a-f-]{36}$/i.test(requestId) || !['approve', 'reject'].includes(decision)) {
      return res.status(400).json({ error: 'A valid request and decision are required' });
    }
    if (decision === 'reject' && notes.length < 5) {
      return res.status(400).json({ error: 'Provide a clear rejection reason' });
    }
    const { data, error } = await admin.rpc('review_partner_pool_request', {
      p_request_id: requestId,
      p_admin_id: user.id,
      p_decision: decision,
      p_notes: notes || null,
      p_payout_verified: req.body?.payoutVerified === true
    });
    if (error) {
      const message = String(error.message || 'Pool review failed');
      if (/no longer pending|only pending|payout destination|invalid partner pool fee|state changed/i.test(message)) {
        return res.status(409).json({ error: message });
      }
      throw error;
    }
    return res.status(200).json(data);
  } catch (error) {
    console.error('Partner pool review failed:', error);
    return res.status(503).json({ error: error.message || 'Partner pool review unavailable' });
  }
}
