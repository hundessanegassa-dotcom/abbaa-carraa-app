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
    if (transaction.status !== 'completed') {
      const providerData = await verifyChapaTransaction(txRef);
      if (String(providerData.status).toLowerCase() !== 'success') {
        return res.status(409).json({ success: false, message: 'Chapa has not confirmed this payment yet' });
      }
      const result = await finalizeVerifiedPayment(admin, txRef, providerData);
      if (!result?.success) throw new Error('Payment could not be finalized');
    }

    const { data: contribution, error: contributionError } = await admin.from('contributions')
      .select('id,user_id,pool_id,amount,status,ticket_number,verified_at')
      .eq('tx_ref', txRef).eq('user_id', user.id).single();
    if (contributionError) throw contributionError;
    const { data: pool, error: poolError } = await admin.from('pools')
      .select('id,name,prize_name,target_amount,contribution_amount,total_seats')
      .eq('id', contribution.pool_id).single();
    if (poolError) throw poolError;
    return res.status(200).json({ success: true, message: 'Payment verified', contribution, pool });


  } catch (error) {
    console.error('Chapa verification failed:', error);
    return res.status(error.status || 500).json({ success: false, error: error.message || 'Payment verification failed' });
  }
}
