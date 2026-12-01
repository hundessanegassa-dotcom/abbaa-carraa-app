import { getSupabaseAdmin, getAuthenticatedUser } from '../../../lib/server/paymentSecurity';

const allowedTiers = new Set(['silver', 'gold', 'platinum', 'diamond', 'royal']);

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Please sign in to reserve City VIP seats' });

    const city = String(req.body?.city || '').trim();
    const tier = String(req.body?.tier || '');
    const seatNumbers = req.body?.seatNumbers;

    if (city.length < 2 || city.length > 100 || !allowedTiers.has(tier) ||
        !Array.isArray(seatNumbers) || seatNumbers.length < 1 || seatNumbers.length > 5 ||
        seatNumbers.some(n => !Number.isInteger(n) || n < 1) ||
        new Set(seatNumbers).size !== seatNumbers.length) {
      return res.status(400).json({ error: 'Choose a valid City VIP tier and 1–5 unique seats' });
    }

    const admin = getSupabaseAdmin();
    const { data, error } = await admin.rpc('reserve_city_vip_seats', {
      p_city: city,
      p_tier: tier,
      p_user_id: user.id,
      p_seat_numbers: seatNumbers
    });

    if (error) {
      const message = String(error.message || '');
      if (/not available|invalid City VIP|unique positive|between 1 and 5|not configured/i.test(message)) {
        return res.status(409).json({ error: message });
      }
      throw error;
    }
    if (!data?.success || !data.participant_id) {
      return res.status(409).json({ error: data?.error || 'City VIP seat reservation failed' });
    }

    const { data: participant, error: participantError } = await admin
      .from('city_vip_participants')
      .select('*')
      .eq('id', data.participant_id)
      .eq('user_id', user.id)
      .single();
    if (participantError) throw participantError;

    return res.status(200).json({ ...data, participant });
  } catch (error) {
    console.error('City VIP seat reservation failed:', error);
    return res.status(503).json({ error: 'City VIP reservation service is unavailable' });
  }
}
