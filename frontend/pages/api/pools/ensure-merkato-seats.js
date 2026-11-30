import { getSupabaseAdmin, getAuthenticatedUser } from '../../../lib/server/paymentSecurity';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Please sign in to view Merkato VIP seats' });
    const poolType = String(req.body?.poolType || '');
    if (!['daily','weekly','monthly'].includes(poolType)) {
      return res.status(400).json({ error: 'Invalid Merkato VIP period' });
    }
    const admin = getSupabaseAdmin();
    const { data, error } = await admin.rpc('ensure_merkato_vip_seat_inventory', { p_pool_type: poolType });
    if (error) {
      const message = String(error.message || '');
      if (/not configured|invalid seat count|invalid Merkato/i.test(message)) {
        return res.status(409).json({ error: message });
      }
      throw error;
    }
    const { data: pool, error: poolError } = await admin.from('merkato_vip_pools')
      .select('name,contribution_amount,prize_amount,total_seats,winner_count')
      .eq('tier', poolType).eq('status', 'active').single();
    if (poolError) throw poolError;
    return res.status(200).json({
      success: true,
      seats_created: Number(data || 0),
      pool: {
        name: pool.name,
        entry_fee: pool.contribution_amount,
        prize: pool.prize_amount,
        total_seats: pool.total_seats,
        winner_count: pool.winner_count
      }
    });
  } catch (error) {
    console.error('Merkato seat inventory provisioning failed:', error);
    return res.status(503).json({ error: 'Merkato VIP seat inventory is unavailable' });
  }
}
