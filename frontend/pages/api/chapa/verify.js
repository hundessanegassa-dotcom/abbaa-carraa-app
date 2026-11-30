import { getSupabaseAdmin, getAuthenticatedUser, verifyChapaTransaction, finalizeVerifiedPayment } from '../../../lib/server/paymentSecurity';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Please sign in to verify your payment' });
    const txRef = String(req.body?.tx_ref || '');
    if (!/^PH-[0-9a-f-]{36}$/i.test(txRef)) return res.status(400).json({ error: 'Invalid transaction reference' });

    const admin = getSupabaseAdmin();
    const { data: transaction, error } = await admin.from('payment_transactions')
      .select('tx_ref,user_id,status,amount,currency,contribution_id')
      .eq('tx_ref', txRef).maybeSingle();
    if (error) throw error;
    if (!transaction || transaction.user_id !== user.id) return res.status(404).json({ error: 'Payment transaction not found' });
    if (transaction.status === 'completed') {
      return res.status(200).json({ success: true, already_finalized: true, contribution_id: transaction.contribution_id });
    }

    const providerData = await verifyChapaTransaction(txRef);
    if (String(providerData.status).toLowerCase() !== 'success') {
      return res.status(409).json({ success: false, message: 'Chapa has not confirmed this payment yet' });
    }
    const result = await finalizeVerifiedPayment(admin, txRef, providerData);
    return res.status(200).json({ success: true, message: 'Payment verified', ...result });
  } catch (error) {
    console.error('Chapa verification failed:', error);
    return res.status(error.status || 500).json({ success: false, error: error.message || 'Payment verification failed' });
  }
}
