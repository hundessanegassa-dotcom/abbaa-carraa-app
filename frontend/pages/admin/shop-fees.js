import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import Head from 'next/head';
import { supabase } from '../../lib/supabase';

export default function AdminShopFees() {
  const router = useRouter();
  const [session, setSession] = useState(null);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyFeeId, setBusyFeeId] = useState(null);
  const [error, setError] = useState('');
  const [viewingProof, setViewingProof] = useState(null);
  const [feeConfig, setFeeConfig] = useState({ fee_rate: 5, collection_threshold: 100000 });
  const [thresholdInput, setThresholdInput] = useState('100000');
  const [savingConfig, setSavingConfig] = useState(false);

  const load = useCallback(async token => {
    const response = await fetch('/api/admin/shop-fees/list', {
      headers: { Authorization: 'Bearer ' + token }
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not load the shop fee ledger');
    setRows(result.rows || []);
    const configResponse = await fetch('/api/admin/shop-fees/config', { headers: { Authorization: 'Bearer ' + token } });
    const configResult = await configResponse.json();
    if (!configResponse.ok) throw new Error(configResult.error || 'Could not load shop fee configuration');
    setFeeConfig(configResult);
    setThresholdInput(String(configResult.collection_threshold || 100000));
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
        if (active) setError(e.message || 'Admin fee tools unavailable');
      } finally {
        if (active) setLoading(false);
      }
    }
    init();
    return () => { active = false; };
  }, [router, load]);

  const saveThreshold = async () => {
    const value = Number(thresholdInput);
    if (!Number.isFinite(value) || value <= 0) { setError('Enter a collection threshold greater than zero.'); return; }
    setSavingConfig(true); setError('');
    try {
      const response = await fetch('/api/admin/shop-fees/config', { method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token }, body: JSON.stringify({ collection_threshold: value }) });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || 'Could not save collection threshold');
      setFeeConfig(result); setThresholdInput(String(result.collection_threshold));
    } catch (e) { setError(e.message || 'Could not save collection threshold'); }
    finally { setSavingConfig(false); }
  };

  const openProof = async row => {
    if (!session?.access_token || !row.payment_proof_path) return;
    try {
      const response = await fetch('/api/admin/document-url', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + session.access_token
        },
        body: JSON.stringify({ bucket: 'payment-proofs', path: row.payment_proof_path })
      });
      const result = await response.json();
      if (!response.ok || !result.signedUrl) throw new Error(result.error || 'Payment screenshot unavailable');
      setViewingProof(result.signedUrl);
    } catch (e) {
      setError(e.message || 'Could not open payment screenshot');
    }
  };

  const verifyFee = async (row, approved) => {
    if (!session?.access_token || busyFeeId) return;
    const decision = approved ? 'approve' : 'reject';
    if (!window.confirm('Are you sure you want to ' + decision + ' this shop platform-fee payment?')) return;
    setBusyFeeId(row.id);
    setError('');
    try {
      const response = await fetch('/api/admin/shop-fees/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + session.access_token
        },
        body: JSON.stringify({ feeId: row.id, approved })
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || 'Fee verification failed');
      await load(session.access_token);
    } catch (e) {
      setError(e.message || 'Fee verification failed');
    } finally {
      setBusyFeeId(null);
    }
  };

  if (loading) return <div className="p-10">Loading platform fee tools…</div>;

  return (
    <>
      <Head><title>Shop Platform Fees | Admin</title></Head>
      <main className="min-h-screen bg-slate-50 p-4 md:p-8">
        <div className="mx-auto max-w-6xl">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-3xl font-extrabold">Independent Shop Platform Fees</h1>
              <p className="mt-1 text-slate-600">Review payment screenshots and approve or reject the 5% platform fee</p>
            </div>
            <button onClick={() => router.push('/admin/dashboard')} className="rounded-lg border px-4 py-2">Admin dashboard</button>
          </div>

          {error && <p className="mt-4 rounded-lg bg-red-50 p-3 text-red-700">{error}</p>}

          <section className="mt-6 rounded-2xl border bg-white p-6">
            <h2 className="text-lg font-bold">Platform fee and payment trigger</h2>
            <p className="mt-3 text-slate-700">
              Each approved Independent Shop pays a one-time <strong>5% Platform Fee on its Super Admin-approved total collection target</strong>.
              The verified-collection trigger is the exact same ETB amount as that fee; it is not separately configurable.
              Customer-facing commission is separate, and the fee is never deducted from the winner's prize.
            </p>
            <div className="mt-3 rounded-xl bg-slate-50 p-4 text-sm text-slate-700">
              Example: an approved target of ETB 1,000,000 creates a Platform Fee of ETB 50,000.
              The fee becomes due when verified collections reach ETB 50,000.
            </div>
            <p className="mt-3 text-sm text-slate-600">
              At the trigger, the shop is paused for new reservations. It remains visible. The owner submits a bank-transfer or Telebirr screenshot; after Admin verification, the shop is automatically reactivated.
            </p>
            <p className="mt-2 text-xs text-slate-500">Previously approved shops retain their historical fee snapshots and ledger entries.</p>
          </section>

          <section className="mt-8 rounded-2xl border bg-white p-6">
            <h2 className="text-lg font-bold">Fee ledger and payment verification</h2>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left">
                    <th className="p-2">Shop</th>
                    <th className="p-2">Verified collection</th>
                    <th className="p-2">Fee trigger (verified collection)</th>
                    <th className="p-2">Fee rate</th>
                    <th className="p-2">Fee amount</th>
                    <th className="p-2">Status</th>
                    <th className="p-2">Proof / decision</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(row => (
                    <tr key={row.id} className="border-b align-top">
                      <td className="p-2">
                        <div className="font-semibold">{row.shop?.shop_name || row.shop_id}</div>
                        {row.shop?.shop_username && <div className="text-xs text-slate-500">@{row.shop.shop_username}</div>}
                      </td>
                      <td className="p-2 tabular-nums">ETB {Number(row.collection_amount || 0).toLocaleString()}</td>
                      <td className="p-2 tabular-nums">ETB {Number(row.fee_threshold || 0).toLocaleString()}</td>
                      <td className="p-2 tabular-nums">{Number(row.fee_rate || 5)}%</td>
                      <td className="p-2 font-semibold tabular-nums">ETB {Number(row.fee_amount || 0).toLocaleString()}</td>
                      <td className="p-2">
                        <span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-medium">{row.status}</span>
                      </td>
                      <td className="min-w-56 p-2">
                        {row.payment_proof_path && (
                          <button onClick={() => openProof(row)} className="rounded bg-blue-700 px-3 py-1.5 text-white">
                            View payment screenshot
                          </button>
                        )}
                        {row.status === 'pending' && (
                          <div className="mt-2 flex flex-wrap gap-2">
                            <button disabled={busyFeeId !== null} onClick={() => verifyFee(row, true)} className="rounded bg-green-700 px-3 py-1.5 text-white disabled:opacity-50">
                              {busyFeeId === row.id ? 'Saving…' : 'Approve'}
                            </button>
                            <button disabled={busyFeeId !== null} onClick={() => verifyFee(row, false)} className="rounded bg-red-700 px-3 py-1.5 text-white disabled:opacity-50">
                              Reject
                            </button>
                          </div>
                        )}
                        {row.status === 'due' && <p className="mt-1 text-xs text-amber-700">Waiting for shop payment screenshot</p>}
                      </td>
                    </tr>
                  ))}
                  {rows.length === 0 && (
                    <tr><td colSpan="7" className="p-6 text-center text-slate-500">No shop platform fees have been triggered yet.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </main>

      {viewingProof && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={() => setViewingProof(null)}>
          <div className="max-h-[90vh] w-full max-w-3xl overflow-auto rounded-xl bg-white p-3" onClick={event => event.stopPropagation()}>
            <div className="mb-2 flex justify-end">
              <button onClick={() => setViewingProof(null)} className="rounded border px-3 py-1">Close</button>
            </div>
            <img src={viewingProof} alt="Shop platform fee payment screenshot" className="mx-auto max-h-[78vh] max-w-full object-contain" />
          </div>
        </div>
      )}
    </>
  );
}
