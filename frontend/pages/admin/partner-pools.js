import { useCallback, useEffect, useState } from 'react';
import Head from 'next/head';
import { useRouter } from 'next/router';
import { supabase } from '../../lib/supabase';
import AdminLayout from '../../components/admin/AdminLayout';

const money = value => 'ETB ' + Number(value || 0).toLocaleString('en-ET');

export default function PartnerPoolApprovals() {
  const router = useRouter();
  const [user,setUser] = useState(null);
  const [profile,setProfile] = useState(null);
  const [requests,setRequests] = useState([]);
  const [loading,setLoading] = useState(true);
  const [busy,setBusy] = useState('');
  const [error,setError] = useState('');

  const load = useCallback(async token => {
    const response = await fetch('/api/admin/partner-pools',{headers:{Authorization:'Bearer '+token},cache:'no-store'});
    const body = await response.json();
    if(!response.ok) throw new Error(body.error || 'Could not load partner pool applications');
    setRequests(body.requests || []);
  },[]);

  useEffect(()=>{
    let active=true;
    (async()=>{
      try {
        const {data:{session},error:sessionError}=await supabase.auth.getSession();
        if(sessionError) throw sessionError;
        if(!session?.access_token){router.replace('/login');return;}
        const {data:profileData}=await supabase.from('profiles').select('full_name').eq('id',session.user.id).maybeSingle();
        if(!active)return;
        setUser(session.user);setProfile(profileData || null);
        await load(session.access_token);
      } catch(e){if(active)setError(e.message || 'Unable to load approvals');}
      finally{if(active)setLoading(false);}
    })();
    return ()=>{active=false;};
  },[router,load]);

  async function review(item,decision) {
    let notes='';
    if(decision==='reject'){
      notes=window.prompt('Enter the reason for rejecting this pool:') || '';
      if(notes.trim().length<5)return;
    } else {
      const p=item.payout_destination || {};
      const details=[p.bank_name,p.bank_account,p.bank_account_name,p.telebirr_account].filter(Boolean).join('\n');
      if(!window.confirm('Confirm you have independently checked and approved this payout destination:\n\n'+details+'\n\nApprove and publish this pool?'))return;
      notes='Payout destination checked and approved by Super Admin.';
    }
    setBusy(item.id);setError('');
    try{
      const {data:{session}}=await supabase.auth.getSession();
      if(!session?.access_token)throw new Error('Please sign in again.');
      const response=await fetch('/api/admin/partner-pools',{
        method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},
        body:JSON.stringify({requestId:item.id,decision,notes,payoutVerified:decision==='approve'})
      });
      const body=await response.json();
      if(!response.ok || !body.success)throw new Error(body.error || 'Review failed');
      await load(session.access_token);
    }catch(e){setError(e.message || 'Review failed');}
    finally{setBusy('');}
  }

  return <>
    <Head><title>Partner Pool Approvals | Admin</title></Head>
    <AdminLayout title="Partner Pool Approvals" subtitle="Review Agent, Vendor and Organization pools before public listing." icon="🧾" user={user} profile={profile} activeTab="partner-pools" show3D={false}>
      <div className="space-y-5">
        <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-950">
          Every approved partner pool is published immediately. Its Platform Fee is 5% of the approved total collection target; the fee becomes due when verified base collections reach the same ETB amount. The creator must use the payout destination shown below. Do not approve until you have verified the account belongs to the applicant.
        </div>
        {error && <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
        {loading ? <div className="rounded-xl border bg-white p-8 text-center text-slate-500">Loading applications…</div> :
          requests.length===0 ? <div className="rounded-xl border bg-white p-8 text-center"><h2 className="font-bold text-lg">No partner pools awaiting approval</h2><p className="mt-2 text-sm text-slate-500">New Agent, Vendor and Organization pool submissions will appear here.</p></div> :
          <div className="grid gap-5 xl:grid-cols-2">{requests.map(item=>{
            const pool=item.pool || {};
            const payout=item.payout_destination || {};
            return <article key={item.id} className="overflow-hidden rounded-2xl border bg-white shadow-sm">
              {pool.banner_url && <img src={pool.banner_url} alt="" className="h-36 w-full object-cover"/>}
              <div className="space-y-4 p-5">
                <div className="flex flex-wrap justify-between gap-2"><div><h2 className="text-xl font-bold">{pool.prize_name || pool.name || 'Untitled pool'}</h2><p className="text-sm text-slate-500">{item.creator_role} · submitted {new Date(item.created_at).toLocaleString()}</p></div><span className="h-fit rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800">Pending review</span></div>
                <p className="text-sm text-slate-600">{pool.prize_description || pool.description}</p>
                <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-4 text-sm">
                  <div><p className="text-slate-500">Approved collection target</p><p className="font-bold">{money(item.approved_collection_target)}</p></div>
                  <div><p className="text-slate-500">Platform Fee (5%)</p><p className="font-bold">{money(item.platform_fee_amount)}</p></div>
                  <div><p className="text-slate-500">Fee trigger</p><p className="font-bold">{money(item.fee_trigger_amount)} verified base collections</p></div>
                  <div><p className="text-slate-500">Entry amount</p><p className="font-bold">{money(pool.contribution_amount)}</p></div>
                </div>
                <div className="rounded-xl border p-4 text-sm">
                  <h3 className="mb-2 font-bold">Payout destination to verify</h3>
                  {payout.bank_name && <p>Bank: <strong>{payout.bank_name}</strong></p>}
                  {payout.bank_account && <p>Account: <strong>{payout.bank_account}</strong></p>}
                  {payout.bank_account_name && <p>Account name: <strong>{payout.bank_account_name}</strong></p>}
                  {payout.telebirr_account && <p>Telebirr: <strong>{payout.telebirr_account}</strong></p>}
                </div>
                <div className="flex flex-wrap gap-3 border-t pt-4">
                  <button disabled={!!busy} onClick={()=>review(item,'approve')} className="rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{busy===item.id?'Processing…':'Verify payout and approve'}</button>
                  <button disabled={!!busy} onClick={()=>review(item,'reject')} className="rounded-lg border border-red-300 px-4 py-2.5 text-sm font-semibold text-red-700 disabled:opacity-50">Reject with reason</button>
                </div>
              </div>
            </article>;
          })}</div>}
      </div>
    </AdminLayout>
  </>;
}
