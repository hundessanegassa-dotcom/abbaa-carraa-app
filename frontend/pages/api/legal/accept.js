import { getSupabaseAdmin, getAuthenticatedUser } from '../../../lib/server/paymentSecurity';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in required' });
    const agreementType = String(req.body?.agreementType || '');
    const version = String(req.body?.version || '');
    const allowed = ['agent','vendor','organization','individual','shop_owner'];
    if (!allowed.includes(agreementType) || !version || version.length > 40) {
      return res.status(400).json({ error: 'Invalid agreement type or version' });
    }
    const admin = getSupabaseAdmin();
    const { error } = await admin.from('legal_acceptances').insert({
      user_id: user.id,
      agreement_type: agreementType,
      version,
      accepted: true,
      accepted_at: new Date().toISOString(),
      signature_type: 'checkbox',
      user_agent: String(req.headers['user-agent'] || '').slice(0, 500),
      shop_id: req.body?.shopId || null
    });
    if (error) throw error;
    const { error: profileError } = await admin.from('profiles').update({
      agreement_accepted: true,
      agreement_accepted_at: new Date().toISOString(),
      agreement_version: version,
      updated_at: new Date().toISOString()
    }).eq('id', user.id);
    if (profileError) console.warn('Profile agreement summary update failed:', profileError);
    return res.status(201).json({ success: true, agreementType, version });
  } catch (error) {
    console.error('Agreement acceptance record failed:', error);
    return res.status(503).json({ error: 'Agreement acceptance could not be saved' });
  }
}
