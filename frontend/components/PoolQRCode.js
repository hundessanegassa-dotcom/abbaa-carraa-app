import { useEffect,useState } from 'react';
import QRCode from 'qrcode';
export default function PoolQRCode({poolId,poolName,url}){
 const [dataUrl,setDataUrl]=useState('');
 const [error,setError]=useState('');
 const [poolUrl,setPoolUrl]=useState('');
 useEffect(()=>{
  if(!poolId&&!url)return;
  const origin=typeof window!=='undefined'?window.location.origin:'https://abbaa-carraa-ethiopia.vercel.app';
  const targetUrl=url?new URL(url,origin).toString():origin+'/pools/'+encodeURIComponent(poolId);
  setPoolUrl(targetUrl);
  QRCode.toDataURL(targetUrl,{width:320,margin:2,errorCorrectionLevel:'H',color:{dark:'#102A43',light:'#FFFFFF'}})
   .then(setDataUrl).catch(()=>setError('QR code could not be generated.'));
 },[poolId,poolName,url]);
 if(!poolId&&!url)return null;
 return <section className="bg-white rounded-2xl border shadow-sm p-5 mb-6 flex flex-col sm:flex-row items-center gap-5">
  <div className="shrink-0 text-center">{dataUrl?<img src={dataUrl} alt={'QR code for '+poolName} className="w-40 h-40 border rounded-lg p-2"/>:<div className="w-40 h-40 bg-slate-100 rounded-lg flex items-center justify-center text-sm text-slate-500">{error||'Preparing QR…'}</div>}</div>
  <div className="flex-1 text-center sm:text-left"><h2 className="font-bold text-lg">Share this pool</h2><p className="text-sm text-slate-600 mt-1">Scan this unique QR code to open the official pool page, review its details and participate when the pool is eligible.</p><div className="flex flex-wrap gap-2 mt-4 justify-center sm:justify-start">{dataUrl&&<a href={dataUrl} download={'abbaa-carraa-'+String(poolId || (poolName || 'shared-pool').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'') || 'shared-pool')+'.png'} className="rounded-lg bg-teal-700 text-white px-4 py-2 text-sm font-semibold">Download QR (PNG)</a>}<a href={'https://t.me/share/url?url='+encodeURIComponent(poolUrl)+'&text='+encodeURIComponent(poolName||'Abbaa Carraa pool')} target="_blank" rel="noreferrer" className="rounded-lg border px-4 py-2 text-sm font-semibold">Share on Telegram</a><button type="button" onClick={()=>{if(navigator.clipboard&&poolUrl)navigator.clipboard.writeText(poolUrl);}} className="rounded-lg border px-4 py-2 text-sm font-semibold">Copy pool link</button></div></div>
 </section>;
}
