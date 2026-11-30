import { getSupabaseAdmin, getAuthenticatedUser } from '../../../../lib/server/paymentSecurity';

async function isAdmin(admin, userId) {
  const { data: profile, error } = await admin.from('profiles')
    .select('user_type,role').eq('id', userId).maybeSingle();
  if (error) throw error;
  if (profile?.user_type === 'admin' || profile?.role === 'admin') return true;
  const { data: record, error: adminError } = await admin.from('admins')
    .select('user_id').eq('user_id', userId).eq('is_active', true).maybeSingle();
  if (adminError) throw adminError;
  return !!record;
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
      return res.status(403).json({ error: 'Platform Admin access required' });
    }

    const { tableName, participantId, approved } = req.body || {};
    const programType = tableName;
    if (!['regular','city','merkato'].includes(programType) ||
        !/^[0-9a-f-]{36}$/i.test(String(participantId || '')) ||
        typeof approved !== 'boolean') {
      return res.status(400).json({ error: 'Invalid verification request' });
    }

    const { data, error } = await admin.rpc('verify_manual_pool_payment', {
      p_program_type: programType,
      p_participant_id: participantId,
      p_admin_id: user.id,
      p_approved: approved
    });
    if (error) {
      const message = String(error.message || '');
      if (/not found/i.test(message)) return res.status(404).json({ error: message });
      if (/already|only pending|reservation mismatch|seat reservation|no reserved seats|cannot be rejected/i.test(message)) {
        return res.status(409).json({ error: message });
      }
      throw error;
    }
    if (!data?.success) return res.status(409).json({ error: data?.error || 'Payment review was not completed' });
    return res.status(200).json(data);
  } catch (error) {
    console.error('Atomic manual payment verification failed:', error);
    return res.status(503).json({ error: 'Payment review service is unavailable. No partial approval was committed.' });
  }
}
