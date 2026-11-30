import { useEffect,useState } from 'react';
import { useRouter } from 'next/router';
import Head from 'next/head';
import { supabase } from '../../lib/supabase';

export default function AdminShopFees() {
  const router=useRouter();
  const [session,setSession]=useState(null);
  const [config,setConfig]=useState({trigger_rate:2,fee_rate:2});
  const [rows,setRows]=useState([]);
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [references,setReferences]=useState({});
  const [error,setError]=useState('');

  const load=async token=>{
    const headers={Authorization:'Bearer '+token};
    const [cfg,ledger]=await Promise.all([
      fetch('/api/admin/shop-fees/config',{headers}),
      fetch('/api/admin/shop-fees/list',{headers})
    ]);
    const cfgData=await cfg.json(); const ledgerData=await ledger.json();
    if(!cfg.ok) throw new Error(cfgData.error||'Could not load fee configuration');
    if(!ledger.ok) throw new Error(ledgerData.error||'Could not load fee ledger');
    setConfig(cfgData); setRows(ledgerData.rows||[]);
    setReferences(Object.fromEntries((ledgerData.rows||[]).map(row=>[row.shop_id,row.payment_reference||''])));
  };

  useEffect(()=>{
    let active=true;
    async function init(){
      try{
        const {data:{session:current}}=await supabase.auth.getSession();
        if(!current?.access_token){router.replace('/login');return;}
        if(active){setSession(current);await load(current.access_token);}
      }catch(e){if(active)setError(e.message||'Admin fee tools unavailable');}
      finally{if(active)setLoading(false);}
    }
    init(); return()=>{active=false;};
  },[router]);

  const saveConfig=async()=>{
    if(!session?.access_token)return;
    setSaving(true);
    try{
      const response=await fetch('/api/admin/shop-fees/config',{
        method:'PATCH',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},
        body:JSON.stringify({triggerRate:Number(config.trigger_rate),feeRate:Number(config.fee_rate)})
      });
      const result=await response.json();if(!response.ok)throw new Error(result.error||'Save failed');
      setConfig(result);alert('Shop fee rules saved.');
    }catch(e){alert(e.message||'Could not save fee rules');}
    finally{setSaving(false);}
  };

  const verifyFee=async row=>{
    if(!session?.access_token)return;
    const paymentReference=(references[row.shop_id]||'').trim();
    if(paymentReference.length<3){alert('Enter the payment reference first.');return;}
    try{
      const response=await fetch('/api/admin/shop-fees/verify',{
        method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},
        body:JSON.stringify({shopId:row.shop_id,paymentReference})
      });
      const result=await response.json();if(!response.ok)throw new Error(result.error||'Verification failed');
      await load(session.access_token);
      alert('Fee verified and shop reactivated.');
    }catch(e){alert(e.message||'Fee verification failed');}
  };

  if(loading)return <div className="p-10">Loading platform fee tools…</div>;
  return <>
    <Head><title>Shop Platform Fees | Admin</title></Head>
    <main className="min-h-screen bg-slate-50 p-4 md:p-8">
      <div className="max-w-6xl mx-auto">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div><h1 className="text-3xl font-extrabold">Independent Shop Platform Fees</h1><p className="text-slate-600 mt-1">Only Platform Admin can change the trigger and fee rates.</p></div>
          <button onClick={()=>router.push('/admin/dashboard')} className="border rounded-lg px-4 py-2">Admin dashboard</button>
        </div>
        {error&&<p className="mt-4 p-3 rounded bg-red-50 text-red-700">{error}</p>}
        <section className="mt-6 bg-white border rounded-2xl p-6">
          <h2 className="font-bold text-lg">Platform-controlled fee rules</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4">
            <label className="text-sm">Collection trigger (% of offer target)
              <input type="number" min="0.01" max="100" step="0.01" value={config.trigger_rate} onChange={e=>setConfig(prev=>({...prev,trigger_rate:e.target.value}))} className="block w-full border rounded-lg px-3 py-2 mt-1"/>
            </label>
            <label className="text-sm">Platform fee (% of offer target)
              <input type="number" min="0.01" max="100" step="0.01" value={config.fee_rate} onChange={e=>setConfig(prev=>({...prev,fee_rate:e.target.value}))} className="block w-full border rounded-lg px-3 py-2 mt-1"/>
            </label>
          </div>
          <p className="text-xs text-slate-500 mt-3">Default: trigger at 2% of target and charge the full 2% of target. Shop owners cannot change these rates.</p>
          <button onClick={saveConfig} disabled={saving} className="mt-4 rounded-lg bg-slate-900 text-white px-5 py-2 font-semibold disabled:opacity-50">{saving?'Saving…':'Save fee rules'}</button>
        </section>
        <section className="mt-8 bg-white border rounded-2xl p-6">
          <h2 className="font-bold text-lg">Fee ledger and shop reactivation</h2>
          <div className="overflow-x-auto mt-4">
            <table className="w-full text-sm">
              <thead><tr className="text-left border-b"><th className="p-2">Shop</th><th className="p-2">Target</th><th className="p-2">Trigger</th><th className="p-2">Fee due</th><th className="p-2">Status</th><th className="p-2">Payment reference / action</th></tr></thead>
              <tbody>
                {rows.map(row=><tr key={row.id} className="border-b align-top">
                  <td className="p-2 font-semibold">{row.shop?.shop_name||row.shop_id}</td>
                  <td className="p-2">ETB {Number(row.offer_target||0).toLocaleString()}</td>
                  <td className="p-2">ETB {Number(row.trigger_amount||0).toLocaleString()}</td>
                  <td className="p-2 font-semibold">ETB {Number(row.fee_amount||0).toLocaleString()}</td>
                  <td className="p-2">{row.status}</td>
                  <td className="p-2 min-w-64">
                    <input value={references[row.shop_id]||''} onChange={e=>setReferences(prev=>({...prev,[row.shop_id]:e.target.value}))} className="w-full border rounded px-2 py-1" placeholder="Payment reference"/>
                    <button onClick={()=>verifyFee(row)} className="mt-2 rounded bg-green-700 text-white px-3 py-1.5">Verify and reactivate</button>
                  </td>
                </tr>)}
                {rows.length===0&&<tr><td colSpan="6" className="p-6 text-center text-slate-500">No shop fees have been triggered yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </main>
  </>;
}
