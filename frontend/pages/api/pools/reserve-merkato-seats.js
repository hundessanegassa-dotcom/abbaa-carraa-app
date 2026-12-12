import { getSupabaseAdmin, getAuthenticatedUser } from '../../../lib/server/paymentSecurity';

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Please sign in to reserve Merkato VIP seats' });

    const poolType = String(req.body?.poolType || '');
    const poolId = String(req.body?.poolId || '');
    const seatNumbers = req.body?.seatNumbers;
    const partnerPoolId = req.body?.partnerPoolId ? String(req.body.partnerPoolId) : null;
    if (partnerPoolId && !uuidPattern.test(partnerPoolId)) return res.status(400).json({ error: 'Invalid partner pool reference' });
    if (!['daily', 'weekly', 'monthly'].includes(poolType) || !uuidPattern.test(poolId) ||
        !Array.isArray(seatNumbers) || seatNumbers.length < 1 ||
        seatNumbers.length > 50 || seatNumbers.some(n => !Number.isInteger(n) || n < 1) ||
        new Set(seatNumbers).size !== seatNumbers.length) {
      return res.status(400).json({ error: 'Choose a valid Merkato pool and 1–50 unique seats' });
    }

    const admin = getSupabaseAdmin();
    const { data, error } = await admin.rpc('reserve_merkato_vip_seats', {
      p_pool_id: poolId,
      p_pool_type: poolType,
      p_user_id: user.id,
      p_seat_numbers: seatNumbers,
      p_partner_pool_id: partnerPoolId
    });
    if (error) {
      const message = String(error.message || '');
      if (/not configured or active|no longer available|unique positive|invalid Merkato/i.test(message)) {
        return res.status(409).json({ error: message });
      }
      throw error;
    }
    if (!data?.success) return res.status(409).json({ error: data?.error || 'Seat reservation failed' });
    return res.status(200).json(data);
  } catch (error) {
    console.error('Merkato VIP reservation failed:', error);
    return res.status(503).json({ error: 'Merkato VIP reservation service is unavailable' });
  }
}
