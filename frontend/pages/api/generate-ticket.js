import sharp from 'sharp';
import QRCode from 'qrcode';
import { getSupabaseAdmin, getAuthenticatedUser } from '../../lib/server/paymentSecurity';

const escapeXml = value => String(value ?? '').replace(/[&<>\"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', "'": '&apos;' }[ch]));

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in to access your ticket' });
    const contributionId = String(req.body?.contributionId || '');
    if (!/^[0-9a-f-]{36}$/i.test(contributionId)) return res.status(400).json({ error: 'A valid contribution ID is required' });
    const admin = getSupabaseAdmin();
    const { data: contribution, error } = await admin.from('contributions').select('id,user_id,amount,status,ticket_number,ticket_token,verified_at,pool_id,seat_numbers').eq('id', contributionId).eq('user_id', user.id).maybeSingle();
    if (error) throw error;
    if (!contribution || contribution.status !== 'completed' || !contribution.ticket_token || !contribution.ticket_number) return res.status(403).json({ error: 'A verified payment is required before a ticket can be issued' });
    const { data: pool, error: poolError } = await admin.from('pools').select('name,prize_name,target_amount').eq('id', contribution.pool_id).single();
    if (poolError) throw poolError;
    const verifyUrl = process.env.NEXT_PUBLIC_APP_URL + '/api/tickets/verify?token=' + encodeURIComponent(contribution.ticket_token);
    const qr = await QRCode.toDataURL(verifyUrl, { width: 260, margin: 2, errorCorrectionLevel: 'H' });
    const qrBase64 = qr.split(',')[1];
    const poolName = escapeXml(pool.prize_name || pool.name || 'PrizeHub pool');
    const ticketNo = escapeXml(contribution.ticket_number);
    const paidAmount = Number(contribution.amount).toLocaleString('en-US');
    const seats = escapeXml((contribution.seat_numbers || []).join(', ') || 'Not listed');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900" viewBox="0 0 600 900"><rect width="600" height="900" rx="32" fill="#f8fafc"/><rect x="18" y="18" width="564" height="864" rx="26" fill="white" stroke="#0f766e" stroke-width="5"/><rect x="18" y="18" width="564" height="170" rx="24" fill="#0f766e"/><text x="300" y="82" text-anchor="middle" font-family="Arial" font-size="34" font-weight="bold" fill="white">PRIZEHUB ETHIOPIA</text><text x="300" y="132" text-anchor="middle" font-family="Arial" font-size="22" fill="white">VERIFIED PARTICIPATION TICKET</text><text x="300" y="260" text-anchor="middle" font-family="Arial" font-size="20" fill="#64748b">POOL / PRIZE</text><text x="300" y="305" text-anchor="middle" font-family="Arial" font-size="27" font-weight="bold" fill="#0f172a">${poolName}</text><text x="300" y="390" text-anchor="middle" font-family="Arial" font-size="18" fill="#64748b">TICKET NUMBER</text><text x="300" y="435" text-anchor="middle" font-family="Arial" font-size="30" font-weight="bold" fill="#0f766e">${ticketNo}</text><text x="300" y="505" text-anchor="middle" font-family="Arial" font-size="18" fill="#64748b">${seats}</text><text x="300" y="550" text-anchor="middle" font-family="Arial" font-size="28" font-weight="bold" fill="#0f172a">ETB ${paidAmount}</text><image x="190" y="590" width="220" height="220" href="data:image/png;base64,${qrBase64}"/><text x="300" y="845" text-anchor="middle" font-family="Arial" font-size="17" fill="#64748b">Scan QR to verify ticket status</text></svg>`;
    const png = await sharp(Buffer.from(svg)).png().toBuffer();
    res.setHeader('Cache-Control', 'private, no-store');
    return res.status(200).json({ imageUrl: 'data:image/png;base64,' + png.toString('base64'), ticketNumber: contribution.ticket_number });
  } catch (error) {
    console.error('Ticket issuance failed:', error);
    return res.status(503).json({ error: 'Ticket service is unavailable until the payment and ticket migration is installed' });
  }
}