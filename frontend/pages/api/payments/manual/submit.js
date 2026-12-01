import { getSupabaseAdmin, getAuthenticatedUser } from '../../../../lib/server/paymentSecurity';

const participantTables = {
  regular: 'regular_pool_participants',
  city: 'city_vip_participants',
  merkato: 'merkato_vip_participants'
};

function validProofPath(programType, userId, participantId, proofPath) {
  if (typeof proofPath !== 'string' || proofPath.length > 500 ||
      proofPath.startsWith('/') || proofPath.includes('..') ||
      proofPath.includes('\\')) return false;
  if (programType === 'regular') return proofPath.startsWith(userId + '/');
  if (programType === 'city') return proofPath.startsWith(userId + '/');
  return proofPath.startsWith(userId + '/') ||
    proofPath.startsWith('merkato-payments/' + participantId + '/') ||
    proofPath.startsWith('bank-transfers/' + userId + '_');
}

async function getOwnedParticipant(admin, programType, participantId, userId) {
  const { data, error } = await admin.from(participantTables[programType])
    .select('*').eq('id', participantId).eq('user_id', userId).maybeSingle();
  if (error) throw error;
  return data;
}

export default async function handler(req, res) {
  if (!['GET', 'POST'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Please sign in' });
    const admin = getSupabaseAdmin();

    if (req.method === 'GET') {
      const programType = String(req.query?.programType || '');
      const participantId = String(req.query?.participantId || '');
      if (!participantTables[programType] || !/^[0-9a-f-]{36}$/i.test(participantId)) {
        return res.status(400).json({ error: 'Invalid participant lookup' });
      }
      const participant = await getOwnedParticipant(admin, programType, participantId, user.id);
      if (!participant) return res.status(404).json({ error: 'Participation record not found' });
      if (participant.payment_proof_url) {
        const { data: signed, error: signedError } = await admin.storage
          .from('payment-proofs').createSignedUrl(participant.payment_proof_url, 3600);
        if (signedError) throw signedError;
        participant.payment_proof_url = signed.signedUrl;
      }
      return res.status(200).json({ participant });
    }

    const { programType, participantId, paymentMethod, reference, proofPath } = req.body || {};
    if (!participantTables[programType] ||
        !/^[0-9a-f-]{36}$/i.test(String(participantId || '')) ||
        !['telebirr', 'bank_transfer'].includes(paymentMethod) ||
        (reference != null && (typeof reference !== 'string' || reference.length > 120)) ||
        !validProofPath(programType, user.id, participantId, proofPath)) {
      return res.status(400).json({ error: 'Invalid payment proof submission' });
    }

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

    const { data, error } = await admin.rpc('submit_manual_pool_payment_proof', {
      p_program_type: programType,
      p_participant_id: participantId,
      p_user_id: user.id,
      p_payment_method: paymentMethod,
      p_reference: reference || null,
      p_proof_url: proofPath
    });
    if (error) {
      const message = String(error.message || '');
      if (/not found for this account|only a pending|seat reservation mismatch|seat reservation could not be matched|no reserved seats|choose TeleBirr/i.test(message)) {
        return res.status(409).json({ error: message });
      }
      throw error;
    }
    if (!data?.success) return res.status(409).json({ error: data?.error || 'Payment proof could not be submitted' });
    const participant = await getOwnedParticipant(admin, programType, participantId, user.id);
    if (participant?.payment_proof_url) {
      const { data: signed, error: signedError } = await admin.storage
        .from('payment-proofs').createSignedUrl(participant.payment_proof_url, 3600);
      if (signedError) throw signedError;
      participant.payment_proof_url = signed.signedUrl;
    }
    return res.status(200).json({ success: true, payment_status: 'pending_verification', participant });
  } catch (error) {
    console.error('Manual payment proof request failed:', error);
    return res.status(503).json({ error: 'Payment proof service is unavailable. Please try again or contact support.' });
  }
}
