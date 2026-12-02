import { getSupabaseAdmin, getAuthenticatedUser } from '../../../lib/server/paymentSecurity';

export default async function handler(req, res) {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'Method not allowed' }); }
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in required' });
    const shopId = String(req.body?.shopId || '');
    const paymentMethod = String(req.body?.paymentMethod || '');
    const proofPath = String(req.body?.proofPath || '');
    const proofPrefix = user.id + '/shop-fees/' + shopId + '/';
    const proofFile = proofPath.startsWith(proofPrefix) ? proofPath.slice(proofPrefix.length) : '';
    if (!/^[0-9a-f-]{36}$/i.test(shopId) ||
        !['bank_transfer', 'telebirr'].includes(paymentMethod) ||
        !proofFile || proofFile.includes('/') || proofFile.includes('..') || proofFile.includes('\\\\') ||
        !/^[A-Za-z0-9_-]{1,100}\\.(jpg|jpeg|png|webp)$/i.test(proofFile) ||
        proofPath.length > 500) {
      return res.status(400).json({ error: 'Invalid platform fee payment proof submission' });
    }
    const admin = getSupabaseAdmin();
    const { data: shop, error: shopError } = await admin.from('shops')
      .select('id,owner_id').eq('id', shopId).maybeSingle();
    if (shopError) throw shopError;
    if (!shop || shop.owner_id !== user.id) return res.status(403).json({ error: 'Only the shop owner can pay this fee' });
    const proofFolder = user.id + '/shop-fees/' + shopId;
    const { data: proofObjects, error: proofLookupError } = await admin.storage
      .from('payment-proofs').list(proofFolder, { search: proofFile, limit: 10 });
    if (proofLookupError) throw proofLookupError;
    if (!(proofObjects || []).some(object => object.name === proofFile)) {
      return res.status(400).json({ error: 'Payment screenshot was not found in your upload' });
    }
    const { data, error } = await admin.rpc('submit_shop_fee_payment_proof', {
      p_shop_id: shopId, p_user_id: user.id,
      p_payment_method: paymentMethod, p_proof_path: proofPath
    });
    if (error) return res.status(409).json({ error: error.message || 'Fee payment proof could not be submitted' });
    return res.status(200).json(data || { success: true });
  } catch (error) {
    console.error('Shop fee payment proof submission failed:', error);
    return res.status(503).json({ error: 'Shop fee payment proof submission is unavailable' });
  }
}