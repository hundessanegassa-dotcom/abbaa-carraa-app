import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import Head from 'next/head';
import { supabase } from '../../lib/supabase';
import AdminLayout from '../../components/admin/AdminLayout';

function money(value) {
  return 'ETB ' + Number(value || 0).toLocaleString('en-ET');
}

export default function AdminShopApprovals() {
  const router = useRouter();
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [shops, setShops] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');

  const loadShops = useCallback(async token => {
    const response = await fetch('/api/admin/shop-approvals', {
      headers: { Authorization: 'Bearer ' + token },
      cache: 'no-store'
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not load shop applications');
    setShops(result.shops || []);
  }, []);

  useEffect(() => {
    let active = true;
    async function initialize() {
      try {
        const { data: { session }, error: sessionError } = await supabase.auth.getSession();
        if (sessionError) throw sessionError;
        if (!session?.access_token) { router.replace('/login'); return; }
        const { data: profileData, error: profileError } = await supabase.from('profiles')
          .select('full_name').eq('id', session.user.id).maybeSingle();
        if (profileError) throw profileError;
        if (!active) return;
        setUser(session.user);
        setProfile(profileData || null);
        await loadShops(session.access_token);
      } catch (e) {
        if (active) setError(e.message || 'Shop approval tools are unavailable');
      } finally {
        if (active) setLoading(false);
      }
    }
    initialize();
    return () => { active = false; };
  }, [router, loadShops]);

  async function review(shop, decision) {
    if (!user) return;
    let reason = '';
    if (decision === 'reject') {
      reason = window.prompt('Enter the reason for rejecting this shop:') || '';
      if (reason.trim().length < 5) return;
    } else if (!window.confirm('Approve this shop for public listing? Its 5% platform fee will be locked against the approved collection target.')) {
      return;
    }

    setBusyId(shop.id);
    setError('');
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error('Please sign in again.');
      const response = await fetch('/api/admin/shop-approvals', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + session.access_token
        },
        body: JSON.stringify({ shopId: shop.id, decision, reason })
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || 'Shop review failed');
      await loadShops(session.access_token);
    } catch (e) {
      setError(e.message || 'Shop review failed');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <Head><title>Independent Shop Approvals | Admin</title></Head>
      <AdminLayout
        title="Independent Shop Approvals"
        subtitle="Review each shop offer before it becomes publicly available."
        icon="🏪"
        user={user}
        profile={profile}
        activeTab="shop-approvals"
        show3D={false}
      >
        <div className="space-y-5">
          <section className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-950">
            Approving a shop publishes its listing and locks the platform fee at 5% of its proposed collection target (contribution per seat × total seats). The full fee becomes payable when verified collections reach that fee amount. Review the prize, cash equivalent, fulfillment date, banner, and offer details before approval.
          </section>

          {error && <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}

          {loading ? (
            <div className="rounded-xl border bg-white p-8 text-center text-slate-500">Loading shop applications…</div>
          ) : shops.length === 0 ? (
            <div className="rounded-xl border bg-white p-8 text-center">
              <h2 className="font-bold text-lg text-slate-900">No shops awaiting approval</h2>
              <p className="mt-2 text-sm text-slate-500">New Independent Shops will appear here before they are made public.</p>
            </div>
          ) : (
            <div className="grid gap-5 xl:grid-cols-2">
              {shops.map(shop => {
                const target = Number(shop.contribution_amount || 0) * Number(shop.total_seats || 0);
                const fee = target * 0.05;
                return (
                  <article key={shop.id} className="overflow-hidden rounded-2xl border bg-white shadow-sm">
                    {shop.banner_url && <img src={shop.banner_url} alt="" className="h-36 w-full object-cover" />}
                    <div className="space-y-4 p-5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <h2 className="text-xl font-bold text-slate-900">{shop.shop_name}</h2>
                          <p className="text-sm text-slate-500">/{shop.shop_username} · {shop.offer_type}</p>
                        </div>
                        <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800">Pending review</span>
                      </div>
                      <p className="text-sm leading-6 text-slate-600">{shop.description || 'No shop description provided.'}</p>
                      <dl className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-4 text-sm">
                        <div><dt className="text-slate-500">Contribution / seat</dt><dd className="mt-1 font-semibold">{money(shop.contribution_amount)}</dd></div>
                        <div><dt className="text-slate-500">Total seats</dt><dd className="mt-1 font-semibold">{Number(shop.total_seats || 0).toLocaleString()}</dd></div>
                        <div><dt className="text-slate-500">Proposed target</dt><dd className="mt-1 font-semibold">{money(target)}</dd></div>
                        <div><dt className="text-slate-500">Locked 5% fee on approval</dt><dd className="mt-1 font-semibold">{money(fee)}</dd></div>
                        <div><dt className="text-slate-500">Prize value</dt><dd className="mt-1 font-semibold">{money(shop.prize_value)}</dd></div>
                        <div><dt className="text-slate-500">Cash equivalent</dt><dd className="mt-1 font-semibold">{money(shop.cash_equivalent_value)}</dd></div>
                        <div><dt className="text-slate-500">Winners</dt><dd className="mt-1 font-semibold">{Number(shop.number_of_winners || 1)}</dd></div>
                        <div><dt className="text-slate-500">Fulfillment date</dt><dd className="mt-1 font-semibold">{shop.prize_fulfillment_date || 'Not supplied'}</dd></div>
                      </dl>
                      <div className="text-sm text-slate-700">
                        <p><strong>Prize:</strong> {shop.prize_description || 'Not supplied'}</p>
                        <p className="mt-1"><strong>Location:</strong> {[shop.city, shop.category].filter(Boolean).join(' · ') || 'Not supplied'}</p>
                      </div>
                      <div className="flex flex-wrap gap-3 border-t pt-4">
                        <button disabled={busyId !== null} onClick={() => review(shop, 'approve')} className="rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
                          {busyId === shop.id ? 'Processing…' : 'Approve and publish'}
                        </button>
                        <button disabled={busyId !== null} onClick={() => review(shop, 'reject')} className="rounded-lg border border-red-300 px-4 py-2.5 text-sm font-semibold text-red-700 disabled:opacity-50">
                          Reject with reason
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </AdminLayout>
    </>
  );
}
