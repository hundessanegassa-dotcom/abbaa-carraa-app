import { getSupabaseAdmin, getAuthenticatedUser } from '../../../../lib/server/paymentSecurity';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Please sign in again' });

    const amount = Number(req.body?.amount);
    const paymentMethod = String(req.body?.paymentMethod || '');
    const accountNumber = String(req.body?.accountNumber || '').trim();
    const accountName = String(req.body?.accountName || '').trim();
    const accountPhone = String(req.body?.accountPhone || '').trim();

    if (!Number.isFinite(amount) || amount < 100 ||
        !['telebirr', 'bank_transfer'].includes(paymentMethod) ||
        (paymentMethod === 'telebirr' && !/^\+?[0-9]{9,15}$/.test(accountPhone)) ||
        (paymentMethod === 'bank_transfer' && accountNumber.length < 4)) {
      return res.status(400).json({ error: 'Enter a valid amount and payout account' });
    }

    const admin = getSupabaseAdmin();
    const { data, error } = await admin.rpc('request_agent_withdrawal', {
      p_user_id: user.id,
      p_amount: amount,
      p_payment_method: paymentMethod,
      p_account_number: accountNumber || null,
      p_account_name: accountName || null,
      p_account_phone: accountPhone || null
    });
    if (error) {
      const message = String(error.message || '');
      if (/exceeds available|approved agent|required|invalid withdrawal|full withdrawal amount/i.test(message)) {
        return res.status(409).json({ error: message });
      }
      throw error;
    }
    return res.status(200).json(data);
  } catch (error) {
    console.error('Agent withdrawal request failed:', error);
    return res.status(503).json({ error: 'Withdrawal request could not be submitted' });
  }
}
