import { getSupabaseAdmin, getAuthenticatedUser } from '../../../../lib/server/paymentSecurity';

async function isAdmin(admin, userId) {
  const { data: profile, error } = await admin.from('profiles').select('user_type,role').eq('id', userId).maybeSingle();
  if (error) throw error;
  if (profile?.user_type === 'admin' || profile?.role === 'admin') return true;
  const { data: record, error: adminError } = await admin.from('admins').select('user_id').eq('user_id', userId).eq('is_active', true).maybeSingle();
  if (adminError) throw adminError;
  return !!record;
}

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in required' });
    const admin = getSupabaseAdmin();
    if (!(await isAdmin(admin, user.id))) return res.status(403).json({ error: 'Platform Admin access required' });
    const type = String(req.query?.type || '');
    const tables = {
      merkato: ['merkato_vip_participants', '*'],
      city: ['city_vip_participants', '*'],
      regular: ['regular_pool_participants', '*, pools!pool_id(prize_name,target_amount)']
    };
    if (!tables[type]) return res.status(400).json({ error: 'Unknown payment category' });
    const [table, selection] = tables[type];
    const { data, error } = await admin.from(table).select(selection).order('created_at', { ascending: false }).limit(1000);
    if (error) throw error;
    return res.status(200).json({ data: data || [] });
  } catch (error) {
    console.error('Admin payment list failed:', error);
    return res.status(503).json({ error: 'Payment review data is unavailable' });
  }
}
