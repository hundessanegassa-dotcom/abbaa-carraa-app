import { createClient } from '@supabase/supabase-js';

export function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) throw new Error('Server database credentials are not configured');
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  });
}

export async function getAuthenticatedUser(req) {
  const authorization = req.headers.authorization || '';
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : null;
  if (!token) return null;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) throw new Error('Supabase public credentials are not configured');
  const client = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await client.auth.getUser(token);
  if (error || !data?.user) return null;
  return data.user;
}

export async function verifyChapaTransaction(txRef) {
  if (!process.env.CHAPA_SECRET_KEY) throw new Error('Chapa server key is not configured');
  const response = await fetch('https://api.chapa.co/v1/transaction/verify/' + encodeURIComponent(txRef), {
    method: 'GET',
    headers: { Authorization: 'Bearer ' + process.env.CHAPA_SECRET_KEY }
  });
  const payload = await response.json();
  if (!response.ok || !payload?.data) {
    const error = new Error('Chapa could not verify this transaction');
    error.status = 502;
    throw error;
  }
  return payload.data;
}

export async function finalizeVerifiedPayment(admin, txRef, providerData) {
  const rpcName = txRef.startsWith('PHS-') ? 'finalize_shop_chapa_payment' : 'finalize_chapa_payment';
  const { data, error } = await admin.rpc(rpcName, {
    p_tx_ref: txRef,
    p_provider_status: providerData.status,
    p_provider_amount: Number(providerData.amount),
    p_provider_currency: providerData.currency,
    p_provider_reference: providerData.reference || providerData.tx_ref || txRef,
    p_provider_payload: providerData
  });
  if (error) throw error;
  return data;
}
