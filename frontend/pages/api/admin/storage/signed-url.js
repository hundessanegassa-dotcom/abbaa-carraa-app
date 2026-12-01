import { getSupabaseAdmin, getAuthenticatedUser } from '../../../../lib/server/paymentSecurity';

const ALLOWED_BUCKETS = new Set([
  'payment-proofs',
  'agent-documents',
  'verification-docs',
  'vendor-documents',
  'vendor-ids',
  'vendor-licenses',
  'registration-docs',
  'digital-ids'
]);

function getObjectPath(value, bucket) {
  if (typeof value !== 'string' || !value || value.length > 3000) return null;
  if (!/^https:\/\//i.test(value)) return value.startsWith('/') || value.includes('..') ? null : value;

  try {
    const url = new URL(value);
    const marker = `/storage/v1/object/public/${bucket}/`;
    const signedMarker = `/storage/v1/object/sign/${bucket}/`;
    const index = url.pathname.indexOf(marker);
    const signedIndex = url.pathname.indexOf(signedMarker);
    const start = index >= 0 ? index + marker.length : signedIndex >= 0 ? signedIndex + signedMarker.length : -1;
    if (start < 0) return null;
    return decodeURIComponent(url.pathname.slice(start));
  } catch {
    return null;
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in required' });

    const admin = getSupabaseAdmin();
    const { data: adminRecord, error: adminError } = await admin.from('admins')
      .select('user_id').eq('user_id', user.id).eq('is_active', true).maybeSingle();
    if (adminError) throw adminError;
    const { data: profile, error: profileError } = await admin.from('profiles')
      .select('role').eq('id', user.id).maybeSingle();
    if (profileError) throw profileError;
    if (!adminRecord && profile?.role !== 'admin') {
      return res.status(403).json({ error: 'Administrator access required' });
    }

    const bucket = String(req.body?.bucket || '');
    if (!ALLOWED_BUCKETS.has(bucket)) return res.status(400).json({ error: 'Unsupported document bucket' });
    const path = getObjectPath(req.body?.path, bucket);
    if (!path || path.startsWith('/') || path.split('/').some(part => part === '..')) {
      return res.status(400).json({ error: 'Invalid document path' });
    }

    const { data, error } = await admin.storage.from(bucket).createSignedUrl(path, 3600);
    if (error) throw error;
    return res.status(200).json({ signedUrl: data.signedUrl, expiresIn: 3600 });
  } catch (error) {
    console.error('Admin signed document URL failed:', error);
    return res.status(503).json({ error: 'Could not open this document. Please try again.' });
  }
}
