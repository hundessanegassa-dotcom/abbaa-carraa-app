import { getSupabaseAdmin, getAuthenticatedUser } from '../../../lib/server/paymentSecurity';

async function getPoolCreatorRoles(admin, userId) {
  const roles = [];
  const roleAgreements = {};
  const { data: adminRecord, error: adminError } = await admin.from('admins')
    .select('user_id').eq('user_id', userId).eq('is_active', true).maybeSingle();
  if (adminError) throw adminError;
  const isAdmin = Boolean(adminRecord);
  if (isAdmin) return { isAdmin: true, roles: ['admin'], roleAgreements };

  for (const role of ['agent','vendor','organization']) {
    const table = role === 'organization' ? 'organizations' : role === 'agent' ? 'agents' : 'vendors';
    const { data, error } = await admin.from(table).select('is_approved,status').eq('user_id', userId).maybeSingle();
    if (error) throw error;
    if (data?.is_approved === true || data?.status === 'approved' || data?.status === 'active') {
      const { data: agreement, error: agreementError } = await admin.from('legal_acceptances')
        .select('version').eq('user_id', userId).eq('agreement_type', role).eq('accepted', true)
        .order('accepted_at', { ascending: false }).limit(1).maybeSingle();
      if (agreementError) throw agreementError;
      if (agreement?.version) { roles.push(role); roleAgreements[role] = agreement.version; }
    }
  }
  const { data: creator, error: creatorError } = await admin.from('pool_creators')
    .select('verification_status').eq('user_id', userId).maybeSingle();
  if (creatorError) throw creatorError;
  if (creator && ['approved','verified'].includes(String(creator.verification_status || '').toLowerCase())) {
    roles.push('creator');
  }
  return { isAdmin: false, roles, roleAgreements };
}

