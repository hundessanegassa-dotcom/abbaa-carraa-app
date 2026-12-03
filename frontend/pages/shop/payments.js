import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import Head from 'next/head';
import { supabase } from '../../lib/supabase';

export default function ShopPaymentReviews() {
  const router = useRouter();
  const [session, setSession] = useState(null);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [proof, setProof] = useState('');

  const load = useCallback(async token => {
    const response = await fetch('/api/shop/payments', { headers: { Authorization: 'Bearer ' + token } });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not load your shop payments');
    setRows(result.rows || []);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const { data: { session: current } } = await supabase.auth.getSession();
        if (!current?.access_token) { router.replace('/login'); return; }
        if (active) {
          setSession(current);
          await load(current.access_token);
        }
      } catch (e) { if (active) setError(e.message || 'Shop payment review unavailable'); }
      finally { if (active) setLoading(false); }
    })();
    return () => { active = false; };
  }, [router, load]);

  const verify = async (row, approved) => {
    if (!session?.access_token || busy) return;
    const action = approved ? 'approve' : 'reject';
    if (!window.confirm('Are you sure you want to ' + action + ' this payment for ' + row.shop.shop_name + '?')) return;
    const key = row.payment_proof_path;
    setBusy(key); setError('');
    try {
      const response = await fetch('/api/shop/verify-payment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
        body: JSON.stringify({ shopId: row.shop_id, ticketIds: row.ticket_ids, approved })
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || 'Payment verification failed');
      await load(session.access_token);
    } catch (e) { setError(e.message || 'Payment verification failed'); }
    finally { setBusy(''); }
  };

  return <>
    <Head><title>My Shop Payment Reviews | Abbaa Carraa</title></Head>
    <main className="min-h-screen bg-slate-50 p-4 md:p-8">
      <div className="mx-auto max-w-7xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h1 className="text-3xl font-extrabold">My Shop Payment Reviews</h1><p className="mt-1 text-slate-600">Only payments for shops you own appear here.</p></div>
          <button onClick={() => router.push('/shop/dashboard')} className="rounded-lg border bg-white px-4 py-2">Shop workspace</button>
        </div>
        {error && <p className="mt-4 rounded-lg bg-red-50 p-3 text-red-700">{error}</p>}
        {loading ? <p className="mt-8">Loading your shop payments…</p> : rows.length === 0 ?
          <div className="mt-8 rounded-xl border bg-white p-8 text-center text-slate-600">No payments are waiting for review in your shops.</div> :
          <div className="mt-6 grid gap-4">
            {rows.map(row => <section key={row.payment_proof_path} className="rounded-2xl border bg-white p-5 shadow-sm">
              <div className="flex flex-wrap justify-between gap-3">
                <div><h2 className="text-xl font-bold">{row.shop.shop_name}</h2><p className="text-sm text-slate-500">Participant: {row.participant?.full_name || row.user_id}</p><p className="text-xs text-slate-500">Submitted: {row.payment_submitted_at ? new Date(row.payment_submitted_at).toLocaleString() : '—'}</p></div>
                <div className="text-right"><div className="text-2xl font-extrabold">ETB {Number(row.amount).toLocaleString()}</div><div className="text-sm text-slate-500">{row.payment_method === 'telebirr' ? 'Telebirr' : 'Bank transfer'}</div></div>
              </div>
              <div className="mt-3 text-sm">Seats: <strong>{row.seat_numbers.join(', ')}</strong></div>
              <div className="text-xs text-slate-500">Tickets: {row.ticket_numbers.join(', ')}</div>
              <div className="mt-4 flex flex-wrap gap-2">
                {row.proof_url ? <button onClick={() => setProof(row.proof_url)} className="rounded-lg bg-blue-700 px-4 py-2 text-white">View payment screenshot</button> : <span className="text-sm text-red-600">Payment screenshot unavailable</span>}
                <button disabled={!!busy || !row.proof_url} onClick={() => verify(row, true)} className="rounded-lg bg-green-700 px-4 py-2 font-semibold text-white disabled:opacity-50">{busy === row.payment_proof_path ? 'Saving…' : 'Approve payment'}</button>
                <button disabled={!!busy} onClick={() => verify(row, false)} className="rounded-lg bg-red-700 px-4 py-2 font-semibold text-white disabled:opacity-50">Reject payment</button>
              </div>
            </section>)}
          </div>}
      </div>
    </main>
    {proof && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={() => setProof('')}><div className="max-h-[90vh] max-w-4xl rounded-xl bg-white p-3" onClick={e => e.stopPropagation()}><div className="mb-2 flex justify-end"><button onClick={() => setProof('')} className="rounded border px-3 py-1">Close</button></div><img src={proof} alt="Payment proof" className="max-h-[78vh] max-w-full object-contain"/></div></div>}
  </>;
}
