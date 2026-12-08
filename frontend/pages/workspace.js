import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import Head from 'next/head';
import { supabase } from '../lib/supabase';

const roleMeta = {
  individual: { icon: '👤', description: 'Your personal account, tickets, entries, prizes and activity.', tone: 'from-emerald-500 to-teal-600' },
  admin: { icon: '🛡️', description: 'Manage the platform, users, pools, payments, approvals and operations.', tone: 'from-slate-800 to-indigo-900' },
  agent: { icon: '🤝', description: 'Manage referrals, participants and your agent commissions.', tone: 'from-amber-500 to-orange-600' },
  vendor: { icon: '🏪', description: 'Manage your vendor profile, offers and customer activity.', tone: 'from-sky-500 to-blue-700' },
  organization: { icon: '🏢', description: 'Manage your organization profile and approved activities.', tone: 'from-violet-500 to-purple-700' },
  shop: { icon: '🛍️', description: 'Manage independent shop offers, collections and platform fees.', tone: 'from-rose-500 to-pink-700' }
};

export default function Workspace() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState({ roles: [], applications: [], shops: [] });
  const [error, setError] = useState('');

  useEffect(() => {
    if (!router.isReady) return;
    let active = true;
    async function load() {
      try {
        const { data: { session }, error: sessionError } = await supabase.auth.getSession();
        if (sessionError) throw sessionError;
        if (!session?.access_token) { router.replace('/login'); return; }
        const response = await fetch('/api/workspaces', {
          headers: { Authorization: 'Bearer ' + session.access_token },
          cache: 'no-store'
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Could not load workspaces');
        if (!active) return;
        setData(result);
        // Active platform administrators should not be stranded on the
        // individual dashboard/workspace chooser after sign-in.
        // The admin dashboard remains protected by its server-side access check.
        const hasAdminWorkspace = result.roles?.some(item => item.role === 'admin' && item.href === '/admin/dashboard');
        const preferredWorkspace = localStorage.getItem('abbaa_preferred_workspace');
        const explicitChooser = router.query.choose === '1';
        if (!explicitChooser) {
          const hasApplications = (result.applications || []).length > 0;
        const preferredSelection = preferredWorkspace && (preferredWorkspace !== 'individual' || !hasApplications)
          ? result.roles.find(item => item.role === preferredWorkspace)
          : null;
        const defaultWorkspace = (hasAdminWorkspace && result.roles.find(item => item.role === 'admin'))
          || preferredSelection
          || (result.roles.length === 1 && !hasApplications ? result.roles[0] : null);
          if (defaultWorkspace?.href) {
            router.replace(defaultWorkspace.href);
            return;
          }
        }
      } catch (err) {
        if (active) setError(err.message || 'Workspace information is unavailable');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => { active = false; };
  }, [router, router.isReady, router.query.choose]);

  const openWorkspace = (item) => {
    if (!item?.href || !item.href.startsWith('/')) return;
    router.push(item.href);
  };

  return (
    <>
      <Head>
        <title>Choose Workspace | Abbaa Carraa Ethiopia</title>
        <meta name="description" content="Choose your Abbaa Carraa workspace." />
      </Head>
      <main className="min-h-screen bg-slate-100">
        <header className="bg-slate-950 text-white">
          <div className="mx-auto max-w-6xl px-5 py-5 flex items-center justify-between">
            <a href="/" className="flex items-center gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/10 text-2xl">🎟️</span>
              <span><strong className="block text-lg tracking-tight">Abbaa Carraa</strong><span className="text-xs text-slate-400">Ethiopia · Your account workspace</span></span>
            </a>
            <button onClick={async () => {
              const { error: signOutError } = await supabase.auth.signOut();
              if (signOutError) { setError(signOutError.message || 'Could not sign out'); return; }
              ['pendingRole', 'redirectAfterLogin', 'abbaa_redirect_after_login', 'abbaa_vip_pending', 'abbaa_preferred_workspace'].forEach(key => {
                localStorage.removeItem(key);
                sessionStorage.removeItem(key);
              });
              router.replace('/login');
            }} className="rounded-xl border border-white/15 px-4 py-2 text-sm font-semibold text-slate-200 hover:bg-white/10">Sign out</button>
          </div>
        </header>

        <section className="relative overflow-hidden bg-gradient-to-br from-slate-900 via-indigo-950 to-emerald-950 text-white">
          <div className="pointer-events-none absolute -right-20 -top-28 h-80 w-80 rounded-full bg-emerald-400/10 blur-3xl" />
          <div className="relative mx-auto max-w-6xl px-5 py-12 md:py-16">
            <p className="text-xs font-bold uppercase tracking-[0.24em] text-emerald-300">One account · Multiple workspaces</p>
            <h1 className="mt-3 max-w-3xl text-3xl font-black leading-tight md:text-5xl">Welcome{data.user?.name ? ', ' + data.user.name : ' back'}.</h1>
            <p className="mt-4 max-w-2xl text-sm leading-6 text-slate-300 md:text-base">Choose where you want to work. Each workspace has its own tools and permissions, while your account remains the same.</p>
          </div>
        </section>

        <div className="mx-auto max-w-6xl px-5 py-9 md:py-12">
          {loading ? (
            <div className="flex min-h-48 items-center justify-center">
              <div className="text-center"><div className="mx-auto h-9 w-9 animate-spin rounded-full border-4 border-slate-200 border-t-emerald-600" /><p className="mt-4 text-sm font-medium text-slate-500">Preparing your workspaces…</p></div>
            </div>
          ) : error ? (
            <div className="rounded-2xl border border-red-200 bg-white p-6 shadow-sm"><p className="font-bold text-red-700">We couldn't load your workspaces</p><p className="mt-2 text-sm text-slate-600">{error}</p><button onClick={() => router.reload()} className="mt-4 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white">Try again</button></div>
          ) : (
            <>
              <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
                <div><h2 className="text-xl font-extrabold text-slate-900 md:text-2xl">Your available workspaces</h2><p className="mt-1 text-sm text-slate-500">Select a workspace to continue.</p></div>
                <span className="rounded-full bg-white px-3 py-1.5 text-xs font-bold text-slate-600 shadow-sm">{data.roles.length} available</span>
              </div>
              <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {data.roles.map(item => {
                  const meta = roleMeta[item.role] || roleMeta.individual;
                  return (
                    <button key={item.role} onClick={() => { localStorage.setItem('abbaa_preferred_workspace', item.role); openWorkspace(item); }} className="group overflow-hidden rounded-2xl border border-slate-200 bg-white text-left shadow-sm transition duration-200 hover:-translate-y-1 hover:border-emerald-300 hover:shadow-xl focus:outline-none focus:ring-4 focus:ring-emerald-100">
                      <div className={'bg-gradient-to-r ' + meta.tone + ' p-5 text-white'}>
                        <div className="flex items-center justify-between"><span className="text-3xl">{meta.icon}</span><span className="rounded-full bg-white/15 px-3 py-1 text-[10px] font-bold uppercase tracking-wider">Available</span></div>
                        <h3 className="mt-5 text-xl font-extrabold">{item.label}</h3>
                      </div>
                      <div className="p-5">
                        <p className="min-h-12 text-sm leading-6 text-slate-600">{meta.description}</p>
                        {item.count ? <p className="mt-3 text-xs font-semibold text-slate-500">{item.count} shop(s) linked</p> : null}
                        <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4"><span className="text-sm font-bold text-emerald-700">Open workspace</span><span className="text-lg text-emerald-700 transition group-hover:translate-x-1">→</span></div>
                      </div>
                    </button>
                  );
                })}
              </div>
              {data.applications.length > 0 && (
                <section className="mt-9 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                  <div className="flex items-start justify-between gap-3"><div><h2 className="text-lg font-extrabold text-slate-900">Other applications</h2><p className="mt-1 text-sm text-slate-500">Roles that are not active yet.</p></div><span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-bold text-amber-700">{data.applications.length} pending / inactive</span></div>
                  <div className="mt-5 divide-y divide-slate-100">
                    {data.applications.map(item => {
                      const needsAction = item.status === 'not applied' || !item.agreementAccepted;
                      return (
                        <div key={item.role} className="flex flex-wrap items-center justify-between gap-3 py-4">
                          <div><p className="font-bold text-slate-800">{item.label}</p><p className="mt-1 text-xs capitalize text-slate-500">Status: {item.status}</p></div>
                          {needsAction ? (
                            <button onClick={() => router.push('/login?role=' + encodeURIComponent(item.role))} className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-800 hover:border-emerald-400">{item.status === 'not applied' ? 'Apply' : 'Review agreement'}</button>
                          ) : (
                            <span className="rounded-lg bg-amber-50 px-4 py-2 text-xs font-bold text-amber-800">Awaiting admin review</span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}
            </>
          )}
          <p className="mt-10 text-center text-xs text-slate-400">Secure access · Your workspace permissions are checked before opening each area.</p>
        </div>
      </main>
    </>
  );
}
