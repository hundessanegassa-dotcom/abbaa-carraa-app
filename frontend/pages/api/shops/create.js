import { getSupabaseAdmin, getAuthenticatedUser } from '../../../lib/server/paymentSecurity';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in before creating a shop' });
    const body = req.body || {};
    if (body.acceptShopAgreement !== true) return res.status(400).json({ error: 'You must accept the Shop Owner Agreement' });

    const shopName = String(body.shopName || '').trim();
    const shopUsername = String(body.shopUsername || '').toLowerCase().replace(/[^a-z0-9-]/g, '');
    if (shopName.length < 2 || shopUsername.length < 3 || shopUsername.length > 30) {
      return res.status(400).json({ error: 'Enter a valid shop name and username' });
    }
    const offerType = String(body.offerType || 'regular');
    if (!['regular', 'city_vip', 'merkato_vip'].includes(offerType)) return res.status(400).json({ error: 'Invalid offer type' });

    const commissionRate = Number(body.customerCommissionRate || 0);
    if (!Number.isFinite(commissionRate) || commissionRate < 0 || commissionRate > 100) {
      return res.status(400).json({ error: 'Customer commission must be between 0 and 100 percent' });
    }

    const admin = getSupabaseAdmin();
    const { data, error } = await admin.rpc('create_shop_with_agreement', {
      p_user_id: user.id,
      p_shop_name: shopName,
      p_shop_username: shopUsername,
      p_description: String(body.description || '').slice(0, 3000),
      p_prize_type: String(body.prizeType || 'material'),
      p_prize_value: Number(body.prizeValue),
      p_prize_description: String(body.prizeDescription || '').slice(0, 3000),
      p_city: String(body.city || ''),
      p_category: String(body.category || ''),
      p_shop_image_url: String(body.shopImageUrl || ''),
      p_offer_type: offerType,
      p_contribution_amount: Number(body.contributionAmount),
      p_total_seats: Number(body.totalSeats),
      p_number_of_winners: Number(body.numberOfWinners || 1),
      p_banner_url: String(body.bannerUrl || ''),
      p_cash_equivalent_value: Number(body.cashEquivalentValue),
      p_prize_fulfillment_date: String(body.prizeFulfillmentDate || ''),
      p_merkato_area: String(body.merkatoArea || ''),
      p_agreement_version: '2026-11-30-draft-1',
      p_user_agent: String(req.headers['user-agent'] || '').slice(0, 500)
    });
    if (error) return res.status(400).json({ error: error.message || 'Shop creation failed' });
    const shopId = data?.shop?.id;
    if (shopId) {
      const { error: rateError } = await admin.from('shops').update({ customer_commission_rate: commissionRate }).eq('id', shopId).eq('owner_id', user.id);
      if (rateError) throw rateError;
    }
    return res.status(201).json(data);
  } catch (error) {
    console.error('Shop creation failed:', error);
    return res.status(503).json({ error: 'Shop creation is unavailable until the shop migration is installed' });
  }
}
