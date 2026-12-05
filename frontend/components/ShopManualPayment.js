import { useState } from 'react';
import { supabase } from '../lib/supabase';
import toast from 'react-hot-toast';

export default function ShopManualPayment({ shop, mode = 'tickets', seatNumbers = [], onSuccess }) {
  const [busy, setBusy] = useState(false);
  const [reservation, setReservation] = useState(null);
  const [paymentMethod, setPaymentMethod] = useState('telebirr');
  const [file, setFile] = useState(null);
  const [acceptedRules, setAcceptedRules] = useState(false);

  const amount = mode === 'fee'
    ? Number(shop?.platform_fee_amount || shop?.platform_fee_due || 0)
    : Number(reservation?.amount || (seatNumbers.length * Number(shop?.contribution_amount || 0) * (1 + Number(shop?.customer_commission_rate || 0) / 100)));

  const submit = async () => {
    if (busy) return;
    if (!shop?.id || !file) { toast.error('Choose a payment screenshot first'); return; }
    if (mode === 'tickets' && !acceptedRules) { toast.error('Read and accept the Independent Shop Rules before continuing'); return; }
    setBusy(true);
    try {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session?.user?.id || !session.access_token) throw new Error('Please sign in again');
      if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
        throw new Error('Upload a JPG, PNG or WEBP screenshot up to 5 MB');
      }

      let ticketIds = reservation?.ticket_ids || [];
      if (mode === 'tickets') {
        const acceptanceResponse = await fetch('/api/shops/accept-rules', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
          body: JSON.stringify({ shopId: shop.id, version: '2026-12-05-v1' })
        });
        const acceptanceResult = await acceptanceResponse.json();
        if (!acceptanceResponse.ok || !acceptanceResult.success) {
          throw new Error(acceptanceResult.error || 'Could not save Independent Shop Rules acceptance');
        }
      }
      if (mode === 'tickets' && !reservation) {
        const reserveResponse = await fetch('/api/shops/reserve', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
          body: JSON.stringify({ shopId: shop.id, seatNumbers })
        });
        const reserveResult = await reserveResponse.json();
        if (!reserveResponse.ok || !reserveResult.success) throw new Error(reserveResult.error || 'Could not reserve selected seats');
        ticketIds = reserveResult.ticket_ids || [];
        if (!ticketIds.length) throw new Error('No tickets were reserved');
        setReservation(reserveResult);
      }

      const extension = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
      const folder = mode === 'fee' ? 'shop-fees' : 'shop-payments';
      const proofPath = session.user.id + '/' + folder + '/' + shop.id + '/' + crypto.randomUUID() + '.' + extension;
      const { error: uploadError } = await supabase.storage.from('payment-proofs').upload(proofPath, file, {
        cacheControl: '3600', upsert: false, contentType: file.type
      });
      if (uploadError) throw uploadError;

      const endpoint = mode === 'fee' ? '/api/shops/fee-payment' : '/api/shops/payment-proof';
      const payload = mode === 'fee'
        ? { shopId: shop.id, paymentMethod, proofPath }
        : { shopId: shop.id, paymentMethod, proofPath, ticketIds };
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
        body: JSON.stringify(payload)
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || 'Payment proof submission failed');
      toast.success(mode === 'fee'
        ? 'Platform fee screenshot submitted. Sales remain paused until admin verification.'
        : 'Payment screenshot submitted. Seats are pending admin verification.');
      setFile(null);
      onSuccess?.(result);
    } catch (error) {
      console.error('Shop manual payment failed:', error);
      toast.error(error.message || 'Payment submission failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 rounded-xl border border-gray-200 bg-white p-4">
      <div className="rounded-lg bg-green-50 p-3 text-center">
        <p className="text-sm text-gray-600">{mode === 'fee' ? 'Platform fee due' : 'Total amount to transfer'}</p>
        <p className="text-2xl font-bold text-green-800">ETB {amount.toLocaleString()}</p>
        {mode === 'tickets' && <p className="text-xs text-gray-500">{seatNumbers.length} seat(s), including shop-selected customer commission</p>}
      </div>
      <div className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
        {shop.bank_name && <p><b>Bank:</b> {shop.bank_name}</p>}
        {shop.bank_account && <p><b>Account:</b> {shop.bank_account}</p>}
        {shop.bank_account_name && <p><b>Account name:</b> {shop.bank_account_name}</p>}
        {shop.telebirr_number && <p><b>Telebirr:</b> {shop.telebirr_number}</p>}
      </div>
      <div>
        <label className="mb-1 block text-sm font-medium">Payment method</label>
        <select value={paymentMethod} onChange={e => setPaymentMethod(e.target.value)} className="w-full rounded-lg border px-3 py-2">
          <option value="telebirr">Telebirr</option>
          <option value="bank_transfer">Bank transfer</option>
        </select>
      </div>
      <div>
        <label className="mb-1 block text-sm font-medium">Payment screenshot *</label>
        <input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => setFile(e.target.files?.[0] || null)} className="block w-full text-sm" />
        <p className="mt-1 text-xs text-gray-500">JPG, PNG or WEBP • maximum 5 MB. No transaction reference is required.</p>
      </div>
      {mode === 'tickets' && (
        <label className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
          <input type="checkbox" checked={acceptedRules} onChange={event => setAcceptedRules(event.target.checked)} className="mt-1 h-4 w-4" />
          <span>I have read and agree to the <a href="/independent-shop-rules" target="_blank" rel="noreferrer" className="font-semibold text-green-700 underline">Independent Shop Rules</a>. My acceptance will be saved with this shop and rules version before I reserve seats or submit payment.</span>
        </label>
      )}
      <button type="button" onClick={submit} disabled={busy || !file || (mode === 'tickets' && (!acceptedRules || !seatNumbers.length || seatNumbers.length > 50)) || amount <= 0}
        className="w-full rounded-lg bg-green-700 px-4 py-3 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">
        {busy ? 'Submitting securely…' : mode === 'fee' ? 'Submit fee payment screenshot' : reservation ? 'Submit payment screenshot' : 'Reserve seats and continue'}
      </button>
      <p className="text-xs text-gray-500">The admin verifies the screenshot before seats are marked paid. Do not pay outside the displayed shop payment instructions.</p>
    </div>
  );
}
