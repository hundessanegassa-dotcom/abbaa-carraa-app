import { getSupabaseAdmin, getAuthenticatedUser } from '../../../../lib/server/paymentSecurity';

async function isAdmin(admin, userId) {
  const { data: record, error } = await admin.from('admins')
    .select('user_id').eq('user_id', userId).eq('is_active', true).maybeSingle();
  if (error) throw error;
  return !!record;
}

function getPaymentProofPath(value) {
  if (!value || typeof value !== 'string') return null;
  const marker = '/storage/v1/object/public/payment-proofs/';
  const privateMarker = '/storage/v1/object/sign/payment-proofs/';
  try {
    const url = new URL(value);
    const markerIndex = url.pathname.indexOf(marker);
    const privateIndex = url.pathname.indexOf(privateMarker);
    if (markerIndex >= 0) {
      return decodeURIComponent(url.pathname.slice(markerIndex + marker.length));
    }
    if (privateIndex >= 0) {
      return decodeURIComponent(url.pathname.slice(privateIndex + privateMarker.length).split('?')[0]);
    }
  } catch (_) {
    // The database may contain an object path rather than a URL.
  }
  if (value.startsWith('payments/')) return value;
  const segments = value.split('/');
  if (segments.length >= 2 &&
      /^[0-9a-f-]{36}$/i.test(segments[0]) &&
      segments.every(part => part && part !== '.' && part !== '..') &&
      !value.includes(String.fromCharCode(92))) return value;
  return null;
}

async function attachPrivateProofUrls(admin, rows) {
  return Promise.all((rows || []).map(async row => {
    const path = getPaymentProofPath(row.payment_proof_url);
    if (!path) return { ...row, payment_proof_url: null };
    const { data, error } = await admin.storage
      .from('payment-proofs')
      .createSignedUrl(path, 10 * 60);
    if (error || !data?.signedUrl) {
      console.error('Could not sign payment proof URL:', error?.message || 'No signed URL');
      return { ...row, payment_proof_url: null };
    }
    return { ...row, payment_proof_url: data.signedUrl };
  }));
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in required' });
    const admin = getSupabaseAdmin();
    if (!(await isAdmin(admin, user.id))) return res.status(403).json({ error: 'Platform Admin access required' });
    const type = String(req.query?.type || '');
    const tables = {
      merkato: ['merkato_vip_participants', '*'],
      city: ['city_vip_participants', '*'],
      regular: ['regular_pool_participants', '*']
    };
    if (!tables[type]) return res.status(400).json({ error: 'Unknown payment category' });
    const [table, selection] = tables[type];
    const { data, error } = await admin.from(table).select(selection).order('created_at', { ascending: false }).limit(1000);
    if (error) throw error;
    const securedData = await attachPrivateProofUrls(admin, data || []);
    return res.status(200).json({ data: securedData });
  } catch (error) {
    console.error('Admin payment list failed:', error);
    return res.status(503).json({ error: 'Payment review data is unavailable' });
  }
}
