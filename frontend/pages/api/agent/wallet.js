import { getSupabaseAdmin, getAuthenticatedUser } from '../../../lib/server/paymentSecurity';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Please sign in again' });
    const admin = getSupabaseAdmin();
    const { data, error } = await admin.rpc('get_agent_available_balance', { p_user_id: user.id });
    if (error) throw error;
    return res.status(200).json({ available_balance: Number(data || 0) });
  } catch (error) {
    console.error('Agent wallet lookup failed:', error);
    return res.status(503).json({ error: 'Available balance is temporarily unavailable' });
  }
}
