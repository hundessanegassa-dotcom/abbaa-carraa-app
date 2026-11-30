import { getSupabaseAdmin, getAuthenticatedUser } from '../../../lib/server/paymentSecurity';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Please sign in to reserve City VIP seats' });
    const cityId = String(req.body?.cityId || '').toLowerCase();
    const poolType = String(req.body?.poolType || '');
    const seatNumbers = req.body?.seatNumbers;
    if (!/^[a-z0-9-]{2,80}$/.test(cityId) ||
        !['daily','weekly','monthly'].includes(poolType) ||
        !Array.isArray(seatNumbers) || seatNumbers.length < 1 ||
        seatNumbers.length > 50 || seatNumbers.some(n => !Number.isInteger(n) || n < 1)) {
      return res.status(400).json({ error: 'Choose a valid city, pool period and 1–50 seats' });
    }
    const admin = getSupabaseAdmin();
    const { data, error } = await admin.rpc('reserve_city_vip_seats', {
      p_city_id: cityId,
      p_pool_type: poolType,
      p_user_id: user.id,
      p_seat_numbers: seatNumbers
    });
    if (error) {
      const message = String(error.message || '');
      if (/not active|not available|no longer available|unique positive|invalid City VIP/i.test(message)) {
        return res.status(409).json({ error: message });
      }
      throw error;
    }
    if (!data?.success) return res.status(409).json({ error: data?.error || 'Seat reservation failed' });
    return res.status(200).json(data);
  } catch (error) {
    console.error('City VIP reservation failed:', error);
    return res.status(503).json({ error: 'City VIP reservation service is unavailable' });
  }
}
