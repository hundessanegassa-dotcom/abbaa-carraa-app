import crypto from 'crypto';
import sharp from 'sharp';
import QRCode from 'qrcode';
import { bot } from '../../../lib/bot';
import { getSupabaseAdmin } from '../../../lib/server/paymentSecurity';

const escapeXml = value => String(value ?? '').replace(/[&<>\"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', "'": '&apos;' }[ch]));

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!process.env.TICKET_BOT_SECRET || req.headers.authorization !== 'Bearer ' + process.env.TICKET_BOT_SECRET) {
    return res.status(401).json({ error: 'Unauthorized ticket delivery request' });
  }

  try {
    const { telegramId, participantId, programType = 'regular' } = req.body || {};
    if (!telegramId || !participantId) return res.status(400).json({ error: 'Telegram ID and verified participant ID are required' });
    const admin = getSupabaseAdmin();
    const table = programType === 'city' ? 'city_vip_participants'
      : programType === 'merkato' ? 'merkato_vip_participants'
      : programType === 'regular' ? 'regular_pool_participants' : null;
    if (!table) return res.status(400).json({ error: 'Unsupported ticket program' });

    const { data: participant, error } = await admin.from(table).select('*').eq('id', participantId).maybeSingle();
    if (error) throw error;
    const verified = programType === 'regular'
      ? participant?.payment_status === 'verified'
      : participant?.payment_status === 'verified';
    if (!participant || !verified) return res.status(403).json({ error: 'Only verified participants can receive tickets' });

    let ticketNumber = participant.ticket_number || 'PH-' + crypto.randomUUID().slice(0, 12).toUpperCase();
    let ticketToken = participant.ticket_token || crypto.randomUUID();
    if (!participant.ticket_token || !participant.ticket_number) {
      const { error: updateError } = await admin.from(table).update({
        ticket_number: ticketNumber,
        ticket_token: ticketToken,
        verified_at: participant.verified_at || new Date().toISOString()
      }).eq('id', participantId);
      if (updateError) throw updateError;
    }

    const poolName = programType === 'city'
      ? (participant.city || 'City') + ' City VIP'
      : programType === 'merkato' ? 'Merkato VIP ' + (participant.tier || '') : (participant.pool_name || 'PrizeHub pool');
    const verifyUrl = process.env.NEXT_PUBLIC_APP_URL + '/api/tickets/verify?token=' + encodeURIComponent(ticketToken);
    const qr = await QRCode.toDataURL(verifyUrl, { width: 240, margin: 2, errorCorrectionLevel: 'H' });
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="850"><rect width="600" height="850" fill="#f8fafc"/><rect x="20" y="20" width="560" height="810" rx="28" fill="white" stroke="#0f766e" stroke-width="5"/><rect x="20" y="20" width="560" height="150" rx="24" fill="#0f766e"/><text x="300" y="82" text-anchor="middle" font-family="Arial" font-size="34" fill="white" font-weight="bold">PRIZEHUB ETHIOPIA</text><text x="300" y="125" text-anchor="middle" font-family="Arial" font-size="22" fill="white">VERIFIED TICKET</text><text x="300" y="250" text-anchor="middle" font-family="Arial" font-size="24" fill="#111827">${escapeXml(poolName)}</text><text x="300" y="340" text-anchor="middle" font-family="Arial" font-size="28" fill="#0f766e">${escapeXml(ticketNumber)}</text><text x="300" y="405" text-anchor="middle" font-family="Arial" font-size="20" fill="#334155">Seats: ${escapeXml((participant.seat_numbers || []).join(', '))}</text><text x="300" y="465" text-anchor="middle" font-family="Arial" font-size="22" fill="#111827">ETB ${Number(participant.contribution_amount || participant.amount || 0).toLocaleString()}</text><image x="180" y="510" width="240" height="240" href="${qr}"/></svg>`;
    const imageBuffer = await sharp(Buffer.from(svg)).png().toBuffer();

    await bot.telegram.sendPhoto(telegramId, { source: imageBuffer }, {
      caption: `PrizeHub verified ticket #${ticketNumber}. Scan the QR code to verify it.`
    });
    await admin.from('ticket_delivery_logs').insert({
      ticket_number: ticketNumber,
      delivery_type: 'telegram',
      delivered_to: String(telegramId),
      success: true,
      metadata: { programType }
    });
    return res.status(200).json({ success: true });
  } catch (error) {
    console.error('Verified Telegram ticket delivery failed:', error);
    return res.status(500).json({ error: 'Ticket delivery failed' });
  }
}
