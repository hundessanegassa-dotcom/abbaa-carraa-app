import { getSupabaseAdmin, getAuthenticatedUser } from '../../../../lib/server/paymentSecurity';

async function isAdmin(admin, userId) {
  const { data: record, error: adminError } = await admin.from('admins')
    .select('user_id').eq('user_id', userId).eq('is_active', true).maybeSingle();
  if (adminError) throw adminError;
  if (record) return true;
  const { data: profile, error } = await admin.from('profiles')
    .select('role').eq('id', userId).maybeSingle();
  if (error) throw error;
  return profile?.role === 'admin';
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in required' });

    const admin = getSupabaseAdmin();
    if (!(await isAdmin(admin, user.id))) {
      return res.status(403).json({ error: 'Administrator access required' });
    }

    const transferId = String(req.body?.transferId || '');
    const approved = req.body?.approved;
    if (!/^[0-9a-f-]{36}$/i.test(transferId) || typeof approved !== 'boolean') {
      return res.status(400).json({ error: 'Invalid bank transfer review request' });
    }

    const { data, error } = await admin.rpc('verify_manual_bank_transfer', {
      p_transfer_id: transferId,
      p_admin_id: user.id,
      p_approved: approved
    });

    if (error) {
      const message = String(error.message || '');
      if (/not found/i.test(message)) return res.status(404).json({ error: message });
      if (/pending|available|seat|reservation/i.test(message)) return res.status(409).json({ error: message });
      throw error;
    }
    if (!data?.success) return res.status(409).json({ error: data?.error || 'Bank transfer review failed' });
    return res.status(200).json(data);
  } catch (error) {
    console.error('Atomic bank transfer verification failed:', error);
    return res.status(503).json({ error: 'Bank transfer review service is unavailable. No partial approval was committed.' });
  }
}
