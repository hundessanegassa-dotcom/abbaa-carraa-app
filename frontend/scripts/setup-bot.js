// scripts/setup-bot.js
async function setupBot() {
  const { bot, setupBotCommands } = await import('../lib/bot.js');
  if (!bot) {
    console.error('Bot not initialized. Check TELEGRAM_BOT_TOKEN.');
    process.exitCode = 1;
    return;
  }

  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret || !/^[A-Za-z0-9_-]{32,256}$/.test(secret)) {
    console.error('TELEGRAM_WEBHOOK_SECRET must be set to a random 32-256 character value.');
    process.exitCode = 1;
    return;
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL;
  let appOrigin;
  try {
    const parsedAppUrl = new URL(appUrl);
    if (parsedAppUrl.protocol !== 'https:' || parsedAppUrl.username || parsedAppUrl.password) {
      throw new Error('Application URL must be a valid HTTPS origin.');
    }
    appOrigin = parsedAppUrl.origin;
  } catch {
    console.error('NEXT_PUBLIC_APP_URL must be set to a valid HTTPS application URL.');
    process.exitCode = 1;
    return;
  }

  try {
    await setupBotCommands();
    const webhookUrl = new URL('/api/bot/webhook', appOrigin).toString();
    await bot.telegram.setWebhook(webhookUrl, { secret_token: secret });
    const info = await bot.telegram.getWebhookInfo();
    console.log('Telegram webhook configured:', {
      url: info.url,
      hasCustomCertificate: info.has_custom_certificate,
      pendingUpdateCount: info.pending_update_count
    });
  } catch (error) {
    console.error('Telegram webhook setup failed:', error.message);
    process.exitCode = 1;
  }
}

setupBot();
