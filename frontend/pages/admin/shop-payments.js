import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import Head from 'next/head';
import { supabase } from '../../lib/supabase';

export default function AdminShopPayments() {
  const router = useRouter();
  const [session, setSession] = useState(null);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState(null);
  const [error, setError] = useState('');
  const [viewingProof, setViewingProof] = useState(null);

  const load = useCallback(async token => {
    const response = await fetch('/api/admin/shops/payment-list', {
      headers: { Authorization: 'Bearer ' + token }
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not load shop payments');
    setRows(result.rows || []);
  }, []);

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const { data: { session: current } } = await supabase.auth.getSession();
        if (!current?.access_token) { router.replace('/login'); return; }
        if (active) {
          setSession(current);
          await load(current.access_token);
        }
      } catch (e) {
        if (active) setError(e.message || 'Shop payment review unavailable');
      } finally {
        if (active) setLoading(false);
      }
    }
    init();
    return () => { active = false; };
  }, [router, load]);

  const verify = async (row, approved) => {
    if (!session?.access_token || busyKey) return;
    const action = approved ? 'approve' : 'reject';
    if (!window.confirm('Are you sure you want to ' + action + ' this shop payment?')) return;
    const key = row.payment_proof_path;
    setBusyKey(key);
    setError('');
    try {
      const response = await fetch('/api/admin/shops/verify-payment', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + session.access_token
        },
        body: JSON.stringify({ shopId: row.shop_id, ticketIds: row.ticket_ids, approved })
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || 'Payment verification failed');
      await load(session.access_token);
    } catch (e) {
      setError(e.message || 'Payment verification failed');
    } finally {
      setBusyKey(null);
    }
  };

  if (loading) return <div className="p-10">Loading shop payment reviews…</div>;

  return (
    <>
      <Head><title>Shop Ticket Payments | Admin</title></Head>
      <main className="min-h-screen bg-slate-50 p-4 md:p-8">
        <div className="mx-auto max-w-7xl">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-3xl font-extrabold">Independent Shop Ticket Payments</h1>
              <p className="mt-1 text-slate-600">Review bank-transfer and Telebirr screenshots before activating shop seats</p>
            </div>
            <div className="flex gap-2">
              <button onClick={() => router.push('/admin/shop-fees')} className="rounded-lg border bg-white px-4 py-2">Platform fees</button>
              <button onClick={() => router.push('/admin/dashboard')} className="rounded-lg border bg-white px-4 py-2">Admin dashboard</button>
            </div>
          </div>

          {error && <p className="mt-4 rounded-lg bg-red-50 p-3 text-red-700">{error}</p>}

          <section className="mt-6 overflow-x-auto rounded-2xl border bg-white p-4">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-bold text-lg">Pending shop payments</h2>
              <button onClick={() => load(session.access_token).catch(e => setError(e.message))} className="rounded border px-3 py-1.5 text-sm">Refresh</button>
            </div>
            <table className="w-full min-w-[900px] text-sm">
              <thead>
                <tr className="border-b text-left">
                  <th className="p-2">Shop / participant</th>
                  <th className="p-2">Seats / tickets</th>
                  <th className="p-2">Payment</th>
                  <th className="p-2">Amount</th>
                  <th className="p-2">Screenshot</th>
                  <th className="p-2">Decision</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(row => (
                  <tr key={row.payment_proof_path} className="border-b align-top">
                    <td className="p-2">
                      <div className="font-semibold">{row.shop?.shop_name || row.shop_id}</div>
                      {row.shop?.shop_username && <div className="text-xs text-slate-500">@{row.shop.shop_username}</div>}
                      <div className="mt-2">{row.participant?.full_name || 'Participant'}</div>
                      <div className="text-xs text-slate-500">{row.participant?.email || row.user_id}</div>
                      <div className="mt-1 text-xs text-slate-500">{row.payment_submitted_at ? new Date(row.payment_submitted_at).toLocaleString() : ''}</div>
                    </td>
                    <td className="p-2">
                      <div>Seat(s): {row.seat_numbers.join(', ')}</div>
                      <div className="mt-1 text-xs text-slate-500">{row.ticket_numbers.join(', ')}</div>
                    </td>
                    <td className="p-2">{row.payment_method === 'telebirr' ? 'Telebirr' : 'Bank transfer'}</td>
                    <td className="p-2 font-semibold tabular-nums">ETB {Number(row.amount || 0).toLocaleString()}</td>
                    <td className="p-2">
                      {row.proof_url ? (
                        <button onClick={() => setViewingProof(row.proof_url)} className="rounded bg-blue-700 px-3 py-1.5 text-white">View screenshot</button>
                      ) : <span className="text-xs text-red-600">Screenshot unavailable</span>}
                    </td>
                    <td className="p-2">
                      <div className="flex flex-wrap gap-2">
                        <button disabled={busyKey !== null || !row.proof_url} onClick={() => verify(row, true)} className="rounded bg-green-700 px-3 py-1.5 text-white disabled:opacity-50">
                          {busyKey === row.payment_proof_path ? 'Saving…' : 'Approve'}
                        </button>
                        <button disabled={busyKey !== null} onClick={() => verify(row, false)} className="rounded bg-red-700 px-3 py-1.5 text-white disabled:opacity-50">Reject</button>
                      </div>
                    </td>
                  </tr>
                ))}
                {rows.length === 0 && <tr><td colSpan="6" className="p-8 text-center text-slate-500">No shop ticket payments are waiting for verification.</td></tr>}
              </tbody>
            </table>
          </section>
        </div>
      </main>

      {viewingProof && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={() => setViewingProof(null)}>
          <div className="max-h-[90vh] w-full max-w-3xl overflow-auto rounded-xl bg-white p-3" onClick={event => event.stopPropagation()}>
            <div className="mb-2 flex justify-end">
              <button onClick={() => setViewingProof(null)} className="rounded border px-3 py-1">Close</button>
            </div>
            <img src={viewingProof} alt="Shop ticket payment screenshot" className="mx-auto max-h-[78vh] max-w-full object-contain" />
          </div>
        </div>
      )}
    </>
  );
}
