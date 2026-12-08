import crypto from 'crypto';
import sharp from 'sharp';
import QRCode from 'qrcode';
import { getSupabaseAdmin, getAuthenticatedUser } from '../../lib/server/paymentSecurity';

const escapeXml = value => String(value ?? '').replace(/[&<>\"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', "'": '&apos;' }[ch]));

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in to access your ticket' });
    const participantId = String(req.body?.participantId || req.body?.contributionId || '');
    const programType = String(req.body?.programType || 'regular').toLowerCase();
    if (!/^[0-9a-f-]{36}$/i.test(participantId)) return res.status(400).json({ error: 'A valid participation record ID is required' });

    const admin = getSupabaseAdmin();
    let record;
    let poolName;
    let amount;
    let seats;
    let ticketNumber;
    let ticketToken;
    let updateTable;
    let prizeAmount = 0;

    if (programType === 'regular') {
      const { data: contribution, error: contributionError } = await admin.from('contributions')
        .select('id,user_id,amount,status,ticket_number,ticket_token,verified_at,pool_id,seat_numbers')
        .eq('id', participantId).eq('user_id', user.id).maybeSingle();
      if (contributionError) throw contributionError;

      if (contribution && contribution.status === 'completed') {
        const { data: pool, error: poolError } = await admin.from('pools')
          .select('name,prize_name,target_amount,cash_equivalent_value').eq('id', contribution.pool_id).single();
        if (poolError) throw poolError;
        record = contribution;
        poolName = pool.prize_name || pool.name || 'PrizeHub pool';
        prizeAmount = Number(pool.cash_equivalent_value || pool.target_amount || 0);
        amount = contribution.amount;
        seats = contribution.seat_numbers || [];
        ticketNumber = contribution.ticket_number;
        ticketToken = contribution.ticket_token;
        updateTable = 'contributions';
      } else {
        const { data: legacy, error: legacyError } = await admin.from('regular_pool_participants')
          .select('*').eq('id', participantId).eq('user_id', user.id).maybeSingle();
        if (legacyError) throw legacyError;
        if (!legacy || legacy.payment_status !== 'verified') {
          return res.status(403).json({ error: 'A verified payment is required before a ticket can be issued' });
        }
        record = legacy;
        poolName = legacy.pool_name || 'PrizeHub regular pool';
        amount = legacy.contribution_amount;
        prizeAmount = Number(legacy.prize_amount || 0);
        seats = legacy.seat_numbers || [];
        ticketNumber = legacy.ticket_number;
        ticketToken = legacy.ticket_token;
        updateTable = 'regular_pool_participants';
      }
    } else if (programType === 'city' || programType === 'merkato') {
      const table = programType === 'city' ? 'city_vip_participants' : 'merkato_vip_participants';
      const { data, error } = await admin.from(table)
        .select('*').eq('id', participantId).eq('user_id', user.id).maybeSingle();
      if (error) throw error;
      if (!data || data.payment_status !== 'verified') {
        return res.status(403).json({ error: 'Your payment must be verified by the platform before a ticket can be issued' });
      }
      record = data;
      poolName = programType === 'city'
        ? (data.city || 'City') + ' City VIP ' + (data.pool_type || data.tier || '')
        : 'Merkato VIP ' + (data.tier || '');
      amount = data.contribution_amount;
      prizeAmount = Number(data.cash_equivalent_value || data.prize_amount || 0);
      seats = data.seat_numbers || [];
      ticketNumber = data.ticket_number;
      ticketToken = data.ticket_token;
      updateTable = table;
    } else if (programType === 'shop') {
      const { data, error } = await admin.from('shop_tickets')
        .select('id,user_id,shop_id,seat_number,contribution_amount,payment_status,ticket_number,ticket_token,verified_at')
        .eq('id', participantId).eq('user_id', user.id).maybeSingle();
      if (error) throw error;
      if (!data || data.payment_status !== 'verified') {
        return res.status(403).json({ error: 'Shop ticket is available only after verified payment' });
      }
      const { data: shop, error: shopError } = await admin.from('shops')
        .select('shop_name').eq('id', data.shop_id).single();
      if (shopError) throw shopError;
      record = data;
      poolName = shop.shop_name;
      amount = data.contribution_amount;
      prizeAmount = Number(data.cash_equivalent_value || data.prize_amount || 0);
      seats = [data.seat_number];
      ticketNumber = data.ticket_number;
      ticketToken = data.ticket_token;
      updateTable = 'shop_tickets';
    } else {
      return res.status(400).json({ error: 'Unsupported ticket program' });
    }

    if (!ticketToken) {
      ticketNumber = 'PH-' + crypto.randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase();
      ticketToken = crypto.randomUUID();
    } else if (!ticketNumber) {
      ticketNumber = 'PH-' + crypto.randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase();
    }

    if (!record.ticket_token || !record.ticket_number) {
      const { error: updateError } = await admin.from(updateTable).update({
        ticket_number: ticketNumber,
        ticket_token: ticketToken,
        verified_at: record.verified_at || new Date().toISOString()
      }).eq('id', participantId).eq('user_id', user.id);
      if (updateError) throw updateError;
    }

    const requestOrigin = req.headers.origin && /^https?:\/\//i.test(req.headers.origin)
      ? req.headers.origin
      : ((req.headers['x-forwarded-proto'] || 'https') + '://' + req.headers.host);
    const appOrigin = String(process.env.NEXT_PUBLIC_APP_URL || requestOrigin).replace(/\/$/, '');
    const verifyUrl = appOrigin + '/api/tickets/verify?token=' + encodeURIComponent(ticketToken);
    const qr = await QRCode.toDataURL(verifyUrl, { width: 260, margin: 2, errorCorrectionLevel: 'H' });
    const qrBase64 = qr.split(',')[1];
    const safePool = escapeXml(poolName);
    const safeTicket = escapeXml(ticketNumber);
    const safeSeats = escapeXml((seats || []).join(', ') || 'Not listed');
    const safeAmount = Number(amount || 0).toLocaleString('en-US');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900" viewBox="0 0 600 900"><rect width="600" height="900" rx="32" fill="#f8fafc"/><rect x="18" y="18" width="564" height="864" rx="26" fill="white" stroke="#0f766e" stroke-width="5"/><rect x="18" y="18" width="564" height="170" rx="24" fill="#0f766e"/><text x="300" y="82" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="34" font-weight="bold" fill="white">PRIZEHUB ETHIOPIA</text><text x="300" y="132" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="22" fill="white">VERIFIED PARTICIPATION TICKET</text><text x="300" y="260" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="20" fill="#64748b">POOL / PRIZE</text><text x="300" y="305" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="27" font-weight="bold" fill="#0f172a">${safePool}</text><text x="300" y="390" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="18" fill="#64748b">TICKET NUMBER</text><text x="300" y="435" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="30" font-weight="bold" fill="#0f766e">${safeTicket}</text><text x="300" y="505" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="18" fill="#64748b">SEATS: ${safeSeats}</text><text x="300" y="550" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="28" font-weight="bold" fill="#0f172a">ETB ${safeAmount}</text><text x="300" y="845" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="17" fill="#64748b">Scan QR to verify ticket status</text></svg>`;
    const png = await sharp(Buffer.from(svg)).composite([{ input: Buffer.from(qrBase64, 'base64'), left: 190, top: 590 }]).png().toBuffer();
    const { data: profile } = await admin.from('profiles').select('full_name').eq('id', user.id).maybeSingle();
    const ticket = {
      ticketNumber,
      poolName,
      participantName: record.user_name || profile?.full_name || user.user_metadata?.full_name || user.email || 'Participant',
      seats: seats || [],
      amount: Number(amount || 0),
      prizeAmount,
      createdAt: record.created_at || record.verified_at || new Date().toISOString(),
      programType,
      qrCodeDataUrl: qr,
      verificationUrl: verifyUrl
    };
    res.setHeader('Cache-Control', 'private, no-store');
    return res.status(200).json({ imageUrl: 'data:image/png;base64,' + png.toString('base64'), ticketNumber, ticket });
  } catch (error) {
    console.error('Ticket issuance failed:', error);
    return res.status(503).json({ error: 'Ticket service is unavailable until the payment and ticket migration is installed' });
  }
}
