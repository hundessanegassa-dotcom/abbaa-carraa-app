import crypto from 'crypto';
import { getSupabaseAdmin, getAuthenticatedUser } from '../../../lib/server/paymentSecurity';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  return res.status(410).json({
    error: 'Online Chapa checkout is temporarily disabled. Please use TeleBirr or CBE bank transfer and submit your payment screenshot and transaction reference.'
  });

  /* Retained below for controlled reactivation after payment-provider testing.

  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Please sign in before paying' });

    const { poolId, shopId, first_name, last_name, phone_number, seatNumbers } = req.body || {};
    if ((!poolId && !shopId) || (poolId && shopId) || !first_name || !phone_number) {
      return res.status(400).json({ error: 'Pool, first name, and phone number are required' });
    }
    const email = user.email;
    if (!email) return res.status(400).json({ error: 'Your account needs a verified email address for payment' });

    const phone = String(phone_number).replace(/\s+/g, '').replace(/^0+/, '');
    if (!/^\d{9,12}$/.test(phone)) return res.status(400).json({ error: 'Enter a valid phone number' });
    if (!process.env.NEXT_PUBLIC_APP_URL || !process.env.CHAPA_SECRET_KEY) {
      return res.status(503).json({ error: 'Payment service is not configured' });
    }

    const selectedSeats = Array.isArray(seatNumbers) ? seatNumbers.map(Number) : null;
    if (selectedSeats && (selectedSeats.some(n => !Number.isSafeInteger(n) || n < 1) || new Set(selectedSeats).size !== selectedSeats.length)) {
      return res.status(400).json({ error: 'Selected seat numbers are invalid' });
    }

    const admin = getSupabaseAdmin();
    const isShopPayment = Boolean(shopId);
    const txRef = (isShopPayment ? 'PHS-' : 'PH-') + crypto.randomUUID();
    const { data: reservation, error: reserveError } = isShopPayment
      ? await admin.rpc('create_pending_shop_payment', {
          p_tx_ref: txRef, p_user_id: user.id, p_shop_id: shopId, p_seat_numbers: selectedSeats
        })
      : await admin.rpc('create_pending_chapa_payment', {
          p_tx_ref: txRef, p_user_id: user.id, p_pool_id: poolId, p_seat_numbers: selectedSeats
        });
    if (reserveError) {
      return res.status(409).json({ error: reserveError.message || 'Unable to reserve a seat' });
    }

    const response = await fetch('https://api.chapa.co/v1/transaction/initialize', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + process.env.CHAPA_SECRET_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        amount: String(reservation.amount),
        currency: 'ETB',
        email,
        first_name: String(first_name).slice(0, 80),
        last_name: String(last_name || '').slice(0, 80),
        phone_number: phone,
        tx_ref: txRef,
        callback_url: process.env.NEXT_PUBLIC_APP_URL + '/api/chapa/callback',
        return_url: process.env.NEXT_PUBLIC_APP_URL + '/payment/verify?tx_ref=' + encodeURIComponent(txRef),
        customization: {
          title: String(reservation.pool_name || 'PrizeHub pool').slice(0, 80),
          description: 'Verified contribution for PrizeHub Ethiopia'
        }
      })
    });
    const payload = await response.json();
    const checkoutUrl = payload?.data?.checkout_url;
    if (!response.ok || !checkoutUrl) {
      await admin.from(isShopPayment ? 'shop_payment_transactions' : 'payment_transactions').update({ status: 'failed', provider_payload: payload }).eq('tx_ref', txRef);
      return res.status(502).json({ error: payload?.message || 'Chapa could not initialize payment' });
    }

    const { error: updateError } = await admin.from(isShopPayment ? 'shop_payment_transactions' : 'payment_transactions')
      .update({ checkout_url: checkoutUrl })
      .eq('tx_ref', txRef);
    if (updateError) return res.status(500).json({ error: 'Payment reservation was created but checkout could not be saved' });

    return res.status(200).json({ success: true, checkout_url: checkoutUrl, tx_ref: txRef, amount: reservation.amount, seat_numbers: reservation.seat_numbers });
  } catch (error) {
    console.error('Chapa initialization failed:', error);
    return res.status(error.status || 500).json({ error: error.message || 'Payment initialization failed' });
  }
}

  */
