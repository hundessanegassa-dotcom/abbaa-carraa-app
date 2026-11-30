import { getSupabaseAdmin, getAuthenticatedUser } from '../../../../lib/server/paymentSecurity';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Please sign in to reserve seats' });
    const poolId = String(req.body?.poolId || '');
    const seatNumbers = req.body?.seatNumbers;
    if (!/^[0-9a-f-]{36}$/i.test(poolId) || !Array.isArray(seatNumbers) ||
        seatNumbers.length < 1 || seatNumbers.length > 50 ||
        seatNumbers.some(n => !Number.isInteger(n) || n < 1)) {
      return res.status(400).json({ error: 'Choose between 1 and 50 valid seats' });
    }
    const admin = getSupabaseAdmin();
    const { data, error } = await admin.rpc('reserve_regular_pool_seats', {
      p_pool_id: poolId,
      p_user_id: user.id,
      p_seat_numbers: seatNumbers
    });
    if (error) {
      const message = String(error.message || '');
      if (/not open|not available|choose between|unique positive|not configured/i.test(message)) {
        return res.status(409).json({ error: message });
      }
      throw error;
    }
    if (!data?.success) return res.status(409).json({ error: data?.error || 'Seat reservation failed' });
    return res.status(200).json(data);
  } catch (error) {
    console.error('Regular pool seat reservation failed:', error);
    return res.status(503).json({ error: 'Seat reservation service is unavailable' });
  }
}
