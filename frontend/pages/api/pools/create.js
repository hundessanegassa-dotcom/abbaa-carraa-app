import { getSupabaseAdmin, getAuthenticatedUser } from '../../../lib/server/paymentSecurity';

async function getPoolCreatorRoles(admin, userId) {
  const roles = [];
  const { data: profile, error: profileError } = await admin.from('profiles').select('role').eq('id', userId).maybeSingle();
  if (profileError) throw profileError;
  const isAdmin = profile?.role === 'admin'
    || !!(await admin.from('admins').select('user_id').eq('user_id', userId).eq('is_active', true).maybeSingle()).data;
  if (isAdmin) return { isAdmin: true, roles: ['admin'] };

  for (const role of ['agent','vendor','organization']) {
    const table = role === 'organization' ? 'organizations' : role === 'agent' ? 'agents' : 'vendors';
    const { data, error } = await admin.from(table).select('is_approved,status').eq('user_id', userId).maybeSingle();
    if (error) throw error;
    if (data?.is_approved === true || data?.status === 'approved' || data?.status === 'active') {
      const { data: agreement, error: agreementError } = await admin.from('legal_acceptances')
        .select('id').eq('user_id', userId).eq('agreement_type', role).eq('version', '1.1-draft-2026-11-30').eq('accepted', true)
        .order('accepted_at', { ascending: false }).limit(1).maybeSingle();
      if (agreementError) throw agreementError;
      if (agreement) roles.push(role);
    }
  }
  const { data: creator, error: creatorError } = await admin.from('pool_creators')
    .select('verification_status,fee_collection_threshold_amount').eq('user_id', userId).maybeSingle();
  if (creatorError) throw creatorError;
  if (creator && ['approved','verified'].includes(String(creator.verification_status || '').toLowerCase())) {
    roles.push('creator');
  }
  return {
    isAdmin: false,
    roles,
    feeCollectionThresholdAmount: Number(creator?.fee_collection_threshold_amount || 100000)
  };
}

