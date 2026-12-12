import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import AdminLayout from '../../components/admin/AdminLayout';
import { supabase } from '../../lib/supabase';
import toast from 'react-hot-toast';

const DEFAULT_PROGRAMS = {
  regular: { total: 20, creator: 10, platform: 10 },
  merkato_vip: { total: 20, creator: 0, platform: 20 },
  city_vip: { total: 20, creator: 0, platform: 20 }
};

export default function AdminSettingsPage() {
  const router = useRouter();
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [programs, setPrograms] = useState(DEFAULT_PROGRAMS);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    let active = true;
    async function initialize() {
      try {
        const { data: { session }, error: sessionError } = await supabase.auth.getSession();
        if (sessionError) throw sessionError;
        if (!session?.access_token) { router.replace('/login'); return; }

        // The platform-fee settings API performs the authoritative Super Admin check.
        // Do not gate this page on /api/workspaces: that endpoint also queries unrelated
        // agent/vendor/shop/legal tables and can fail even when the admin account is valid.
        const profileResult = await supabase.from('profiles').select('*').eq('id', session.user.id).maybeSingle();
        if (profileResult.error) throw profileResult.error;
        if (!active) return;
        setUser(session.user);
        setProfile(profileResult.data || null);
        await loadSettings(session.access_token, () => active);
      } catch (error) {
        console.error('Admin settings access error:', error);
        toast.error(error.message || 'Unable to load administrator settings');
        if (active) setLoadError(error.message || 'Unable to load administrator settings');
      } finally {
        if (active) setLoading(false);
      }
    }
    initialize();
    return () => { active = false; };
  }, [router]);

  async function loadSettings(accessToken, isActive = () => true) {
    const { data: { session } } = await supabase.auth.getSession();
    const token = accessToken || session?.access_token;
    if (!token) throw new Error('Please sign in again.');
    const response = await fetch('/api/admin/commission-settings', {
      headers: { Authorization: 'Bearer ' + token },
      cache: 'no-store'
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Unable to load Platform Fee settings');
    if (isActive()) setPrograms(result.programs);
  }

  function updateProgram(key, field, value) {
    const numeric = value === '' ? 0 : Number(value);
    if (!Number.isFinite(numeric)) return;
    setPrograms(current => {
      const next = { ...current, [key]: { ...current[key] } };
      if (field === 'total') {
        next[key].total = Math.max(0, Math.min(100, numeric));
        if (key === 'regular') next[key].creator = Math.min(next[key].creator, next[key].total);
      } else {
        next[key].creator = Math.max(0, Math.min(next[key].total, numeric));
      }
      if (key !== 'regular') next[key].creator = 0;
      next[key].platform = Math.round((next[key].total - next[key].creator) * 100) / 100;
      return next;
    });
  }

  async function saveSettings() {
    setSaving(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error('Please sign in again.');
      const response = await fetch('/api/admin/commission-settings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + session.access_token
        },
        body: JSON.stringify({ programs })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Unable to save Platform Fee settings');
      setPrograms(result.programs);
      toast.success('Platform Fee settings saved. New platform-operated pools will use these rates.');
    } catch (error) {
      console.error('Save Platform Fee settings failed:', error);
      toast.error(error.message || 'Unable to save Platform Fee settings');
    } finally {
      setSaving(false);
    }
  }

  return (
    <AdminLayout title="Administrator Settings" subtitle="Manage platform-wide Platform Fee and operating settings" icon="⚙️" user={user} profile={profile} activeTab="settings">
      {loading ? (
        <div className="bg-white rounded-xl p-8 text-center text-gray-500">Loading administrator settings…</div>
      ) : loadError ? (
        <div className="max-w-3xl rounded-xl border border-red-200 bg-red-50 p-6 text-red-800">
          <h2 className="font-bold text-lg">Platform Fee settings could not be loaded</h2>
          <p className="mt-2 text-sm">{loadError}</p>
          <button onClick={() => router.reload()} className="mt-4 rounded-lg bg-red-700 px-4 py-2 font-semibold text-white">Retry</button>
        </div>
      ) : (
        <div className="space-y-6 max-w-5xl">
          <section className="bg-white rounded-xl shadow-md p-5 sm:p-6">
            <div className="flex flex-wrap justify-between items-start gap-3">
              <div>
                <h2 className="font-bold text-xl text-gray-900">💰 Program Platform Fee Settings</h2>
                <p className="text-sm text-gray-600 mt-1">Set the Platform Fee added on top of the advertised winner prize for platform-operated programs. Changes apply to newly created pools.</p>
              </div>
              <button onClick={() => loadSettings()} className="text-sm text-blue-700 underline">Refresh settings</button>
            </div>
            <div className="space-y-4 mt-5">
              {[
                ['regular', 'Regular Pools'],
                ['merkato_vip', 'Merkato VIP'],
                ['city_vip', 'City VIP']
              ].map(([key, label]) => (
                <div key={key} className="rounded-xl border border-gray-200 p-4">
                  <h3 className="font-semibold text-gray-900 mb-3">{label}</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <label className="text-sm text-gray-600">Total Platform Fee (%)
                      <input type="number" min="0" max="100" step="0.01" value={programs[key].total} onChange={event => updateProgram(key, 'total', event.target.value)} className="mt-1 w-full rounded-lg border border-gray-300 p-2 text-gray-900" />
                    </label>
                    {key === 'regular' ? (
                      <label className="text-sm text-gray-600">Creator share (%)
                        <input type="number" min="0" max={programs[key].total} step="0.01" value={programs[key].creator} onChange={event => updateProgram(key, 'creator', event.target.value)} className="mt-1 w-full rounded-lg border border-gray-300 p-2 text-gray-900" />
                      </label>
                    ) : (
                      <div className="text-sm text-gray-600">Creator share (%)
                        <div className="mt-1 rounded-lg bg-gray-50 border border-gray-200 p-2 font-bold text-gray-900">0.00%</div>
                      </div>
                    )}
                    <div className="text-sm text-gray-600">Platform share (%)
                      <div className="mt-1 rounded-lg bg-gray-50 border border-gray-200 p-2 font-bold text-gray-900">{Number(programs[key].platform).toFixed(2)}%</div>
                    </div>
                  </div>
                  <p className="text-xs text-gray-500 mt-2">{key === 'regular' ? 'For platform-operated Regular Pools, the configured Platform Fee is allocated to the platform. Agent Referral Earnings, when eligible, are paid from the platform share.' : 'VIP pools are platform-operated; the full Platform Fee is allocated to the platform.'}</p>
                </div>
              ))}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <p className="text-xs text-gray-500">Existing pool terms and historical financial ledger records are not changed.</p>
                <button onClick={saveSettings} disabled={saving} className="bg-green-700 hover:bg-green-800 disabled:opacity-50 text-white font-semibold px-6 py-3 rounded-lg">{saving ? 'Saving…' : 'Save Platform Fee Settings'}</button>
              </div>
            </div>
          </section>
          <section className="bg-white rounded-xl shadow-md p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-bold text-lg text-gray-900">Independent Shop Fees</h2>
                <p className="mt-1 text-sm text-gray-600">The Platform Fee is 5% of the approved target; the verified-collection trigger is the same amount. Review submitted payments here.</p>
              </div>
              <Link href="/admin/shop-fees" className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white hover:bg-slate-700">Manage Shop Fees</Link>
            </div>
          </section>
          <section className="bg-white rounded-xl shadow-md p-5 sm:p-6">
            <h2 className="font-bold text-lg text-gray-900 mb-2">Platform Settings</h2>
            <p className="text-sm text-gray-600">Additional platform-wide controls will be organized here as they are verified and completed.</p>
          </section>
        </div>
      )}
    </AdminLayout>
  );
}
