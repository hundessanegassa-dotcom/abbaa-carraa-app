// Production-only Telegram webhook registration.
// Uses Node's built-in fetch so this script does not depend on importing
// Next.js-transpiled application modules or extensionless ESM imports.
async function telegramRequest(method, token, payload) {
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });

  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error(`Telegram ${method} returned an unreadable response (HTTP ${response.status}).`);
  }

  if (!response.ok || result?.ok !== true) {
    const description = typeof result?.description === 'string'
      ? result.description.slice(0, 240)
      : `HTTP ${response.status}`;
    throw new Error(`Telegram ${method} failed: ${description}`);
  }
  return result.result;
}

async function setupBot() {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  const configuredUrl = process.env.NEXT_PUBLIC_APP_URL;

  if (!token) {
    console.error('Telegram webhook setup skipped: TELEGRAM_BOT_TOKEN is missing.');
    process.exitCode = 1;
    return;
  }
  if (!secret || !/^[A-Za-z0-9_-]{32,256}$/.test(secret)) {
    console.error('Telegram webhook setup skipped: TELEGRAM_WEBHOOK_SECRET must be a random 32-256 character value.');
    process.exitCode = 1;
    return;
  }

  let appOrigin;
  try {
    const parsed = new URL(configuredUrl);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
      throw new Error('Invalid application URL.');
    }
    appOrigin = parsed.origin;
  } catch {
    console.error('Telegram webhook setup skipped: NEXT_PUBLIC_APP_URL must be a valid HTTPS URL.');
    process.exitCode = 1;
    return;
  }

  const webhookUrl = new URL('/api/bot/webhook', appOrigin).toString();
  const commands = [
    { command: 'start', description: 'Start Abbaa Carraa' },
    { command: 'menu', description: 'Open the main menu' },
    { command: 'login', description: 'Login to Abbaa Carraa' },
    { command: 'help', description: 'Get help' }
  ];

  try {
    await telegramRequest('setMyCommands', token, { commands });
    await telegramRequest('setWebhook', token, {
      url: webhookUrl,
      secret_token: secret,
      drop_pending_updates: false
    });
    const info = await telegramRequest('getWebhookInfo', token, {});
    if (info.url !== webhookUrl) {
      throw new Error('Telegram did not confirm the expected production webhook URL.');
    }
    console.log('Telegram webhook registration verified:', {
      host: appOrigin,
      path: '/api/bot/webhook',
      pendingUpdateCount: info.pending_update_count || 0,
      hasLastError: Boolean(info.last_error_message)
    });
    if (info.last_error_message) {
      console.warn('Telegram reports a webhook delivery issue:', String(info.last_error_message).slice(0, 240));
    }
  } catch (error) {
    console.error('Telegram webhook setup failed:', error.message);
    process.exitCode = 1;
  }
}

setupBot();
