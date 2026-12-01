// Telegram webhook endpoint. Requests are accepted only with Telegram's configured secret.
import { timingSafeEqual } from 'crypto';
import { bot, setupBotCommands, handleBotMessages } from '../../../lib/bot';

let isBotSetup = false;

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
  const suppliedSecret = req.headers['x-telegram-bot-api-secret-token'];
  const expectedBytes = typeof expectedSecret === 'string' ? Buffer.from(expectedSecret, 'utf8') : Buffer.alloc(0);
  const suppliedBytes = typeof suppliedSecret === 'string' ? Buffer.from(suppliedSecret, 'utf8') : Buffer.alloc(0);
  const validConfiguredSecret =
    typeof expectedSecret === 'string' &&
    /^[A-Za-z0-9_-]{32,256}$/.test(expectedSecret);

  if (
    !validConfiguredSecret ||
    suppliedBytes.length !== expectedBytes.length ||
    !timingSafeEqual(suppliedBytes, expectedBytes)
  ) {
    return res.status(401).json({ error: 'Unauthorized webhook request' });
  }

  if (!bot) return res.status(503).json({ error: 'Telegram bot is unavailable' });

  try {
    if (!isBotSetup) {
      await setupBotCommands();
      await handleBotMessages();
      isBotSetup = true;
    }

    await bot.handleUpdate(req.body);
    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error('Telegram webhook processing failed:', error);
    return res.status(500).json({ ok: false });
  }
}
