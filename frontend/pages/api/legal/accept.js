import { getSupabaseAdmin, getAuthenticatedUser } from '../../../lib/server/paymentSecurity';

const CURRENT_SHOP_RULES_VERSION = '2026-12-05-v1';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in required' });

    const agreementType = String(req.body?.agreementType || '');
    const requestedVersion = String(req.body?.version || '');
    const shopId = String(req.body?.shopId || '');
    const allowed = ['agent', 'vendor', 'organization', 'individual', 'shop_owner', 'independent_shop_rules'];

    if (!allowed.includes(agreementType)) {
      return res.status(400).json({ error: 'Invalid agreement type' });
    }

    const isShopRules = agreementType === 'independent_shop_rules';
    const version = isShopRules ? CURRENT_SHOP_RULES_VERSION : requestedVersion;
    if (!version || version.length > 40 || (isShopRules && !UUID_PATTERN.test(shopId))) {
      return res.status(400).json({ error: 'A valid agreement version and shop are required' });
    }

    const admin = getSupabaseAdmin();
    if (isShopRules) {
      const { data: shop, error: shopError } = await admin
        .from('shops')
        .select('id,status')
        .eq('id', shopId)
        .maybeSingle();
      if (shopError) throw shopError;
      if (!shop || shop.status !== 'active') {
        return res.status(404).json({ error: 'This shop is not currently accepting participants' });
      }
    }

    const acceptance = {
      user_id: user.id,
      agreement_type: agreementType,
      version,
      accepted: true,
      accepted_at: new Date().toISOString(),
      signature_type: 'checkbox',
      user_agent: String(req.headers['user-agent'] || '').slice(0, 500)
    };
    if (isShopRules) acceptance.shop_id = shopId;

    const { error } = await admin.from('legal_acceptances').insert(acceptance);
    if (error) throw error;

    // This profile flag is only a summary for account-level agreements.
    // Shop-specific rules remain scoped to the exact shop and version above.
    if (!isShopRules) {
      const { error: profileError } = await admin.from('profiles').update({
        agreement_accepted: true,
        updated_at: new Date().toISOString()
      }).eq('id', user.id);
      if (profileError) console.warn('Profile agreement summary update failed:', profileError);
    }

    return res.status(201).json({ success: true, agreementType, version, shopId: isShopRules ? shopId : null });
  } catch (error) {
    console.error('Agreement acceptance record failed:', error);
    return res.status(503).json({ error: 'Agreement acceptance could not be saved' });
  }
}
