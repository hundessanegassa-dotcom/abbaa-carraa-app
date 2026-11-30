import { getSupabaseAdmin, verifyChapaTransaction, finalizeVerifiedPayment } from '../../../lib/server/paymentSecurity';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const txRef = String(req.body?.tx_ref || '');
  if (!/^PHS?-[0-9a-f-]{36}$/i.test(txRef)) return res.status(400).json({ error: 'Invalid transaction reference' });

  try {
    const admin = getSupabaseAdmin();
    const table = txRef.startsWith('PHS-') ? 'shop_payment_transactions' : 'payment_transactions';
    const { data: transaction, error } = await admin.from(table).select('tx_ref,status').eq('tx_ref', txRef).maybeSingle();
    if (error) throw error;
    if (!transaction) return res.status(404).json({ error: 'Unknown transaction' });
    if (transaction.status === 'completed') return res.status(200).json({ status: 'already_finalized' });

    // Callback fields are not trusted. Verify the transaction directly with Chapa.
    const providerData = await verifyChapaTransaction(txRef);
    if (String(providerData.status).toLowerCase() !== 'success') {
      return res.status(200).json({ status: 'awaiting_provider_confirmation' });
    }
    const finalized = await finalizeVerifiedPayment(admin, txRef, providerData);
    if (!finalized?.success) return res.status(400).json({ status: 'payment_mismatch' });
    return res.status(200).json({ status: 'success' });
  } catch (error) {
    console.error('Chapa callback verification failed:', error);
    return res.status(500).json({ status: 'verification_error' });
  }
}
