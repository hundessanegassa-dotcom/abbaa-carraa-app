import { getSupabaseAdmin, getAuthenticatedUser } from '../../../lib/server/paymentSecurity';

async function requireSuperAdmin(admin, userId) {
  const { data, error } = await admin.from('admins').select('role')
    .eq('user_id', userId).eq('is_active', true).maybeSingle();
  if (error) throw error;
  return data?.role === 'super_admin';
}

export default async function handler(req, res) {
  if (!['GET', 'POST'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in required' });
    const admin = getSupabaseAdmin();
    if (!(await requireSuperAdmin(admin, user.id))) {
      return res.status(403).json({ error: 'Super Admin access required' });
    }
    if (req.method === 'GET') {
      const { data, error } = await admin.from('partner_pool_fee_ledger')
        .select('*, pool:pools(id,name,prize_name,status,created_by), request:partner_pool_approval_requests(creator_role,payout_destination,fee_proof_url,verified_collection)')
        .in('status', ['due', 'pending']).order('updated_at', { ascending: true }).limit(100);
      if (error) throw error;
      const fees = await Promise.all((data || []).map(async item => {
        const proofPath = item.request?.fee_proof_url || item.proof_url;
        if (!proofPath) return item;
        const { data: signed, error: signedError } = await admin.storage.from('payment-proofs').createSignedUrl(proofPath, 3600);
        if (signedError) { console.error('Partner fee proof signing failed:', signedError); return { ...item, request: { ...item.request, fee_proof_url: null } }; }
        return { ...item, request: { ...item.request, fee_proof_url: signed?.signedUrl || null } };
      }));
      return res.status(200).json({ fees });
    }
    const ledgerId = String(req.body?.ledgerId || '');
    const decision = String(req.body?.decision || '');
    const notes = String(req.body?.notes || '').trim();
    if (!/^[0-9a-f-]{36}$/i.test(ledgerId) || !['verify', 'reject'].includes(decision)) {
      return res.status(400).json({ error: 'A valid fee record and decision are required' });
    }
    if (decision === 'reject' && notes.length < 5) {
      return res.status(400).json({ error: 'Provide a reason for rejecting the payment proof' });
    }
    const { data, error } = await admin.rpc('review_partner_pool_fee', {
      p_ledger_id: ledgerId, p_admin_id: user.id, p_decision: decision, p_notes: notes || null
    });
    if (error) {
      const message = String(error.message || 'Fee verification failed');
      if (/not awaiting verification|not found|already paid|reason for rejecting/i.test(message)) {
        return res.status(409).json({ error: message });
      }
      throw error;
    }
    return res.status(200).json(data);
  } catch (error) {
    console.error('Partner fee verification failed:', error);
    return res.status(503).json({ error: error.message || 'Partner fee verification unavailable' });
  }
}
