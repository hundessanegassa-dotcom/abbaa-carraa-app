import { getSupabaseAdmin } from '../../../lib/server/paymentSecurity';
export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const admin = getSupabaseAdmin();
    const [configs, pools] = await Promise.all([
      admin.from('city_vip_config').select('*').eq('is_active', true).order('created_at', { ascending: false }),
      admin.from('pools').select('*').eq('category', 'city_vip').eq('status', 'active').or('lifecycle_status.is.null,lifecycle_status.in.(active,paused,completed,funded)').order('created_at', { ascending: false })
    ]);
    if (configs.error) throw configs.error;
    if (pools.error) throw pools.error;
    res.setHeader('Cache-Control', 'public, s-maxage=15, stale-while-revalidate=30');
    return res.status(200).json({ configs: configs.data || [], pools: pools.data || [] });
  } catch (error) {
    console.error('City VIP public data failed:', error);
    return res.status(503).json({ error: 'City VIP programs are temporarily unavailable' });
  }
}
