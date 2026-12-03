import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import Head from 'next/head';
import { supabase } from '../lib/supabase';

export default function Workspace() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState({ roles: [], applications: [], shops: [] });
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session?.access_token) { router.replace('/login'); return; }
        const response = await fetch('/api/workspaces', { headers: { Authorization: 'Bearer ' + session.access_token } });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Could not load workspaces');
        if (active) setData(result);
      } catch (err) {
        if (active) setError(err.message || 'Workspace information is unavailable');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => { active = false; };
  }, [router]);

  if (loading) return <div className="min-h-screen flex items-center justify-center">Loading your workspaces…</div>;
  return (
    <>
      <Head><title>Choose Workspace | PrizeHub Ethiopia</title></Head>
      <main className="min-h-screen bg-slate-50 px-4 py-10">
        <div className="max-w-4xl mx-auto">
          <h1 className="text-3xl font-extrabold text-slate-900">Choose your workspace</h1>
          <p className="mt-2 text-slate-600">Your account can use more than one approved role. Switching workspace does not replace your account or erase your records.</p>
          {error && <p className="mt-4 rounded-lg bg-red-50 p-3 text-red-700">{error}</p>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-7">
            {data.roles.map(item => (
              <button key={item.role} onClick={() => { localStorage.setItem('abbaa_preferred_workspace', item.role); router.push(item.href); }} className="text-left rounded-2xl bg-white border border-slate-200 p-6 shadow-sm hover:shadow-md hover:border-green-400 transition">
                <div className="flex items-center justify-between">
                  <span className="text-2xl">{item.role === 'individual' ? '👤' : item.role === 'agent' ? '🤝' : item.role === 'vendor' ? '🏪' : item.role === 'organization' ? '🏢' : item.role === 'shop' ? '🛍️' : '🛡️'}</span>
                  <span className="text-xs font-semibold text-green-700">Approved / Available</span>
                </div>
                <h2 className="text-xl font-bold mt-4">{item.label}</h2>
                {item.count ? <p className="text-sm text-slate-500 mt-1">{item.count} shop(s)</p> : null}
                <p className="text-sm text-green-700 font-semibold mt-4">Open workspace →</p>
              </button>
            ))}
          </div>
          {data.applications.length > 0 && (
            <section className="mt-8 rounded-2xl bg-white border p-6">
              <h2 className="font-bold text-lg">Other applications</h2>
              <p className="text-sm text-slate-500 mt-1">These roles are not active yet. Complete the application or wait for approval.</p>
              <div className="mt-4 space-y-3">
                {data.applications.map(item => <div key={item.role} className="flex items-center justify-between border-b last:border-0 pb-3">
                  <div><p className="font-semibold">{item.label}</p><p className="text-xs text-slate-500">Status: {item.status}</p></div>
                  <button onClick={() => router.push(item.href)} className="text-sm font-semibold text-blue-700">View application</button>
                </div>)}
              </div>
            </section>
          )}
        </div>
      </main>
    </>
  );
}
