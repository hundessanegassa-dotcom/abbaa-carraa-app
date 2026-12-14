import { getSupabaseAdmin, getAuthenticatedUser } from '../../../lib/server/paymentSecurity';

function getPeriodStart(poolType) {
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
    if (!user) return res.status(401).json({ error: 'Please sign in to load City VIP seats' });
    const cityId = String(req.body?.cityId || '').toLowerCase();
    const poolType = String(req.body?.poolType || '');
    if (!/^[a-z0-9-]{2,80}$/.test(cityId) || !['daily','weekly','monthly'].includes(poolType)) {
      return res.status(400).json({ error: 'Invalid City VIP inventory request' });
    }
    const admin = getSupabaseAdmin();
    const currentPeriodStart = getPeriodStart(poolType);
    const requestedPeriodStart = String(req.body?.periodStart || currentPeriodStart);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(requestedPeriodStart) || requestedPeriodStart !== currentPeriodStart) {
      return res.status(409).json({ error: 'This City VIP QR is for an earlier period. Please open the current pool.' });
    }
    const periodStart = requestedPeriodStart;
    const { data, error } = await admin.rpc('ensure_city_vip_seat_inventory', {
      p_city_id: cityId,
      p_pool_type: poolType,
      p_period_start: periodStart
    });
    if (error) {
      const message = String(error.message || '');
      if (/not active|disabled|invalid seat count|invalid City VIP/i.test(message)) {
        return res.status(409).json({ error: message });
      }
      throw error;
    }
    const { data: config, error: configError } = await admin.from('city_vip_config')
      .select('total_seats,daily_entry,weekly_entry,monthly_entry,daily_prize,weekly_prize,monthly_prize')
      .eq('city_id', cityId).single();
    if (configError) throw configError;
    const totalSeats = config.total_seats;
    const entryFee = poolType === 'daily' ? config.daily_entry : poolType === 'weekly' ? config.weekly_entry : config.monthly_entry;
    const prize = poolType === 'daily' ? config.daily_prize : poolType === 'weekly' ? config.weekly_prize : config.monthly_prize;
    const { data: chatRoom, error: chatRoomError } = await admin
      .from('city_vip_chat_rooms')
      .upsert({ city_id: cityId, pool_type: poolType, period_start: periodStart }, { onConflict: 'city_id,pool_type,period_start' })
      .select('chat_pool_id')
      .single();
    if (chatRoomError) throw chatRoomError;
    const { error: roomError } = await admin.from('chat_rooms')
      .upsert({ pool_id: chatRoom.chat_pool_id, is_active: true }, { onConflict: 'pool_id' });
    if (roomError) throw roomError;
    return res.status(200).json({
      success: true,
      seats_created: Number(data || 0),
      total_seats: totalSeats,
      period_start: periodStart,
      seat_pool_id: 'city_' + cityId + '_' + poolType + '_' + periodStart,
      chat_pool_id: chatRoom.chat_pool_id,
      entry_fee: entryFee,
      prize
    });
  } catch (error) {
    console.error('City VIP inventory provisioning failed:', error);
    return res.status(503).json({ error: 'City VIP seat inventory is unavailable' });
  }
}