export default async function handler(req, res) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in required' });
    const admin = getSupabaseAdmin();
    const access = await getPoolCreatorRoles(admin, user.id);

    if (req.method === 'GET') {
      return res.status(200).json({ canCreatePool: access.isAdmin || access.roles.length > 0, roles: access.roles, isAdmin: access.isAdmin });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    if (!access.isAdmin && access.roles.length === 0) return res.status(403).json({ error: 'An approved partner role and accepted agreement are required to create pools' });

    const body = req.body || {};
    const programType = String(body.program_type || body.programType || 'regular');
    if (!['regular', 'city_vip', 'merkato_vip'].includes(programType)) return res.status(400).json({ error: 'Choose a valid pool program' });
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
    const imageUrl = String(body.image_url || '').trim();
    const bannerUrl = String(body.banner_url || '').trim();
    if (!imageUrl) return res.status(400).json({ error: 'A pool prize picture is required before publishing' });
    if (!bannerUrl) return res.status(400).json({ error: 'A pool banner is required before publishing' });
    if (!imageUrl.startsWith('https://') || !bannerUrl.startsWith('https://')) {
      return res.status(400).json({ error: 'Pool picture and banner must be uploaded securely before publishing' });
    }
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

    const isPartnerPool = !access.isAdmin;
    let totalRate = 0;
    let grossCommission = 0;
    let creatorCommission = 0;
    let platformCommission = 0;
    let requiredCollection = prize;
    let approvedCollectionTarget = prize;
    let partnerPlatformFee = 0;
    let payoutDestination = null;

    if (isPartnerPool) {
      if (body.partner_agreement_accepted !== true) return res.status(400).json({ error: 'Accept the Partner Pool Agreement before submitting this pool.' });
      const requestedTarget = Number(body.total_collection_target);
      if (!Number.isFinite(requestedTarget) || requestedTarget <= 0 || requestedTarget < prize) {
        return res.status(400).json({ error: 'Enter an approved total collection target that is at least the total advertised prize value.' });
      }
      const bankName = String(body.bank_name || '').trim();
      const bankAccount = String(body.bank_account || '').trim();
      const bankAccountName = String(body.bank_account_name || '').trim();
      const telebirr = String(body.telebirr_account || '').trim();
      if ((!bankAccount || !bankName || !bankAccountName) && !/^\+?251\d{9}$/.test(telebirr.replace(/[\s-]/g, ''))) {
        return res.status(400).json({ error: 'Provide a bank name, account number and account name, or a valid Telebirr number for the pool payout destination.' });
      }
      approvedCollectionTarget = requestedTarget;
      partnerPlatformFee = Math.round(approvedCollectionTarget * 0.05 * 100) / 100;
      requiredCollection = approvedCollectionTarget;
      totalRate = 5;
      platformCommission = partnerPlatformFee;
      payoutDestination = {
        bank_name: bankName || null,
        bank_account: bankAccount || null,
        bank_account_name: bankAccountName || null,
        telebirr_account: telebirr || null
      };
    } else {
      const { data: commissionSetting, error: commissionSettingError } = await admin
        .from('platform_settings').select('setting_value')
        .eq('setting_key', 'commission_rates').maybeSingle();
      if (commissionSettingError) throw commissionSettingError;
      const configured = commissionSetting?.setting_value?.programs?.[programType] || commissionSetting?.setting_value?.programs?.regular || { total: 20, creator: 0, platform: 20 };
      totalRate = Number(configured.total);
      if (!Number.isFinite(totalRate) || totalRate < 0 || totalRate > 100) {
        throw new Error('Saved Regular Pool Platform Fee setting is invalid. Ask the Super Admin to review it.');
      }
      grossCommission = Math.round(prize * totalRate) / 100;
      platformCommission = grossCommission;
      requiredCollection = prize + grossCommission;
      approvedCollectionTarget = requiredCollection;
    }

    const charity = 0;
    const netCommission = grossCommission || partnerPlatformFee;
    const totalSeats = Math.ceil(requiredCollection / contribution);
    if (totalSeats < winners) return res.status(400).json({ error: 'There must be at least one seat per winner' });

    const pool = {
      name: prizeName,
      prize_name: prizeName,
      prize_description: prizeDescription,
      description: String(body.description || '').slice(0, 5000),
      target_amount: prize,
      required_collection: requiredCollection,
      gross_commission_amount: grossCommission || partnerPlatformFee,
      creator_commission_rate: 0,
      platform_commission_rate: totalRate,
      creator_commission_amount: 0,
      platform_commission_amount: platformCommission,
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
      program_type: programType,
      city: String(body.city || '').slice(0, 120),
      image_url: imageUrl,
      banner_url: bannerUrl,
      end_date: endDate,
      status: isPartnerPool ? 'pending_approval' : 'active',
      lifecycle_status: isPartnerPool ? 'pending_approval' : 'active',
      offers_paused: false,
      pool_creator_role: isPartnerPool ? access.roles[0] : 'admin',
      partner_fee_status: isPartnerPool ? 'not_due' : 'not_applicable',
      approved_collection_target: isPartnerPool ? approvedCollectionTarget : null,
      partner_platform_fee_amount: isPartnerPool ? partnerPlatformFee : null,
      partner_fee_trigger_amount: isPartnerPool ? partnerPlatformFee : null,
      bank_name: payoutDestination?.bank_name || null,
      bank_account: payoutDestination?.bank_account || null,
      bank_account_name: payoutDestination?.bank_account_name || null,
      telebirr_account: payoutDestination?.telebirr_account || null,
      created_by: user.id,
      admin_commission_rate: totalRate,
      is_featured: false
    };
    const { data, error } = await admin.from('pools').insert(pool).select('*').single();
    if (error) throw error;

    if (isPartnerPool) {
      const { error: agreementError } = await admin.from('legal_acceptances').insert({
        user_id: user.id,
        agreement_type: 'partner_pool',
        version: 'partner-pool-v1-2026-12-12',
        accepted: true,
        accepted_at: new Date().toISOString(),
        signature_type: 'checkbox'
      });
      if (agreementError) {
        await admin.from('pools').delete().eq('id', data.id).eq('created_by', user.id);
        throw agreementError;
      }
      const { error: queueError } = await admin.from('partner_pool_approval_requests').insert({
        pool_id: data.id,
        creator_user_id: user.id,
        creator_role: access.roles[0],
        approved_collection_target: approvedCollectionTarget,
        platform_fee_rate: 5,
        platform_fee_amount: partnerPlatformFee,
        fee_trigger_amount: partnerPlatformFee,
        payout_destination: payoutDestination,
        agreement_version: 'partner-pool-v1-2026-12-12',
        role_agreement_version: access.roleAgreements?.[access.roles[0]] || null,
        status: 'pending'
      });
      if (queueError) {
        await admin.from('pools').delete().eq('id', data.id).eq('created_by', user.id);
        throw queueError;
      }
    }
    return res.status(201).json({
      success: true,
      pool: data,
      total_collection: requiredCollection,
      total_seats: totalSeats,
      approval_required: isPartnerPool,
      platform_fee_amount: isPartnerPool ? partnerPlatformFee : grossCommission
    });

  } catch (error) {
    console.error('Pool creation API failed:', error);
    return res.status(error.status || 503).json({ error: error.message || 'Pool creation is unavailable' });
  }
}
