import { getSupabaseAdmin, getAuthenticatedUser } from '../../../lib/server/paymentSecurity';

export default async function handler(req, res) {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'Method not allowed' }); }
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in required' });
    const shopId = String(req.body?.shopId || '');
    const paymentMethod = String(req.body?.paymentMethod || '');
    const proofPath = String(req.body?.proofPath || '');
    const ticketIds = req.body?.ticketIds;
    if (!/^[0-9a-f-]{36}$/i.test(shopId) ||
        !['bank_transfer', 'telebirr'].includes(paymentMethod) ||
        !proofPath.startsWith(user.id + '/shop-payments/' + shopId + '/') ||
        proofPath.length > 500 ||
        !Array.isArray(ticketIds) || ticketIds.length < 1 || ticketIds.length > 50 ||
        ticketIds.some(id => !/^[0-9a-f-]{36}$/i.test(String(id)))) {
      return res.status(400).json({ error: 'Invalid payment proof submission' });
    }
    const admin = getSupabaseAdmin();
    const { data, error } = await admin.rpc('submit_shop_payment_proof', {
      p_shop_id: shopId, p_user_id: user.id, p_ticket_ids: ticketIds,
      p_payment_method: paymentMethod, p_proof_path: proofPath
    });
    if (error) return res.status(409).json({ error: error.message || 'Payment proof could not be submitted' });
    return res.status(200).json(data || { success: true });
  } catch (error) {
    console.error('Shop payment proof submission failed:', error);
    return res.status(503).json({ error: 'Shop payment proof submission is unavailable' });
  }
}