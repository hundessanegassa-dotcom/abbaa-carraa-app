import { getSupabaseAdmin, getAuthenticatedUser } from '../../../lib/server/paymentSecurity';

async function isAdmin(admin, userId) {
  const { data: profile, error } = await admin.from('profiles').select('user_type,role').eq('id', userId).maybeSingle();
  if (error) throw error;
  if (profile?.user_type === 'admin' || profile?.role === 'admin') return true;
  const { data: record, error: adminError } = await admin.from('admins').select('user_id').eq('user_id', userId).eq('is_active', true).maybeSingle();
  if (adminError) throw adminError;
  return !!record;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in required' });
    const poolId = String(req.body?.poolId || '');
    const featured = typeof req.body?.featured === 'boolean' ? req.body.featured : req.body?.isFeatured;
    const featureNote = String(req.body?.featureNote || '').slice(0,500);
    if (!/^[0-9a-f-]{36}$/i.test(poolId) || typeof featured !== 'boolean') return res.status(400).json({ error: 'Invalid feature request' });

    const admin = getSupabaseAdmin();
    const { data: pool, error: poolError } = await admin.from('pools').select('id,created_by').eq('id', poolId).maybeSingle();
    if (poolError) throw poolError;
    if (!pool) return res.status(404).json({ error: 'Pool not found' });
    const allowed = pool.created_by === user.id || await isAdmin(admin, user.id);
    if (!allowed) return res.status(403).json({ error: 'Only the pool owner or Platform Admin can manage this recommendation' });

    const { data, error } = await admin.from('pools').update({
      is_featured: featured,
      featured_by: featured ? user.id : null,
      featured_at: featured ? new Date().toISOString() : null,
      feature_note: featured ? featureNote : null
    }).eq('id', poolId).select('id,is_featured,featured_by,featured_at,feature_note').single();
    if (error) throw error;
    return res.status(200).json({ success: true, pool: data });
  } catch (error) {
    console.error('Pool recommendation management failed:', error);
    return res.status(503).json({ error: 'Recommendation management is unavailable' });
  }
}
