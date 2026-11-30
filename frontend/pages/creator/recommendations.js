import {useEffect,useState} from 'react';
import {useRouter} from 'next/router';
import Head from 'next/head';
import Link from 'next/link';
import {supabase} from '../../lib/supabase';

export default function CreatorRecommendations(){
  const router=useRouter();const [session,setSession]=useState(null);const [pools,setPools]=useState([]);const [loading,setLoading]=useState(true);const [busy,setBusy]=useState('');const [notes,setNotes]=useState({});
  const load=async token=>{const response=await fetch('/api/pools/creator-pools',{headers:{Authorization:'Bearer '+token}});const result=await response.json();if(!response.ok)throw new Error(result.error||'Could not load your pools');setPools(result.pools||[]);};
  useEffect(()=>{let active=true;async function init(){try{const {data:{session:current}}=await supabase.auth.getSession();if(!current?.access_token){router.replace('/login');return;}if(active){setSession(current);await load(current.access_token);}}catch(e){alert(e.message||'Could not load pool management');}finally{if(active)setLoading(false);}}init();return()=>{active=false;};},[router]);
  const toggle=async pool=>{if(!session?.access_token)return;setBusy(pool.id);try{const response=await fetch('/api/pools/feature',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},body:JSON.stringify({poolId:pool.id,featured:!pool.is_featured,featureNote:notes[pool.id]||''})});const result=await response.json();if(!response.ok)throw new Error(result.error||'Could not update feature placement');await load(session.access_token);}catch(e){alert(e.message||'Could not update pool feature');}finally{setBusy('');}};
  if(loading)return <div className="p-10">Loading your recommendations…</div>;
  return <><Head><title>Manage Pool Recommendations | PrizeHub Ethiopia</title></Head><main className="min-h-screen bg-slate-50 p-4 md:p-8"><div className="max-w-5xl mx-auto"><div className="flex justify-between flex-wrap gap-3"><div><h1 className="text-3xl font-extrabold">Manage your pool recommendations</h1><p className="text-slate-600 mt-1">Feature or unfeature only your own pools. Ranking uses verified seat activity, verified collection progress, recency and prior category interest.</p></div><div className="flex gap-2"><Link href="/creator/dashboard" className="border rounded-lg px-4 py-2">Creator dashboard</Link><Link href="/create-pool" className="rounded-lg bg-green-700 text-white px-4 py-2">Create pool</Link></div></div>
  <div className="mt-7 space-y-4">{pools.map(pool=><section key={pool.id} className="bg-white border rounded-2xl p-5"><div className="flex justify-between flex-wrap gap-3"><div><h2 className="text-xl font-bold">{pool.prize_name||pool.name}</h2><p className="text-sm text-slate-500 mt-1">Status: {pool.status} • {pool.number_of_winners||1} winner(s) • {pool.total_seats} seats</p></div><span className={`text-xs font-semibold rounded-full px-3 py-1 h-fit ${pool.is_featured?'bg-green-100 text-green-800':'bg-slate-100 text-slate-600'}`}>{pool.is_featured?'Featured':'Not featured'}</span></div>
  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mt-4 text-sm"><div className="bg-slate-50 p-3 rounded"><p className="text-slate-500">Verified collection</p><strong>ETB {Number(pool.verified_collection||0).toLocaleString()}</strong></div><div className="bg-slate-50 p-3 rounded"><p className="text-slate-500">Funding progress</p><strong>{Number(pool.progress_percent||0).toFixed(1)}%</strong></div><div className="bg-slate-50 p-3 rounded"><p className="text-slate-500">Verified seats</p><strong>{pool.verified_seats||0}</strong></div></div>
  <label className="block text-sm mt-4">Feature note (optional)
    <input value={notes[pool.id]??pool.feature_note??''} onChange={e=>setNotes(prev=>({...prev,[pool.id]:e.target.value}))} className="mt-1 w-full border rounded-lg px-3 py-2" placeholder="Why should this pool be highlighted?"/>
  </label>
  <div className="flex flex-wrap gap-3 mt-4"><button disabled={busy===pool.id||pool.status!=='active'} onClick={()=>toggle(pool)} className="rounded-lg bg-slate-900 text-white px-4 py-2 disabled:opacity-50">{busy===pool.id?'Saving…':pool.is_featured?'Unfeature pool':'Feature pool'}</button><Link href={'/pools/'+pool.id} className="rounded-lg border px-4 py-2">View pool</Link></div>
  </section>)}
  {pools.length===0&&<div className="bg-white border rounded-xl p-8 text-center text-slate-500">You have not created any pools yet.</div>}</div>
  <p className="text-xs text-slate-500 mt-6">Featuring is a placement choice, not a guarantee of quality or success. All recommendations remain subject to verified activity and platform safety checks.</p>
  </div></main></>;
}
