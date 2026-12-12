import { getSupabaseAdmin, getAuthenticatedUser } from '../../../lib/server/paymentSecurity';

function getCurrentPeriodStart(poolType) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Addis_Ababa',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  const date = new Date(Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day)));
  if (poolType === 'weekly') {
    const daysSinceMonday = (date.getUTCDay() + 6) % 7;
    date.setUTCDate(date.getUTCDate() - daysSinceMonday);
  } else if (poolType === 'monthly') {
    date.setUTCDate(1);
  }
  return date.toISOString().slice(0, 10);
}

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
    const periodStart = String(req.body?.periodStart || '');
    const seatNumbers = req.body?.seatNumbers;
    const partnerPoolId = req.body?.partnerPoolId ? String(req.body.partnerPoolId) : null;
    if (partnerPoolId && !/^[0-9a-f-]{36}$/i.test(partnerPoolId)) return res.status(400).json({ error: 'Invalid partner pool reference' });

    if (!/^[a-z0-9-]{2,80}$/.test(cityId) ||
        !['daily', 'weekly', 'monthly'].includes(poolType) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(periodStart) ||
        !Array.isArray(seatNumbers) || seatNumbers.length < 1 || seatNumbers.length > 50 ||
        seatNumbers.some(n => !Number.isInteger(n) || n < 1) ||
        new Set(seatNumbers).size !== seatNumbers.length) {
      return res.status(400).json({ error: 'Choose a valid City VIP pool and 1–50 unique seats' });
    }

    const expectedPeriodStart = getCurrentPeriodStart(poolType);
    if (periodStart !== expectedPeriodStart) {
      return res.status(409).json({ error: 'This City VIP period has changed. Reload the seats and try again.' });
    }

    const admin = getSupabaseAdmin();
    const { data, error } = await admin.rpc('reserve_city_vip_seats', {
      p_city_id: cityId,
      p_pool_type: poolType,
      p_period_start: periodStart,
      p_user_id: user.id,
      p_seat_numbers: seatNumbers,
      p_partner_pool_id: partnerPoolId
    });

    if (error) {
      const message = String(error.message || '');
      if (/not available|invalid City VIP|unique positive|between 1 and 50|not active|disabled|not configured/i.test(message)) {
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
