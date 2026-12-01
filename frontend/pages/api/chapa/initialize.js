export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  return res.status(410).json({
    error: 'Chapa checkout is temporarily unavailable. Please pay using TeleBirr or CBE bank transfer, then submit your payment screenshot for administrator verification.'
  });
}
