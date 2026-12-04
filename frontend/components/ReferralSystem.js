import {useEffect,useState} from 'react';
import Link from 'next/link';
import {supabase} from '../lib/supabase';
import toast from 'react-hot-toast';

export default function ReferralSystem({isOpen=true,onClose,userId,title='Agent referral program',compact=false}){
  const [data,setData]=useState(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [copied,setCopied]=useState(false);

  useEffect(()=>{
    if(!isOpen||!userId)return;
    let active=true;
    async function load(){
      try{
        const {data:{session}}=await supabase.auth.getSession();
        if(!session?.access_token)throw new Error('Please sign in again');
        const response=await fetch('/api/referrals/summary',{headers:{Authorization:'Bearer '+session.access_token}});
        const result=await response.json();
        if(!response.ok)throw new Error(result.error||'Referral details unavailable');
        if(active)setData(result);
      }catch(e){if(active)setError(e.message||'Referral details unavailable');}
      finally{if(active)setLoading(false);}
    }
    load();return()=>{active=false;};
  },[isOpen,userId]);

  if(!isOpen)return null;
  const referralLink=data?.agent?.referral_code && typeof window!=='undefined'
    ? window.location.origin+'/register?ref='+encodeURIComponent(data.agent.referral_code)+'&program='+encodeURIComponent(data.agent.program_type||'all')+'&city='+encodeURIComponent(data.agent.city_code||'')
    : '';

  const copyLink=async()=>{
    try{await navigator.clipboard.writeText(referralLink);setCopied(true);toast.success('Agent referral link copied');}
    catch(e){toast.error('Could not copy referral link');}
  };

  return <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
    <div className="bg-white rounded-2xl w-full max-w-xl p-6 shadow-2xl max-h-[90vh] overflow-y-auto">
      <div className="flex items-start justify-between gap-4"><div><h2 className="text-2xl font-extrabold">{title}</h2><p className="text-sm text-slate-500 mt-1">Referral earnings are calculated only on completed, verified contributions attributed to your approved agent code.</p></div><button onClick={onClose} className="text-2xl text-slate-400">×</button></div>
      {loading?<p className="py-8 text-center">Loading referral details…</p>:error?<p className="mt-5 rounded-lg bg-red-50 p-3 text-red-700">{error}</p>:!data?.isAgent?<div className="mt-6 rounded-xl bg-slate-50 p-5"><h3 className="font-bold">Agent approval required</h3><p className="text-sm text-slate-600 mt-2">Referral commissions are available to approved agents. Apply to become an agent and accept the Agent Agreement to receive your official referral code.</p><Link href="/become-agent" className="inline-block mt-4 rounded-lg bg-green-700 px-4 py-2 text-white font-semibold">Apply to become an agent</Link></div>:<>
        <div className="mt-6 rounded-xl bg-green-50 border border-green-100 p-5"><p className="text-xs uppercase tracking-wide text-green-800">Your approved agent referral code</p><p className="text-3xl font-extrabold tracking-widest mt-2">{data.agent.referral_code}</p><button onClick={copyLink} className="mt-4 rounded-lg bg-green-700 text-white px-4 py-2 font-semibold">{copied?'Copied':'Copy referral link'}</button></div>
        <div className="grid grid-cols-2 gap-3 mt-5">
          <div className="rounded-xl bg-slate-50 p-4"><p className="text-xs text-slate-500">Referred participants</p><p className="text-2xl font-bold">{data.referralCount||0}</p></div>
          <div className="rounded-xl bg-slate-50 p-4"><p className="text-xs text-slate-500">Referred contributions</p><p className="text-xl font-bold">ETB {Number(data.totalReferredContributions||0).toLocaleString()}</p></div>
          <div className="rounded-xl bg-slate-50 p-4"><p className="text-xs text-slate-500">Earned commission</p><p className="text-xl font-bold">ETB {Number(data.earnings||0).toLocaleString()}</p></div>
          <div className="rounded-xl bg-slate-50 p-4"><p className="text-xs text-slate-500">Pending commission</p><p className="text-xl font-bold">ETB {Number(data.pending||0).toLocaleString()}</p></div>
        </div>
        <p className="text-xs text-slate-500 mt-4">Your approved referral commission is 10% of eligible verified contributions attributed to your agent code after the pool reaches its target. The 2% charity allocation is calculated separately from every verified participant contribution. No referral commission is earned on pending, unverified, refunded, self-referred, or unattributed contributions.</p>
        {data.referrals?.length>0&&<div className="mt-5"><h3 className="font-bold">Recent referrals</h3><div className="mt-2 space-y-2 max-h-48 overflow-y-auto">{data.referrals.slice(0,10).map(row=><div key={row.id} className="border rounded-lg p-3 text-sm flex justify-between gap-3"><div><p className="font-semibold">{row.program_type||'All programs'}</p><p className="text-xs text-slate-500">{new Date(row.assigned_at).toLocaleDateString()} • {row.is_active?'Active':'Inactive'}</p></div><p className="font-semibold">ETB {Number(row.total_contribution_amount||0).toLocaleString()}</p></div>)}</div></div>}
      </>}
    </div>
  </div>;
}
