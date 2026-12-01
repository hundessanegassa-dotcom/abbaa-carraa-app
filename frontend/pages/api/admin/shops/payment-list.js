import { getSupabaseAdmin, getAuthenticatedUser } from '../../../../lib/server/paymentSecurity';

async function isAdmin(admin, userId) {
  const { data, error } = await admin.from('admins').select('user_id')
    .eq('user_id', userId).eq('is_active', true).maybeSingle();
  if (error) throw error;
  return !!data;
}

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in required' });
    const admin = getSupabaseAdmin();
    if (!(await isAdmin(admin, user.id))) return res.status(403).json({ error: 'Platform Admin access required' });

    const { data: tickets, error } = await admin.from('shop_tickets')
      .select('id,shop_id,user_id,ticket_number,seat_number,contribution_amount,base_amount,commission_amount,payment_method,payment_proof_path,payment_submitted_at')
      .eq('payment_status', 'pending')
      .eq('status', 'pending_payment')
      .order('payment_submitted_at', { ascending: true });
    if (error) throw error;

    const groups = new Map();
    for (const ticket of tickets || []) {
      const path = ticket.payment_proof_path || '';
      if (!path.startsWith(ticket.user_id + '/shop-payments/' + ticket.shop_id + '/') ||
          path.length > 500 || path.includes('..') || path.includes(String.fromCharCode(92))) continue;
      const key = [ticket.shop_id,ticket.user_id,path,ticket.payment_submitted_at].join('|');
      if (!groups.has(key)) groups.set(key, {
        shop_id: ticket.shop_id, user_id: ticket.user_id, payment_proof_path: path,
        payment_submitted_at: ticket.payment_submitted_at, payment_method: ticket.payment_method,
        ticket_ids: [], ticket_numbers: [], seat_numbers: [], amount: 0
      });
      const group = groups.get(key);
      group.ticket_ids.push(ticket.id);
      group.ticket_numbers.push(ticket.ticket_number);
      group.seat_numbers.push(ticket.seat_number);
      group.amount += Number(ticket.contribution_amount || 0);
    }

    const rows = [...groups.values()];
    const shopIds = [...new Set(rows.map(row => row.shop_id))];
    const userIds = [...new Set(rows.map(row => row.user_id))];
    const [{ data: shops, error: shopError }, { data: profiles, error: profileError }] = await Promise.all([
      shopIds.length ? admin.from('shops').select('id,shop_name,shop_username').in('id', shopIds) : { data: [], error: null },
      userIds.length ? admin.from('profiles').select('id,full_name,email').in('id', userIds) : { data: [], error: null }
    ]);
    if (shopError) throw shopError;
    if (profileError) throw profileError;
    const shopMap = new Map((shops || []).map(item => [item.id,item]));
    const profileMap = new Map((profiles || []).map(item => [item.id,item]));

    const enriched = await Promise.all(rows.map(async row => {
      const { data: signed, error: signError } = await admin.storage
        .from('payment-proofs').createSignedUrl(row.payment_proof_path, 300);
      return {
        ...row,
        shop: shopMap.get(row.shop_id) || null,
        participant: profileMap.get(row.user_id) || null,
        proof_url: signError ? null : signed?.signedUrl || null
      };
    }));
    return res.status(200).json({ rows: enriched });
  } catch (error) {
    console.error('Shop payment review list failed:', error);
    return res.status(503).json({ error: 'Shop payment review is unavailable' });
  }
}
