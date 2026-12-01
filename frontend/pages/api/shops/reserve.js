import { getSupabaseAdmin, getAuthenticatedUser } from '../../../lib/server/paymentSecurity';

export default async function handler(req, res) {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'Method not allowed' }); }
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in required' });
    const shopId = String(req.body?.shopId || '');
    const seatNumbers = req.body?.seatNumbers;
    if (!/^[0-9a-f-]{36}$/i.test(shopId) || !Array.isArray(seatNumbers) ||
        seatNumbers.length < 1 || seatNumbers.length > 50 ||
        seatNumbers.some(n => !Number.isInteger(n) || n < 1) ||
        new Set(seatNumbers).size !== seatNumbers.length) {
      return res.status(400).json({ error: 'Choose 1–50 unique valid seats' });
    }
    const admin = getSupabaseAdmin();
    const { data, error } = await admin.rpc('reserve_shop_seats', {
      p_shop_id: shopId, p_user_id: user.id, p_seat_numbers: seatNumbers
    });
    if (error) return res.status(409).json({ error: error.message || 'Seat reservation failed' });
    if (!data?.success || !Array.isArray(data.ticket_ids) || !data.ticket_ids.length) {
      return res.status(409).json({ error: data?.error || 'Seat reservation failed' });
    }
    return res.status(200).json(data);
  } catch (error) {
    console.error('Shop seat reservation failed:', error);
    return res.status(503).json({ error: 'Shop seat reservation is unavailable' });
  }
}