export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  return res.status(410).json({
    error: 'Chapa payments are disabled. Use bank transfer or Telebirr and submit your payment screenshot.'
  });
}
