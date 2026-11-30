import { getSupabaseAdmin, getAuthenticatedUser } from '../../../lib/server/paymentSecurity';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Please sign in to view pool seats' });
    const poolId = String(req.body?.poolId || '');
    if (!/^[0-9a-f-]{36}$/i.test(poolId)) return res.status(400).json({ error: 'Invalid pool ID' });
    const admin = getSupabaseAdmin();
    const { data, error } = await admin.rpc('ensure_regular_pool_seat_inventory', { p_pool_id: poolId });
    if (error) {
      const message = String(error.message || '');
      if (/not active|invalid seat count|Pool ID is required/i.test(message)) {
        return res.status(409).json({ error: message });
      }
      throw error;
    }
    const { data: pool, error: poolError } = await admin.from('pools')
      .select('total_seats').eq('id', poolId).single();
    if (poolError) throw poolError;
    return res.status(200).json({ success: true, seats_created: Number(data || 0), total_seats: pool.total_seats });
  } catch (error) {
    console.error('Regular pool inventory provisioning failed:', error);
    return res.status(503).json({ error: 'Pool seat inventory is unavailable' });
  }
}
