import { getSupabaseAdmin, getAuthenticatedUser } from '../../../lib/server/paymentSecurity';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Please sign in to reserve Merkato VIP seats' });
    const poolType = String(req.body?.poolType || '');
    const seatNumbers = req.body?.seatNumbers;
    if (!['daily','weekly','monthly'].includes(poolType) ||
        !Array.isArray(seatNumbers) || seatNumbers.length < 1 ||
        seatNumbers.length > 50 || seatNumbers.some(n => !Number.isInteger(n) || n < 1)) {
      return res.status(400).json({ error: 'Choose a valid Merkato period and 1–50 seats' });
    }
    const admin = getSupabaseAdmin();
    const { data, error } = await admin.rpc('reserve_merkato_vip_seats', {
      p_pool_type: poolType,
      p_user_id: user.id,
      p_seat_numbers: seatNumbers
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
