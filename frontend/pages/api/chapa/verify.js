import { getSupabaseAdmin, getAuthenticatedUser, verifyChapaTransaction, finalizeVerifiedPayment } from '../../../lib/server/paymentSecurity';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Please sign in to verify your payment' });
    const txRef = String(req.body?.tx_ref || '');
    if (!/^PHS?-[0-9a-f-]{36}$/i.test(txRef)) return res.status(400).json({ error: 'Invalid transaction reference' });

    const admin = getSupabaseAdmin();
    const isShopPayment = txRef.startsWith('PHS-');
    const table = isShopPayment ? 'shop_payment_transactions' : 'payment_transactions';
    const { data: transaction, error } = await admin.from(table)
      .select('*').eq('tx_ref', txRef).maybeSingle();
    if (error) throw error;
    if (!transaction || transaction.user_id !== user.id) return res.status(404).json({ error: 'Payment transaction not found' });

    if (transaction.status !== 'completed') {
      const providerData = await verifyChapaTransaction(txRef);
      if (String(providerData.status).toLowerCase() !== 'success') {
        return res.status(409).json({ success: false, message: 'Chapa has not confirmed this payment yet' });
      }
      const result = await finalizeVerifiedPayment(admin, txRef, providerData);
      if (!result?.success) return res.status(409).json({ success: false, error: result?.error || 'Payment could not be finalized' });
    }

    if (isShopPayment) {
      const { data: tickets, error: ticketsError } = await admin.from('shop_tickets')
        .select('id,shop_id,user_id,seat_number,contribution_amount,payment_status,ticket_number,tx_ref')
        .eq('tx_ref', txRef).eq('user_id', user.id);
      if (ticketsError) throw ticketsError;
      const { data: shop, error: shopError } = await admin.from('shops')
        .select('id,shop_name,shop_username,offer_type,contribution_amount,total_seats,prize_value,cash_equivalent_value,prize_fulfillment_date')
        .eq('id', transaction.shop_id).single();
      if (shopError) throw shopError;
      return res.status(200).json({ success: true, message: 'Shop payment verified', shop, tickets: tickets || [] });
    }

    const { data: contribution, error: contributionError } = await admin.from('contributions')
      .select('id,user_id,pool_id,amount,status,ticket_number,verified_at,seat_numbers')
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
