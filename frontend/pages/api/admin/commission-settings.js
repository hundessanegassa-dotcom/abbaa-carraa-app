import { getSupabaseAdmin, getAuthenticatedUser } from '../../../lib/server/paymentSecurity';

const PROGRAM_KEYS = ['regular', 'merkato_vip', 'city_vip'];
const DEFAULT_RATE = 20;

function normalizeRates(value) {
  const source = value?.programs || value || {};
  const legacyRate = Number(source.admin ?? DEFAULT_RATE);
  const programs = {};
  for (const key of PROGRAM_KEYS) {
    const raw = source[key]?.total ?? source[key]?.platform ?? legacyRate;
    const total = Number(raw);
    const safeRate = Number.isFinite(total) && total >= 0 && total <= 100 ? Math.round(total * 100) / 100 : DEFAULT_RATE;
    // Legacy creator shares are intentionally ignored. Platform-operated pools allocate
    // the entire configured Platform Fee to the platform; Agent referrals are separate.
    programs[key] = { total: safeRate, creator: 0, platform: safeRate };
  }
  return programs;
}

async function requireSuperAdmin(admin, userId) {
  const { data, error } = await admin.from('admins').select('role')
    .eq('user_id', userId).eq('is_active', true).maybeSingle();
  if (error) throw error;
  return data?.role === 'super_admin';
}

export default async function handler(req, res) {
  try {
    if (!['GET', 'POST'].includes(req.method)) return res.status(405).json({ error: 'Method not allowed' });
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in required' });
    const admin = getSupabaseAdmin();
    if (req.method === 'POST' && !(await requireSuperAdmin(admin, user.id))) {
      return res.status(403).json({ error: 'Super Admin access required to change Platform Fee settings' });
    }
    if (req.method === 'GET') {
      const { data, error } = await admin.from('platform_settings').select('setting_value,updated_at')
        .eq('setting_key', 'commission_rates').maybeSingle();
      if (error) throw error;
      return res.status(200).json({ programs: normalizeRates(data?.setting_value), updated_at: data?.updated_at || null });
    }
    const input = req.body?.programs || {};
    const programs = {};
    for (const key of PROGRAM_KEYS) {
      const total = Number(input[key]?.total);
      if (!Number.isFinite(total) || total < 0 || total > 100) {
        return res.status(400).json({ error: 'Each Platform Fee rate must be between 0% and 100%.' });
      }
      const rounded = Math.round(total * 100) / 100;
      programs[key] = { total: rounded, creator: 0, platform: rounded };
    }
    const { data, error } = await admin.from('platform_settings').upsert({
      setting_key: 'commission_rates',
      setting_value: { version: 3, programs },
      description: 'Super Admin-configurable Platform Fee rates for platform-operated programs; the entire fee belongs to the platform. Agent referral earnings are separate and capped by available platform share.',
      updated_at: new Date().toISOString(), updated_by: user.id
    }, { onConflict: 'setting_key' }).select('setting_value,updated_at').single();
    if (error) throw error;
    return res.status(200).json({ success: true, programs: normalizeRates(data.setting_value), updated_at: data.updated_at });
  } catch (error) {
    console.error('Platform Fee settings API failed:', error);
    return res.status(503).json({ error: error.message || 'Platform Fee settings are unavailable' });
  }
}
