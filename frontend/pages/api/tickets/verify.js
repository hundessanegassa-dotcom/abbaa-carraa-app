import { getSupabaseAdmin } from '../../../lib/server/paymentSecurity';
export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const token = String(req.query?.token || '');
  if (!/^[0-9a-f-]{36}$/i.test(token)) return res.status(400).json({ valid: false, error: 'Invalid ticket token' });
  try {
    const admin = getSupabaseAdmin();
    const { data, error } = await admin.rpc('get_ticket_verification', { p_ticket_token: token });
    if (error) throw error;
    const result = Array.isArray(data) ? data[0] : data;
    if (!result?.valid) return res.status(404).json({ valid: false, error: 'Ticket not found or not verified' });
    return res.status(200).json(result);
  } catch (error) {
    console.error('Ticket verification failed:', error);
    return res.status(503).json({ valid: false, error: 'Ticket verification service is unavailable' });
  }
}