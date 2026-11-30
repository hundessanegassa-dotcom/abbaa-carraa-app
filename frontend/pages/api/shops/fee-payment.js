import { getSupabaseAdmin, getAuthenticatedUser } from '../../../lib/server/paymentSecurity';
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in required' });
    const shopId = String(req.body?.shopId || '');
    const paymentReference = String(req.body?.paymentReference || '').trim();
    if (!/^[0-9a-f-]{36}$/i.test(shopId) || paymentReference.length < 3 || paymentReference.length > 120) {
      return res.status(400).json({ error: 'Enter a valid payment reference' });
    }
    const admin = getSupabaseAdmin();
    const { data: shop, error: shopError } = await admin.from('shops').select('id,owner_id').eq('id', shopId).maybeSingle();
    if (shopError) throw shopError;
    if (!shop || shop.owner_id !== user.id) return res.status(403).json({ error: 'Only the shop owner can submit this payment reference' });
    const { data, error } = await admin.from('shop_fee_ledger').update({ payment_reference: paymentReference })
      .eq('shop_id', shopId).eq('status', 'due').select('id,fee_amount,status').maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ error: 'No unpaid platform fee is due for this shop' });
    return res.status(200).json({ success: true, message: 'Payment reference submitted for Platform Admin verification', fee: data });
  } catch (error) {
    console.error('Shop fee payment submission failed:', error);
    return res.status(503).json({ error: 'Shop fee payment submission is unavailable' });
  }
}
