import { getSupabaseAdmin } from '../../../lib/server/paymentSecurity';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const email = String(req.body?.email || '').trim().toLowerCase();
  const name = String(req.body?.name || '').trim().slice(0, 100);
  if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
    return res.status(400).json({ error: 'Enter a valid email address' });
  }

  try {
    const admin = getSupabaseAdmin();
    const { data: existing, error: lookupError } = await admin
      .from('newsletter_subscribers')
      .select('id,is_active')
      .eq('email', email)
      .maybeSingle();
    if (lookupError) throw lookupError;

    const now = new Date().toISOString();
    const userAgent = String(req.headers['user-agent'] || '').slice(0, 500);
    const forwardedFor = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim().slice(0, 100) || null;

    if (existing?.is_active) {
      return res.status(200).json({ success: true, alreadySubscribed: true });
    }

    if (existing) {
      const { error: updateError } = await admin
        .from('newsletter_subscribers')
        .update({
          name: name || null,
          is_active: true,
          subscribed_at: now,
          subscribed_from: 'newsletter_widget',
          user_agent,
          ip_address: forwardedFor
        })
        .eq('id', existing.id);
      if (updateError) throw updateError;
      return res.status(200).json({ success: true, resubscribed: true });
    }

    const { error: insertError } = await admin
      .from('newsletter_subscribers')
      .insert({
        email,
        name: name || null,
        subscribed_from: 'newsletter_widget',
        subscribed_at: now,
        is_active: true,
        user_agent: userAgent,
        ip_address: forwardedFor
      });
    if (insertError) {
      if (insertError.code === '23505') {
        return res.status(200).json({ success: true, alreadySubscribed: true });
      }
      throw insertError;
    }

    return res.status(201).json({ success: true, alreadySubscribed: false });
  } catch (error) {
    console.error('Newsletter subscription failed:', error);
    return res.status(503).json({ error: 'Newsletter subscription is temporarily unavailable. Please try again.' });
  }
}
