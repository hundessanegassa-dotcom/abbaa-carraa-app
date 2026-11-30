import { getSupabaseAdmin } from '../../../lib/server/paymentSecurity';

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const kind = String(req.query?.kind || 'regular');
  const id = String(req.query?.id || '');
  if (!/^[0-9a-f-]{36}$/i.test(id) && !['city','merkato'].includes(kind)) return res.status(400).json({ error: 'Invalid inventory ID' });
  const tables = {
    regular: { table: 'pool_seats', key: 'pool_id' },
    city: { table: 'city_vip_seats', key: 'pool_id' },
    merkato: { table: 'merkato_vip_seats', key: 'pool_id' },
    shop: { table: 'shop_seats', key: 'shop_id' }
  };
  const config = tables[kind];
  if (!config) return res.status(400).json({ error: 'Unknown inventory type' });
  try {
    const admin = getSupabaseAdmin();
    const { data, error } = await admin.from(config.table).select('seat_number,status')
      .eq(config.key, id).order('seat_number', { ascending: true }).limit(25000);
    if (error) throw error;
    res.setHeader('Cache-Control', 'public, s-maxage=5, stale-while-revalidate=15');
    return res.status(200).json({ seats: data || [] });
  } catch (error) {
    console.error('Seat inventory lookup failed:', error);
    return res.status(503).json({ error: 'Seat inventory is not available' });
  }
}
