import { getSupabaseAdmin, getAuthenticatedUser } from '../../../lib/server/paymentSecurity';

const CURRENT_RULES_VERSION = '2026-12-05-v1';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in required' });

    const shopId = String(req.body?.shopId || '');
    const version = String(req.body?.version || '');
    if (!/^[0-9a-f-]{36}$/i.test(shopId) || version !== CURRENT_RULES_VERSION) {
      return res.status(400).json({ error: 'The current Independent Shop Rules version must be accepted' });
    }

    const admin = getSupabaseAdmin();
    const { data: shop, error: shopError } = await admin.from('shops')
      .select('id,status').eq('id', shopId).eq('status', 'active').maybeSingle();
    if (shopError) throw shopError;
    if (!shop) return res.status(404).json({ error: 'This shop is not available for participation' });

    const { data: existing, error: lookupError } = await admin.from('legal_acceptances')
      .select('id').eq('user_id', user.id).eq('shop_id', shopId)
      .eq('agreement_type', 'independent_shop_rules').eq('version', CURRENT_RULES_VERSION)
      .eq('accepted', true).limit(1).maybeSingle();
    if (lookupError) throw lookupError;

    if (!existing) {
      const { error } = await admin.from('legal_acceptances').insert({
        user_id: user.id,
        shop_id: shopId,
        agreement_type: 'independent_shop_rules',
        version: CURRENT_RULES_VERSION,
        accepted: true,
        accepted_at: new Date().toISOString(),
        signature_type: 'checkbox',
        user_agent: String(req.headers['user-agent'] || '').slice(0, 500)
      });
      if (error) throw error;
    }

    return res.status(200).json({ success: true, shopId, version: CURRENT_RULES_VERSION, accepted: true });
  } catch (error) {
    console.error('Independent Shop rules acceptance failed:', error);
    return res.status(503).json({ error: 'Rules acceptance could not be saved. Please try again.' });
  }
}
