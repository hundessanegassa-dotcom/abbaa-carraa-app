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
    if (!['daily', 'weekly', 'monthly'].includes(poolType)) {
      return res.status(400).json({ error: 'Invalid Merkato VIP period' });
    }

    const admin = getSupabaseAdmin();
    const { data: pool, error: poolError } = await admin
      .from('merkato_vip_pools')
      .select('id,tier,name,contribution_amount,prize_amount,total_seats,winner_count,status')
      .eq('tier', poolType)
      .eq('status', 'active')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (poolError) throw poolError;
    if (!pool) return res.status(409).json({ error: 'Merkato pool is not configured or active' });

    const { data: created, error: inventoryError } = await admin.rpc('ensure_merkato_vip_seat_inventory', {
      p_pool_id: pool.id
    });
    if (inventoryError) {
      const message = String(inventoryError.message || '');
      if (/not configured|invalid seat count|invalid Merkato/i.test(message)) {
        return res.status(409).json({ error: message });
      }
      throw inventoryError;
    }

    const seatPoolId = 'merkato_' + pool.tier + '_' + pool.id;
    return res.status(200).json({
      success: true,
      seats_created: Number(created || 0),
      pool: {
        id: pool.id,
        seat_pool_id: seatPoolId,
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
