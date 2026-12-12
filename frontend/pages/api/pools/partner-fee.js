import { getSupabaseAdmin, getAuthenticatedUser } from '../../../lib/server/paymentSecurity';

export default async function handler(req, res) {
  if (!['GET', 'POST'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in required' });
    const admin = getSupabaseAdmin();
    if (req.method === 'GET') {
      const { data, error } = await admin.from('partner_pool_approval_requests')
        .select('id,pool_id,creator_role,approved_collection_target,platform_fee_amount,fee_trigger_amount,verified_collection,fee_status,fee_due_at,fee_proof_url')
        .eq('creator_user_id', user.id).eq('status', 'approved')
        .in('fee_status', ['due', 'pending', 'paid']).order('created_at', { ascending: false });
      if (error) throw error;
      return res.status(200).json({ fees: data || [] });
    }
    const requestId = String(req.body?.requestId || '');
    const proofPath = String(req.body?.proofPath || '').trim();
    if (!/^[0-9a-f-]{36}$/i.test(requestId) || !new RegExp('^' + user.id + '/partner-fees/[A-Za-z0-9._-]+
    const { data, error } = await admin.rpc('submit_partner_pool_fee_payment', {
      p_request_id: requestId, p_creator_user_id: user.id, p_proof_url: proofPath
    });
    if (error) {
      const message = String(error.message || 'Fee submission failed');
      if (/not found|already been paid|no Platform Fee|not payable/i.test(message)) {
        return res.status(409).json({ error: message });
      }
      throw error;
    }
    return res.status(200).json(data);
  } catch (error) {
    console.error('Partner fee submission failed:', error);
    return res.status(503).json({ error: error.message || 'Platform Fee submission unavailable' });
  }
}
).test(proofPath)) {
      return res.status(400).json({ error: 'Upload a valid payment screenshot before submitting proof' });
    }
    const { data, error } = await admin.rpc('submit_partner_pool_fee_payment', {
      p_request_id: requestId, p_creator_user_id: user.id, p_proof_url: proofUrl
    });
    if (error) {
      const message = String(error.message || 'Fee submission failed');
      if (/not found|already been paid|no Platform Fee|not payable/i.test(message)) {
        return res.status(409).json({ error: message });
      }
      throw error;
    }
    return res.status(200).json(data);
  } catch (error) {
    console.error('Partner fee submission failed:', error);
    return res.status(503).json({ error: error.message || 'Platform Fee submission unavailable' });
  }
}
