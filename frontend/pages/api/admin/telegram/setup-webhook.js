import { getSupabaseAdmin, getAuthenticatedUser } from '../../../../lib/server/paymentSecurity';
import { bot, setupBotCommands } from '../../../../lib/bot';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in required' });

    const admin = getSupabaseAdmin();
    const { data: adminRecord, error: adminError } = await admin
      .from('admins').select('user_id').eq('user_id', user.id).eq('is_active', true).maybeSingle();
    if (adminError) throw adminError;
    if (!adminRecord) return res.status(403).json({ error: 'Platform Admin access required' });

    const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
    if (!secret || !/^[A-Za-z0-9_-]{32,256}$/.test(secret)) {
      return res.status(503).json({ error: 'Telegram webhook secret is not configured' });
    }
    if (!bot) return res.status(503).json({ error: 'Telegram bot token is not configured' });

    let origin;
    try {
      const parsed = new URL(process.env.NEXT_PUBLIC_APP_URL);
      if (parsed.protocol !== 'https:' || parsed.username || parsed.password) throw new Error('Invalid origin');
      origin = parsed.origin;
    } catch {
      return res.status(503).json({ error: 'Application HTTPS URL is not configured' });
    }

    await setupBotCommands();
    const webhookUrl = new URL('/api/bot/webhook', origin).toString();
    await bot.telegram.setWebhook(webhookUrl, { secret_token: secret });
    const info = await bot.telegram.getWebhookInfo();
    if (info.url !== webhookUrl) throw new Error('Telegram did not confirm the expected webhook URL');

    return res.status(200).json({
      success: true,
      webhook_url: info.url,
      pending_update_count: info.pending_update_count || 0
    });
  } catch (error) {
    console.error('Admin Telegram webhook setup failed:', error);
    return res.status(503).json({ error: 'Telegram webhook setup failed. Check server configuration and try again.' });
  }
}
