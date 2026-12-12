import {useCallback,useEffect,useState} from 'react';
import Head from 'next/head';
import {useRouter} from 'next/router';
import {supabase} from '../lib/supabase';

const money=v=>'ETB '+Number(v||0).toLocaleString('en-ET');
export default function PartnerFees(){
 const router=useRouter();
 const [fees,setFees]=useState([]);
 const [token,setToken]=useState('');
 const [userId,setUserId]=useState('');
 const [proofFiles,setProofFiles]=useState({});
 const [busy,setBusy]=useState('');
 const [error,setError]=useState('');
 const [loading,setLoading]=useState(true);
 const load=useCallback(async t=>{
  const r=await fetch('/api/pools/partner-fee',{headers:{Authorization:'Bearer '+t},cache:'no-store'});
  const b=await r.json();if(!r.ok)throw new Error(b.error||'Could not load fees');setFees(b.fees||[]);
 },[]);
 useEffect(()=>{
  let alive=true;
  (async()=>{
   try{
    const {data:{session}}=await supabase.auth.getSession();
    if(!session?.access_token){router.replace('/login');return;}
    if(!alive)return;setToken(session.access_token);setUserId(session.user.id);await load(session.access_token);
   }catch(e){if(alive)setError(e.message);}
   finally{if(alive)setLoading(false);}
  })();
  return()=>{alive=false;};
 },[router,load]);
 async function submit(item){
  const file=proofFiles[item.id];
  if(!file){setError('Choose your payment screenshot first.');return;}
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>5*1024*1024){setError('Use a JPG, PNG or WEBP screenshot up to 5 MB.');return;}
  setBusy(item.id);setError('');
  try{
   const ext=file.type==='image/png'?'png':file.type==='image/webp'?'webp':'jpg';
   const path=userId+'/partner-fees/'+item.id+'-'+Date.now()+'.'+ext;
   const {error:uploadError}=await supabase.storage.from('payment-proofs').upload(path,file,{upsert:false,contentType:file.type});
   if(uploadError)throw new Error(uploadError.message||'Payment screenshot upload failed');
   const r=await fetch('/api/pools/partner-fee',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({requestId:item.id,proofPath:path})});
   const b=await r.json();if(!r.ok)throw new Error(b.error||'Submission failed');
   setProofFiles(current=>({...current,[item.id]:null}));await load(token);
  }catch(e){setError(e.message);}
  finally{setBusy('');}
 }
 return <><Head><title>Partner Platform Fees | Abbaa Carraa</title></Head>
 <main className="mx-auto max-w-4xl p-5 md:p-8">
  <div className="mb-6"><a href="/dashboard" className="text-sm text-blue-700">← Dashboard</a><h1 className="mt-3 text-2xl font-bold">Platform Fee payments</h1><p className="mt-2 text-sm text-slate-600">Your approved pool remains publicly visible. When verified base collections reach the 5% fee amount, new reservations pause until Super Admin verifies your payment.</p></div>
  {error&&<p className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
  {loading?<p>Loading…</p>:fees.length===0?<div className="rounded-xl border bg-white p-6 text-slate-600">No partner Platform Fee is currently due.</div>:
   <div className="space-y-4">{fees.map(item=><section key={item.id} className="rounded-xl border bg-white p-5">
    <h2 className="font-bold">Pool {item.pool_id}</h2>
    <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
     <div><p className="text-slate-500">Approved collection target</p><b>{money(item.approved_collection_target)}</b></div>
     <div><p className="text-slate-500">Platform Fee (5%)</p><b>{money(item.platform_fee_amount)}</b></div>
     <div><p className="text-slate-500">Verified base collection</p><b>{money(item.verified_collection)}</b></div>
     <div><p className="text-slate-500">Fee status</p><b className="capitalize">{item.fee_status}</b></div>
    </div>
    {item.fee_status==='due'&&<div className="mt-4 space-y-2">
     <label className="block text-sm font-medium">Upload payment screenshot (JPG, PNG or WEBP; max 5 MB)</label>
     <input type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>setProofFiles(p=>({...p,[item.id]:e.target.files?.[0]||null}))} className="block w-full rounded-lg border p-3 text-sm"/>
     <button disabled={busy===item.id||!proofFiles[item.id]} onClick={()=>submit(item)} className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy===item.id?'Submitting…':'Submit payment proof'}</button>
    </div>}
    {item.fee_status==='pending'&&<p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">Payment proof submitted. Awaiting Super Admin verification. New reservations remain paused until verification.</p>}
    {item.fee_status==='paid'&&<p className="mt-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">Platform Fee verified.</p>}
   </section>)}</div>}
 </main></>;
}
