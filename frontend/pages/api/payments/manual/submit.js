import { getSupabaseAdmin, getAuthenticatedUser } from '../../../../lib/server/paymentSecurity';

const allowedPrograms = new Set(['regular', 'city', 'merkato']);

function validProofPath(programType, userId, participantId, proofPath) {
  if (typeof proofPath !== 'string' || proofPath.length > 500 ||
      proofPath.startsWith('/') || proofPath.includes('..') ||
      proofPath.includes('\\')) return false;
  if (programType === 'regular') return proofPath.startsWith(userId + '/');
  if (programType === 'city') return proofPath.startsWith('city-payments/' + userId + '/');
  return proofPath.startsWith(userId + '/') ||
    proofPath.startsWith('merkato-payments/' + participantId + '/') ||
    proofPath.startsWith('bank-transfers/' + userId + '_');
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Please sign in to submit payment proof' });
    const { programType, participantId, paymentMethod, reference, proofPath } = req.body || {};
    if (!allowedPrograms.has(programType) ||
        !/^[0-9a-f-]{36}$/i.test(String(participantId || '')) ||
        !['telebirr', 'bank_transfer'].includes(paymentMethod) ||
        (reference != null && (typeof reference !== 'string' || reference.length > 120)) ||
        !validProofPath(programType, user.id, participantId, proofPath)) {
      return res.status(400).json({ error: 'Invalid payment proof submission' });
    }

    const admin = getSupabaseAdmin();
    const parts = proofPath.split('/');
    const fileName = parts.pop();
    const folder = parts.join('/');
    const { data: objects, error: storageError } = await admin.storage
      .from('payment-proofs')
      .list(folder, { search: fileName, limit: 10 });
    if (storageError) throw storageError;
    if (!(objects || []).some(item => item.name === fileName)) {
      return res.status(400).json({ error: 'Payment screenshot was not found in your upload' });
    }

    const { data: publicData } = admin.storage.from('payment-proofs').getPublicUrl(proofPath);
    const { data, error } = await admin.rpc('submit_manual_pool_payment_proof', {
      p_program_type: programType,
      p_participant_id: participantId,
      p_user_id: user.id,
      p_payment_method: paymentMethod,
      p_reference: reference || null,
      p_proof_url: publicData.publicUrl
    });
    if (error) {
      const message = String(error.message || '');
      if (/not found for this account|only a pending|seat reservation mismatch|no reserved seats|choose TeleBirr/i.test(message)) {
        return res.status(409).json({ error: message });
      }
      throw error;
    }
    if (!data?.success) return res.status(409).json({ error: data?.error || 'Payment proof could not be submitted' });
    return res.status(200).json({ success: true, payment_status: 'pending_verification' });
  } catch (error) {
    console.error('Manual payment proof submission failed:', error);
    return res.status(503).json({ error: 'Payment proof service is unavailable. Please try again or contact support.' });
  }
}
