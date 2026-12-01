import { getSupabaseAdmin, getAuthenticatedUser } from '../../../../lib/server/paymentSecurity';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Please sign in again' });
    const withdrawalId = String(req.body?.withdrawalId || '');
    const approved = req.body?.approved;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(withdrawalId) ||
        typeof approved !== 'boolean') {
      return res.status(400).json({ error: 'Invalid withdrawal decision' });
    }

    const admin = getSupabaseAdmin();
    const { data: adminRecord, error: adminError } = await admin
      .from('admins').select('user_id').eq('user_id', user.id).eq('is_active', true).maybeSingle();
    if (adminError) throw adminError;
    if (!adminRecord) return res.status(403).json({ error: 'Administrator access required' });

    const { data, error } = await admin.rpc('process_agent_withdrawal', {
      p_withdrawal_id: withdrawalId,
      p_admin_id: user.id,
      p_approved: approved
    });
    if (error) {
      const message = String(error.message || '');
      if (/no longer pending|administrator authorization|required/i.test(message)) {
        return res.status(409).json({ error: message });
      }
      throw error;
    }
    return res.status(200).json(data);
  } catch (error) {
    console.error('Admin withdrawal processing failed:', error);
    return res.status(503).json({ error: 'Withdrawal could not be processed' });
  }
}
