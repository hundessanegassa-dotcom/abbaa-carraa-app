// Server-side, one-time Telegram login exchange.
// Telegram identity is read only from a server-created, short-lived token.
import { supabaseAdmin, isSupabaseAdminConfigured } from '../../../lib/supabaseAdmin';

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://abbaa-carraa-ethiopia.vercel.app';

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).send('Method not allowed');
  if (!isSupabaseAdminConfigured()) return res.status(503).send('Login service is unavailable.');

  const token = typeof req.query.token === 'string' ? req.query.token : '';
  if (!/^[a-f0-9]{64}$/.test(token)) return res.status(400).send('Invalid or expired login link.');

  try {
    const { data: tokenRow, error: consumeError } = await supabaseAdmin
      .from('login_tokens')
      .delete()
      .eq('token', token)
      .gt('expires_at', new Date().toISOString())
      .select('telegram_id, username, first_name, last_name')
      .maybeSingle();
    if (consumeError) throw consumeError;
    if (!tokenRow) return res.status(401).send('This Telegram login link has expired or was already used.');

    const telegramId = String(tokenRow.telegram_id);
    const email = telegramId + '@telegram.abbaacarraa.com';
    const fullName = [tokenRow.first_name, tokenRow.last_name].filter(Boolean).join(' ') || 'Telegram User';

    const { data: existingProfile, error: profileLookupError } = await supabaseAdmin
      .from('profiles')
      .select('id, email, full_name, telegram_id')
      .eq('telegram_id', telegramId)
      .maybeSingle();
    if (profileLookupError) throw profileLookupError;

    let authUser = null;
    if (existingProfile && existingProfile.id) {
      const { data, error } = await supabaseAdmin.auth.admin.getUserById(existingProfile.id);
      if (error || !data || !data.user) {
        console.error('Telegram profile exists without matching Auth user:', existingProfile.id);
        return res.status(409).send('This Telegram account needs account recovery. Please contact support.');
      }
      authUser = data.user;
    } else {
      const { data, error } = await supabaseAdmin.auth.admin.createUser({
        email,
        email_confirm: true,
        user_metadata: {
          full_name: fullName,
          telegram_id: telegramId,
          telegram_username: tokenRow.username || null,
          auth_provider: 'telegram'
        }
      });
      if (error) {
        const { data: found, error: findError } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 1000 });
        if (findError) throw error;
        authUser = found.users.find((u) => u.email === email) || null;
        if (!authUser) throw error;
      } else {
        authUser = data.user;
      }

      const { error: createProfileError } = await supabaseAdmin.from('profiles').insert({
        id: authUser.id,
        email: authUser.email || email,
        full_name: fullName,
        role: 'individual',
        user_type: 'individual',
        agreement_accepted: false,
        telegram_id: Number(telegramId),
        telegram_username: tokenRow.username || null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      });
      if (createProfileError) {
        const { data: retryProfile, error: retryError } = await supabaseAdmin
          .from('profiles').select('id').eq('id', authUser.id).maybeSingle();
        if (retryError || !retryProfile) throw createProfileError;
      }
    }

    const redirectTo = new URL('/auth/callback', APP_URL).toString();
    const { data: linkData, error: linkError } = await supabaseAdmin.auth.admin.generateLink({
      type: 'magiclink',
      email: authUser.email || email,
      options: { redirectTo }
    });
    if (linkError || !linkData || !linkData.properties || !linkData.properties.action_link) {
      throw linkError || new Error('Could not create secure login link.');
    }
    return res.redirect(302, linkData.properties.action_link);
  } catch (error) {
    console.error('Telegram login exchange failed:', error);
    return res.status(500).send('Telegram login could not be completed. Please try again.');
  }
}
