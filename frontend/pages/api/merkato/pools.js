import { getSupabaseAdmin } from '../../../lib/server/paymentSecurity';
export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const admin = getSupabaseAdmin();
    const [configured, legacy] = await Promise.all([
      admin.from('merkato_vip_pools').select('*').eq('status', 'active').order('created_at', { ascending: false }),
      admin.from('pools').select('*').eq('category', 'merkato_vip').eq('status', 'active').or('lifecycle_status.is.null,lifecycle_status.in.(active,paused,completed,funded)').order('created_at', { ascending: false })
    ]);
    if (configured.error) throw configured.error;
    if (legacy.error) throw legacy.error;
    const latestByTier = new Map();
    for (const pool of configured.data || []) {
      if (!latestByTier.has(pool.tier)) latestByTier.set(pool.tier, pool);
    }
    res.setHeader('Cache-Control', 'public, s-maxage=15, stale-while-revalidate=30');
    return res.status(200).json({
      configured: Array.from(latestByTier.values()),
      legacy: legacy.data || []
    });
  } catch (error) {
    console.error('Merkato VIP public data failed:', error);
    return res.status(503).json({ error: 'Merkato VIP programs are temporarily unavailable' });
  }
}
