import { getSupabaseAdmin, getAuthenticatedUser } from '../../../lib/server/paymentSecurity';
export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in required' });
    const admin = getSupabaseAdmin();
    const { data, error } = await admin.from('profiles').select('full_name,phone').eq('id', user.id).maybeSingle();
    if (error) throw error;
    return res.status(200).json({ full_name: data?.full_name || user.user_metadata?.full_name || '', phone: data?.phone || user.phone || '' });
  } catch (error) {
    console.error('Payment profile lookup failed:', error);
    return res.status(503).json({ error: 'Payment profile could not be loaded' });
  }
}