export default async function handler(req, res) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in required' });
    const admin = getSupabaseAdmin();
    const access = await getPoolCreatorRoles(admin, user.id);

    if (req.method === 'GET') {
      return res.status(200).json({ canCreatePool: access.isAdmin || access.roles.length > 0, roles: access.roles, isAdmin: access.isAdmin, feeCollectionThresholdAmount: access.feeCollectionThresholdAmount || 100000 });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    if (!access.isAdmin && access.roles.length === 0) return res.status(403).json({ error: 'An approved partner role and accepted agreement are required to create pools' });

    const body = req.body || {};
    const creatorCommissionRate = access.isAdmin ? 0 : Number(body.creator_commission_rate || 0);
    if (!Number.isFinite(creatorCommissionRate) || creatorCommissionRate < 0 || creatorCommissionRate > 100) {
      return res.status(400).json({ error: 'Shop commission rate must be between 0 and 100 percent' });
    }

    // Ensure every approved non-admin pool owner has a fee profile so the
    // threshold-based 2% platform fee can be recorded when collection grows.
    if (!access.isAdmin) {
      const { data: feeProfile, error: feeProfileError } = await admin.from('pool_creators')
        .select('id').eq('user_id', user.id).maybeSingle();
      if (feeProfileError) throw feeProfileError;
      if (!feeProfile) {
        const role = access.roles[0];
        const table = role === 'organization' ? 'organizations' : role === 'vendor' ? 'vendors' : 'agents';
        const { data: partner, error: partnerError } = await admin.from(table)
          .select('business_name,organization_name,email').eq('user_id', user.id).maybeSingle();
        if (partnerError) throw partnerError;
        const { data: userProfile, error: userProfileError } = await admin.from('profiles')
          .select('full_name,email').eq('id', user.id).maybeSingle();
        if (userProfileError) throw userProfileError;
        const { error: insertFeeProfileError } = await admin.from('pool_creators').insert({
          user_id: user.id,
          business_name: partner?.business_name || partner?.organization_name || userProfile?.full_name || 'Independent pool owner',
          email: partner?.email || userProfile?.email || user.email,
          verification_status: 'approved',
          fee_collection_threshold_amount: 100000
        });
        if (insertFeeProfileError && insertFeeProfileError.code !== '23505') throw insertFeeProfileError;
      }
    }

    const prizeName = String(body.prize_name || '').trim();
    const prizeDescription = String(body.prize_description || body.description || '').trim();
    const prize = Number(body.target_amount);
    const contribution = Number(body.contribution_amount);
    const cashEquivalent = Number(body.cash_equivalent_value);
    const winners = Number(body.number_of_winners || 1);
    const prizeStructure = Array.isArray(body.prize_structure)
      ? body.prize_structure.map(item => ({
          prize_amount: Number(item?.prize_amount),
          cash_equivalent_value: Number(item?.cash_equivalent_value),
          prize_description: String(item?.prize_description || body.prize_description || prizeName).slice(0, 500)
        }))
      : (winners === 1 ? [{
          prize_amount: prize,
          cash_equivalent_value: cashEquivalent,
          prize_description: String(body.prize_description || prizeName).slice(0, 500)
        }] : []);
    const fulfillmentDate = String(body.prize_fulfillment_date || '');
    const endDate = body.end_date ? String(body.end_date) : null;
    const bannerUrl = String(body.banner_url || '');
    if (!bannerUrl) return res.status(400).json({ error: 'A pool banner is required before publishing' });
    if (!prizeDescription) return res.status(400).json({ error: 'Describe the exact prize before publishing' });
    if (!endDate || Number.isNaN(new Date(endDate).getTime()) || new Date(endDate) < new Date()) {
      return res.status(400).json({ error: 'Choose a valid pool end date in the future' });
    }
    if (prizeName.length < 2 || !Number.isFinite(prize) || prize <= 0 || !Number.isFinite(contribution) || contribution <= 0) {
      return res.status(400).json({ error: 'Prize name, prize value, and contribution amount must be valid' });
    }
    if (!Number.isFinite(cashEquivalent) || cashEquivalent <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(fulfillmentDate) || fulfillmentDate < new Date().toISOString().slice(0,10)) {
      return res.status(400).json({ error: 'A valid cash-equivalent value and future fulfillment date are required' });
    }
    if (!Number.isInteger(winners) || winners < 1 || winners > 100) return res.status(400).json({ error: 'Number of winners must be between 1 and 100' });
    if (prizeStructure.length !== winners
      || prizeStructure.some(item => !Number.isFinite(item.prize_amount) || item.prize_amount <= 0
        || !Number.isFinite(item.cash_equivalent_value) || item.cash_equivalent_value <= 0)
      || Math.abs(prizeStructure.reduce((sum, item) => sum + item.prize_amount, 0) - prize) > 0.01
      || Math.abs(prizeStructure.reduce((sum, item) => sum + item.cash_equivalent_value, 0) - cashEquivalent) > 0.01) {
      return res.status(400).json({ error: 'Enter one positive prize and cash-equivalent amount per winner; prize amounts must add up to the advertised prize total' });
    }

    const commissionRate = access.isAdmin ? 20 : creatorCommissionRate;
    const grossCommission = prize * (commissionRate / 100);
    const charity = access.isAdmin ? grossCommission * 0.02 : 0;
    const netCommission = grossCommission - charity;
    const requiredCollection = prize + grossCommission;
    const totalSeats = Math.ceil(requiredCollection / contribution);
    if (totalSeats < winners) return res.status(400).json({ error: 'There must be at least one seat per winner' });

    const pool = {
      name: prizeName,
      prize_name: prizeName,
      prize_description: prizeDescription,
      description: String(body.description || '').slice(0, 5000),
      target_amount: prize,
      required_collection: requiredCollection,
      gross_commission_amount: grossCommission,
      charity_amount: charity,
      net_commission_amount: netCommission,
      cash_equivalent_value: cashEquivalent,
      prize_fulfillment_date: fulfillmentDate,
      contribution_amount: contribution,
      entry_fee: contribution,
      total_seats: totalSeats,
      number_of_winners: winners,
      prize_structure: prizeStructure,
      current_amount: 0,
      category: String(body.category || 'general').slice(0, 80),
      city: String(body.city || '').slice(0, 120),
      image_url: String(body.image_url || ''),
      banner_url: bannerUrl,
      end_date: endDate,
      status: 'active',
      created_by: user.id,
      admin_commission_rate: access.isAdmin ? 20 : 0,
      creator_commission_rate: access.isAdmin ? 0 : creatorCommissionRate,
      is_featured: false
    };
    const { data, error } = await admin.from('pools').insert(pool).select('*').single();
    if (error) throw error;
    return res.status(201).json({ success: true, pool: data, total_collection: requiredCollection, total_seats: totalSeats });
  } catch (error) {
    console.error('Pool creation API failed:', error);
    return res.status(error.status || 503).json({ error: error.message || 'Pool creation is unavailable' });
  }
}
