import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import Head from 'next/head';
import Link from 'next/link';
import { supabase } from '../../lib/supabase';

export default function ShopDashboard() {
  const router = useRouter();
  const [shops, setShops] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session?.access_token) { router.replace('/login'); return; }
        const response = await fetch('/api/workspaces', { headers: { Authorization: 'Bearer ' + session.access_token } });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Could not load shops');
        if (active) setShops(result.shops || []);
      } catch (err) {
        if (active) setError(err.message || 'Shop information is unavailable');
      } finally { if (active) setLoading(false); }
    }
    load();
    return () => { active = false; };
  }, [router]);

  return (
    <>
      <Head><title>Shop Owner Workspace | PrizeHub Ethiopia</title></Head>
      <main className="min-h-screen bg-slate-50 px-4 py-8">
        <div className="max-w-5xl mx-auto">
          <div className="flex flex-wrap justify-between items-center gap-3">
            <div><h1 className="text-3xl font-extrabold">Shop Owner Workspace</h1><p className="text-slate-600 mt-1">View storefronts, seat inventory and platform-fee status.</p></div>
            <div className="flex gap-2"><Link href="/shop/payments" className="rounded-lg bg-blue-700 text-white px-4 py-2 font-semibold">Review payments</Link><Link href="/create-shop" className="rounded-lg bg-green-700 text-white px-4 py-2 font-semibold">Create shop</Link><Link href="/workspace?choose=1" className="rounded-lg border px-4 py-2">Switch workspace</Link></div>
          </div>
          {loading ? <p className="mt-8">Loading shops…</p> : error ? <p className="mt-8 text-red-700">{error}</p> : shops.length === 0 ? <div className="mt-8 bg-white rounded-xl p-8 border"><p>You have not created a shop yet.</p></div> : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-8">
              {shops.map(shop => (
                <div key={shop.id} className="bg-white rounded-2xl border p-6 shadow-sm">
                  <h2 className="text-xl font-bold">{shop.shop_name}</h2>
                  <p className="text-sm text-slate-500 mt-1">/{shop.shop_username}</p>
                  <p className="mt-4 text-sm">Status: <strong>{shop.status}</strong></p>
                  <p className="text-sm">Platform fee: <strong>{shop.platform_fee_status || 'not due'}</strong></p>
                  <p className="text-sm">Your customer commission: <strong>{Number(shop.customer_commission_rate || 0).toLocaleString()}%</strong></p>
                  <p className="text-sm">Extra earned per verified seat: <strong>ETB {(Number(shop.contribution_amount || 0) * Number(shop.customer_commission_rate || 0) / 100).toLocaleString()}</strong></p>
                  {shop.status === 'pending_approval' && <p className="mt-2 rounded bg-amber-50 p-3 text-sm text-amber-900">Your shop is awaiting Super Admin review. It is not visible to the public and cannot accept participants until approved.</p>}
                  {shop.status === 'rejected' && <p className="mt-2 rounded bg-red-50 p-3 text-sm text-red-800">This shop was not approved. Reason: {shop.rejection_reason || 'Please contact support for details.'}</p>}
                  {shop.offers_paused && shop.status === 'active' && <p className="mt-2 text-sm text-amber-800 bg-amber-50 p-2 rounded">New seat sales are paused until the platform fee is verified.</p>}
                  {shop.status === 'active' && <Link href={'/shops/' + shop.shop_username} className="inline-block mt-4 text-green-700 font-semibold">Open storefront / manage fee →</Link>}
                </div>
              ))}
            </div>
          )}
        </div>
      </main>
    </>
  );
}
