import { getSupabaseAdmin, getAuthenticatedUser } from '../../../../lib/server/paymentSecurity';

async function isAdmin(admin, userId) {
  const { data: profile, error } = await admin.from('profiles').select('role,user_type').eq('id', userId).maybeSingle();
  if (error) throw error;
  if (profile?.role === 'admin' || profile?.user_type === 'admin') return true;
  const { data: record, error: adminError } = await admin.from('admins').select('user_id').eq('user_id', userId).eq('is_active', true).maybeSingle();
  if (adminError) throw adminError;
  return !!record;
}

export default async function handler(req, res) {
  if (!['GET','POST'].includes(req.method)) return res.status(405).json({ error: 'Method not allowed' });
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in required' });
    const admin = getSupabaseAdmin();
    if (!(await isAdmin(admin, user.id))) return res.status(403).json({ error: 'Platform Admin access required' });
    if (req.method === 'GET') return res.status(200).json({ isAdmin: true });

    const { programType, poolId, cityId, poolType, periodStart } = req.body || {};
    let rpcName;
    let rpcArgs;
    if (programType === 'regular') {
      if (!/^[0-9a-f-]{36}$/i.test(String(poolId || ''))) return res.status(400).json({ error: 'A valid pool ID is required' });
      rpcName = 'execute_pool_draw';
      rpcArgs = { p_pool_id: poolId };
    } else if (programType === 'city') {
      if (!cityId || !['daily','weekly','monthly'].includes(poolType)) return res.status(400).json({ error: 'City and draw period are required' });
      rpcName = 'execute_city_vip_draw';
      rpcArgs = { p_city_id: String(cityId), p_pool_type: poolType, p_period_start: periodStart || new Date().toISOString().slice(0,10) };
    } else if (programType === 'merkato') {
      if (!/^[0-9a-f-]{36}$/i.test(String(poolId || ''))) return res.status(400).json({ error: 'A valid Merkato pool ID is required' });
      rpcName = 'execute_merkato_vip_draw';
      rpcArgs = { p_pool_id: poolId };
    } else if (programType === 'shop') {
      if (!/^[0-9a-f-]{36}$/i.test(String(poolId || ''))) return res.status(400).json({ error: 'A valid shop ID is required' });
      rpcName = 'execute_shop_draw';
      rpcArgs = { p_shop_id: poolId };
    } else {
      return res.status(400).json({ error: 'Unsupported draw program' });
    }

    const { data, error } = await admin.rpc(rpcName, rpcArgs);
    if (error) throw error;
    if (!data?.success) return res.status(409).json({ error: data?.error || 'Draw was not completed' });
    const winnerIds = programType === 'regular' ? (data.winner_ids || []) : (data.winners || []).map(w => w.user_id);
    const { data: profiles } = winnerIds.length
      ? await admin.from('profiles').select('id,full_name,email').in('id', winnerIds)
      : { data: [] };
    const profileMap = new Map((profiles || []).map(p => [p.id, p]));
    const winners = programType === 'regular'
      ? (await admin.from('pool_winners').select('*').eq('pool_id', poolId).order('winner_rank')).data || []
      : (data.winners || []);
    const enrichedWinners = winners.map(w => ({ ...w, ...(profileMap.get(w.user_id) || {}) }));
    return res.status(200).json({ success: true, result: { ...data, winners: enrichedWinners } });
  } catch (error) {
    console.error('Secure draw execution failed:', error);
    return res.status(409).json({ error: error.message || 'Draw could not be completed' });
  }
}
