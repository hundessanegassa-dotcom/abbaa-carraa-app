import { getSupabaseAdmin, getAuthenticatedUser } from '../../../lib/server/paymentSecurity';

const DEFAULT_PROGRAMS = {
  regular: { total: 20, creator: 10, platform: 10 },
  merkato_vip: { total: 20, creator: 0, platform: 20 },
  city_vip: { total: 20, creator: 0, platform: 20 }
};

function normalizeRates(value) {
  const source = value?.programs || value || {};
  const legacyTotal = Number(source.admin ?? 20);
  const legacyCreator = Number(source.agent ?? 10);
  const result = {};

  for (const key of Object.keys(DEFAULT_PROGRAMS)) {
    const fallback = DEFAULT_PROGRAMS[key];
    const item = source[key] || {};
    const total = Number(item.total ?? legacyTotal ?? fallback.total);
    // Only Regular Pools have a configurable creator/platform split.
    // VIP programs are admin-managed; their full commission belongs to the platform.
    const creator = key === 'regular' ? Number(item.creator ?? legacyCreator) : 0;
    const platform = total - creator;

    if (![total, creator, platform].every(Number.isFinite)
      || total < 0 || total > 100
      || creator < 0 || creator > total
      || platform < 0 || platform > total
      || Math.abs((creator + platform) - total) > 0.011) {
      return DEFAULT_PROGRAMS;
    }

    result[key] = {
      total: Math.round(total * 100) / 100,
      creator: Math.round(creator * 100) / 100,
      platform: Math.round(platform * 100) / 100
    };
  }

  return result;
}

async function requireSuperAdmin(admin, userId) {
  const { data, error } = await admin.from('admins')
    .select('role').eq('user_id', userId).eq('is_active', true).maybeSingle();
  if (error) throw error;
  return data?.role === 'super_admin';
}

export default async function handler(req, res) {
  try {
    if (!['GET', 'POST'].includes(req.method)) {
      return res.status(405).json({ error: 'Method not allowed' });
    }
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in required' });
    const admin = getSupabaseAdmin();

    // Signed-in users need the published rates to calculate accurate pool estimates.
    // Only an active Super Admin may change the saved configuration.
    if (req.method === 'POST' && !(await requireSuperAdmin(admin, user.id))) {
      return res.status(403).json({ error: 'Super Admin access required to change commission settings' });
    }

    if (req.method === 'GET') {
      const { data, error } = await admin.from('platform_settings')
        .select('setting_value,updated_at')
        .eq('setting_key', 'commission_rates').maybeSingle();
      if (error) throw error;
      return res.status(200).json({
        programs: normalizeRates(data?.setting_value),
        updated_at: data?.updated_at || null
      });
    }

    const input = req.body?.programs || {};
    const programs = {};
    for (const key of Object.keys(DEFAULT_PROGRAMS)) {
      const total = Number(input[key]?.total);
      const creator = key === 'regular' ? Number(input[key]?.creator) : 0;
      if (!Number.isFinite(total) || !Number.isFinite(creator)
        || total < 0 || total > 100 || creator < 0 || creator > total) {
        return res.status(400).json({ error: 'Each total commission must be 0–100%, and creator share must be between 0% and the total.' });
      }
      const roundedTotal = Math.round(total * 100) / 100;
      const roundedCreator = Math.round(creator * 100) / 100;
      programs[key] = {
        total: roundedTotal,
        creator: roundedCreator,
        platform: Math.round((roundedTotal - roundedCreator) * 100) / 100
      };
    }

    const { data, error } = await admin.from('platform_settings').upsert({
      setting_key: 'commission_rates',
      setting_value: { version: 2, programs },
      description: 'Super Admin-configurable total commission by program; Regular Pool creator/platform split is configurable, while VIP commission belongs to the platform.',
      updated_at: new Date().toISOString(),
      updated_by: user.id
    }, { onConflict: 'setting_key' }).select('setting_value,updated_at').single();
    if (error) throw error;
    return res.status(200).json({
      success: true,
      programs: normalizeRates(data.setting_value),
      updated_at: data.updated_at
    });
  } catch (error) {
    console.error('Commission settings API failed:', error);
    return res.status(503).json({ error: error.message || 'Commission settings are unavailable' });
  }
}
