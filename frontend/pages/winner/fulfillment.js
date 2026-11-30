import {useEffect,useState} from 'react';
import {useRouter} from 'next/router';
import Head from 'next/head';
import {supabase} from '../../lib/supabase';

export default function WinnerFulfillment(){
  const router=useRouter();
  const [session,setSession]=useState(null);
  const [rows,setRows]=useState([]);
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState('');
  const [error,setError]=useState('');
  const load=async token=>{
    const response=await fetch('/api/winners/fulfillment',{headers:{Authorization:'Bearer '+token}});
    const result=await response.json();if(!response.ok)throw new Error(result.error||'Could not load fulfillment records');
    setRows(result.fulfillments||[]);
  };
  useEffect(()=>{
    let active=true;
    async function init(){
      try{
        const {data:{session:current}}=await supabase.auth.getSession();
        if(!current?.access_token){router.replace('/login');return;}
        if(active){setSession(current);await load(current.access_token);}
      }catch(e){if(active)setError(e.message||'Fulfillment records unavailable');}
      finally{if(active)setLoading(false);}
    }
    init();return()=>{active=false;};
  },[router]);
  const choose=async(row,choice)=>{
    if(!session?.access_token)return;
    setSaving(row.id);
    try{
      const response=await fetch('/api/winners/fulfillment',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},body:JSON.stringify({id:row.id,choice})});
      const result=await response.json();if(!response.ok)throw new Error(result.error||'Could not save your choice');
      await load(session.access_token);
    }catch(e){setError(e.message||'Could not save your choice');}
    finally{setSaving('');}
  };
  if(loading)return <div className="p-10">Loading winner fulfillment…</div>;
  return <>
    <Head><title>Winner Prize Fulfillment | PrizeHub Ethiopia</title></Head>
    <main className="min-h-screen bg-slate-50 p-4 md:p-8">
      <div className="max-w-4xl mx-auto">
        <h1 className="text-3xl font-extrabold">Your prize fulfillment</h1>
        <p className="text-slate-600 mt-2">Choose the advertised product or its guaranteed cash equivalent. There is no extra charge for choosing cash. Fulfillment is committed to the date shown on your pool.</p>
        {error&&<p className="mt-4 rounded-lg bg-red-50 p-3 text-red-700">{error}</p>}
        {rows.length===0?<div className="mt-8 bg-white border rounded-xl p-8 text-slate-600">No winner fulfillment records yet.</div>:<div className="mt-8 space-y-4">
          {rows.map(row=><section key={row.id} className="bg-white border rounded-2xl p-6 shadow-sm">
            <div className="flex flex-wrap justify-between gap-3"><div><p className="text-xs uppercase tracking-wide text-slate-500">{row.program_type} • Winner #{row.winner_rank}</p><h2 className="text-xl font-bold mt-1">{row.prize_description||'Advertised prize'}</h2></div><span className="text-sm font-semibold rounded-full bg-slate-100 px-3 py-1 h-fit">{row.status}</span></div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-4 text-sm">
              <div className="bg-slate-50 rounded-lg p-3"><p className="text-slate-500">Prize value</p><p className="font-bold">ETB {Number(row.prize_amount).toLocaleString()}</p></div>
              <div className="bg-slate-50 rounded-lg p-3"><p className="text-slate-500">Guaranteed cash equivalent</p><p className="font-bold">ETB {Number(row.cash_equivalent_value).toLocaleString()}</p></div>
              <div className="bg-slate-50 rounded-lg p-3"><p className="text-slate-500">Fulfillment date</p><p className="font-bold">{new Date(row.fulfillment_date+'T00:00:00').toLocaleDateString()}</p></div>
            </div>
            <p className="text-sm text-slate-600 mt-3">Winning seat: {row.seat_number}</p>
            {row.winner_choice?<p className="mt-4 text-sm">Your choice: <strong>{row.winner_choice==='cash'?'Cash equivalent':'Advertised product'}</strong></p>:row.status==='pending'?<div className="flex flex-wrap gap-3 mt-5">
              <button disabled={saving===row.id} onClick={()=>choose(row,'product')} className="rounded-lg border border-green-700 text-green-800 px-4 py-2 font-semibold disabled:opacity-50">Receive product</button>
              <button disabled={saving===row.id} onClick={()=>choose(row,'cash')} className="rounded-lg bg-green-700 text-white px-4 py-2 font-semibold disabled:opacity-50">Receive cash equivalent</button>
            </div>:null}
            {row.status==='fulfilled'&&row.evidence_url?<a className="inline-block mt-3 text-sm text-blue-700 underline" href={row.evidence_url} target="_blank" rel="noreferrer">View fulfillment evidence</a>:null}
            {row.admin_note&&<p className="mt-3 text-sm text-slate-600">{row.admin_note}</p>}
          </section>)}
        </div>}
      </div>
    </main>
  </>;
}
