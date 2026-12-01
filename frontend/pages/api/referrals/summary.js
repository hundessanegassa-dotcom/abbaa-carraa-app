import { getSupabaseAdmin, getAuthenticatedUser } from '../../../lib/server/paymentSecurity';

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in required' });

    const admin = getSupabaseAdmin();
    const { data: agent, error: agentError } = await admin.from('agents')
      .select('id,user_id,referral_code,is_approved,status,program_type,city_code')
      .eq('user_id', user.id).maybeSingle();
    if (agentError) throw agentError;
    if (!agent || agent.is_approved !== true) {
      return res.status(200).json({ isAgent: false, referrals: [], commissions: [], earnings: 0, pending: 0 });
    }

    const [
      { data: referralRows, error: referralsError },
      { data: commissionRows, error: commissionsError }
    ] = await Promise.all([
      admin.from('agent_referrals')
        .select('id,customer_id,program_type,city_code,assigned_via,is_active,first_contribution_amount,total_contribution_amount,assigned_at,referral_code')
        .eq('agent_id', agent.id)
        .order('assigned_at', { ascending: false }),
      admin.from('commissions')
        .select('id,agent_id,participant_id,program_type,city_code,contribution_amount,commission_amount,status,pool_id,created_at')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
    ]);
    if (referralsError) throw referralsError;
    if (commissionsError) throw commissionsError;

    const customerIds = [...new Set((referralRows || []).map(row => row.customer_id).filter(Boolean))];
    let profileMap = {};
    if (customerIds.length) {
      const { data: profiles, error: profilesError } = await admin.from('profiles')
        .select('id,full_name,email').in('id', customerIds);
      if (profilesError) throw profilesError;
      profileMap = Object.fromEntries((profiles || []).map(profile => [
        profile.id,
        { full_name: profile.full_name, email: profile.email }
      ]));
    }

    const referrals = (referralRows || []).map(row => ({
      ...row,
      profiles: profileMap[row.customer_id] || null
    }));
    const commissions = commissionRows || [];
    const earnings = commissions
      .filter(row => row.status === 'paid')
      .reduce((sum, row) => sum + Number(row.commission_amount || 0), 0);
    const pending = commissions
      .filter(row => row.status === 'pending')
      .reduce((sum, row) => sum + Number(row.commission_amount || 0), 0);
    const totalReferredContributions = referrals
      .reduce((sum, row) => sum + Number(row.total_contribution_amount || 0), 0);

    return res.status(200).json({
      isAgent: true,
      agent,
      referrals,
      commissions,
      referralCount: referrals.length,
      totalReferredContributions,
      earnings,
      pending
    });
  } catch (error) {
    console.error('Agent referral summary failed:', error);
    return res.status(503).json({ error: 'Referral summary is unavailable' });
  }
}
