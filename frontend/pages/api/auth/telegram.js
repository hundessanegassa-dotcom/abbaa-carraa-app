// Secure Telegram WebApp login. The client-supplied user object is never trusted.
// Telegram's initData signature is verified with the bot token before creating a session.
import { createHmac, timingSafeEqual } from 'crypto';
import { supabaseAdmin, isSupabaseAdminConfigured } from '../../../lib/supabaseAdmin';

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://abbaa-carraa-ethiopia.vercel.app';
const MAX_AUTH_AGE_SECONDS = 5 * 60;

function verifyTelegramInitData(initData, botToken) {
  if (typeof initData !== 'string' || !initData || initData.length > 8192 || !botToken) {
    return { valid: false };
  }

  const params = new URLSearchParams(initData);
  const receivedHash = params.get('hash');
  const authDate = Number(params.get('auth_date'));
  const userValue = params.get('user');

  if (!receivedHash || !/^[a-f0-9]{64}$/i.test(receivedHash) ||
      !Number.isInteger(authDate) || !userValue) {
    return { valid: false };
  }

  const now = Math.floor(Date.now() / 1000);
  if (authDate > now + 30 || now - authDate > MAX_AUTH_AGE_SECONDS) {
    return { valid: false };
  }

  const dataCheckString = [...params.entries()]
    .filter(([key]) => key !== 'hash')
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => key + '=' + value)
    .join('\n');

  const secretKey = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const calculatedHash = createHmac('sha256', secretKey).update(dataCheckString).digest();
  const suppliedHash = Buffer.from(receivedHash, 'hex');

  if (suppliedHash.length !== calculatedHash.length ||
      !timingSafeEqual(suppliedHash, calculatedHash)) {
    return { valid: false };
  }

  try {
    const user = JSON.parse(userValue);
    if (!user || !Number.isSafeInteger(Number(user.id)) || Number(user.id) <= 0) {
      return { valid: false };
    }
    return { valid: true, user, authDate };
  } catch {
    return { valid: false };
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  if (!isSupabaseAdminConfigured() || !process.env.TELEGRAM_BOT_TOKEN) {
    return res.status(503).json({ error: 'Telegram login service is unavailable.' });
  }

  const verified = verifyTelegramInitData(req.body?.initData, process.env.TELEGRAM_BOT_TOKEN);
  if (!verified.valid) {
    return res.status(401).json({ error: 'Telegram session is invalid or expired. Reopen the app from Telegram.' });
  }

  try {
    const telegramId = Number(verified.user.id);
    const fullName = [verified.user.first_name, verified.user.last_name].filter(Boolean).join(' ').slice(0, 200) || 'Telegram User';
    const telegramUsername = typeof verified.user.username === 'string'
      ? verified.user.username.slice(0, 64)
      : null;
    const email = String(telegramId) + '@telegram.abbaacarraa.com';

    const { data: profile, error: profileError } = await supabaseAdmin
      .from('profiles')
      .select('id,email')
      .eq('telegram_id', telegramId)
      .maybeSingle();
    if (profileError) throw profileError;

    let authUser;
    if (profile?.id) {
      const { data, error } = await supabaseAdmin.auth.admin.getUserById(profile.id);
      if (error || !data?.user) {
        return res.status(409).json({ error: 'This Telegram account needs account recovery. Please contact support.' });
      }
      authUser = data.user;

      await supabaseAdmin.from('profiles').update({
        telegram_username: telegramUsername,
        updated_at: new Date().toISOString()
      }).eq('id', profile.id);
    } else {
      const { data, error } = await supabaseAdmin.auth.admin.createUser({
        email,
        email_confirm: true,
        user_metadata: {
          full_name: fullName,
          telegram_id: String(telegramId),
          telegram_username: telegramUsername,
          auth_provider: 'telegram'
        }
      });

      if (error) {
        const { data: existingUsers, error: listError } = await supabaseAdmin.auth.admin.listUsers({
          page: 1,
          perPage: 1000
        });
        if (listError) throw error;
        authUser = existingUsers.users.find((candidate) => candidate.email === email);
        if (!authUser) throw error;
      } else {
        authUser = data.user;
      }

      const { error: insertProfileError } = await supabaseAdmin.from('profiles').insert({
        id: authUser.id,
        email: authUser.email || email,
        full_name: fullName,
        role: 'individual',
        user_type: 'individual',
        agreement_accepted: false,
        telegram_id: telegramId,
        telegram_username: telegramUsername
      });

      if (insertProfileError) {
        const { data: existingProfile, error: retryError } = await supabaseAdmin
          .from('profiles')
          .select('id')
          .eq('id', authUser.id)
          .maybeSingle();
        if (retryError || !existingProfile) throw insertProfileError;
      }
    }

    const redirectTo = new URL('/auth/callback', APP_URL).toString();
    const { data: linkData, error: linkError } = await supabaseAdmin.auth.admin.generateLink({
      type: 'magiclink',
      email: authUser.email || email,
      options: { redirectTo }
    });
    if (linkError || !linkData?.properties?.action_link) {
      throw linkError || new Error('Could not create a secure login link');
    }

    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ success: true, actionLink: linkData.properties.action_link });
  } catch (error) {
    console.error('Verified Telegram WebApp login failed:', error);
    return res.status(500).json({ error: 'Telegram login could not be completed. Please try again.' });
  }
}
