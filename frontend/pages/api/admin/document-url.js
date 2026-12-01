import { supabaseAdmin, isSupabaseAdminConfigured } from '../../../lib/supabaseAdmin';

const PRIVATE_BUCKETS = new Set([
  'agent-documents', 'digital-ids', 'applications', 'registration-docs',
  'vendor-documents', 'vendor-ids', 'vendor-licenses', 'verification-docs'
]);

function extractObject(input) {
  if (typeof input !== 'string' || input.length > 4096) return null;
  try {
    const url = new URL(input);
    const configuredUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (!configuredUrl || url.origin !== new URL(configuredUrl).origin) return null;
    const marker = '/storage/v1/object/';
    const index = url.pathname.indexOf(marker);
    if (index < 0) return null;
    const remainder = url.pathname.slice(index + marker.length);
    const parts = remainder.split('/');
    if (parts[0] !== 'public' && parts[0] !== 'sign' && parts[0] !== 'authenticated') return null;
    const bucket = parts[1];
    const path = parts.slice(2).map(decodeURIComponent).join('/');
    if (!PRIVATE_BUCKETS.has(bucket) || !path || path.includes('..')) return null;
    return { bucket, path };
  } catch {
    return null;
  }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  if (!isSupabaseAdminConfigured() || !supabaseAdmin) {
    return res.status(503).json({ error: 'Secure document service unavailable' });
  }

  const authorization = req.headers.authorization || '';
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  if (!token) return res.status(401).json({ error: 'Authentication required' });

  const { data: authData, error: authError } = await supabaseAdmin.auth.getUser(token);
  if (authError || !authData?.user) return res.status(401).json({ error: 'Invalid session' });

  const userId = authData.user.id;
  const object = extractObject(req.body?.documentUrl);
  if (!object) return res.status(400).json({ error: 'Unsupported document reference' });

  const { data: storedObject, error: objectError } = await supabaseAdmin
    .schema('storage').from('objects')
    .select('owner')
    .eq('bucket_id', object.bucket)
    .eq('name', object.path)
    .maybeSingle();
  if (objectError) throw objectError;
  if (!storedObject) return res.status(404).json({ error: 'Document unavailable' });

  const isOwner = storedObject.owner === userId;
  if (!isOwner) {
    const { data: adminRecord, error: adminError } = await supabaseAdmin
      .from('admins').select('user_id').eq('user_id', userId).eq('is_active', true).maybeSingle();
    if (adminError) throw adminError;
    if (!adminRecord) return res.status(403).json({ error: 'Document access denied' });
  }

  const { data, error } = await supabaseAdmin.storage
    .from(object.bucket)
    .createSignedUrl(object.path, 300);
  if (error || !data?.signedUrl) {
    console.error('Admin document signing failed:', error);
    return res.status(404).json({ error: 'Document unavailable' });
  }
  return res.status(200).json({ signedUrl: data.signedUrl, expiresIn: 300 });
}
