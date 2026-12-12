import { useEffect, useState } from 'react';
import Link from 'next/link';
import { supabase } from '../../lib/supabase';

export default function CommunityPage() {
  const [categories,setCategories]=useState([]);
  const [topics,setTopics]=useState([]);
  const [categoryId,setCategoryId]=useState('all');
  const [loading,setLoading]=useState(true);
  const [user,setUser]=useState(null);
  const [showComposer,setShowComposer]=useState(false);
  const [title,setTitle]=useState('');
  const [body,setBody]=useState('');
  const [newCategory,setNewCategory]=useState('');
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  async function load(){
    setLoading(true); setError('');
    try{
      const {data:{user}}=await supabase.auth.getUser(); setUser(user||null);
      const {data:{session}}=await supabase.auth.getSession();
      const response=await fetch('/api/community',{headers:session?.access_token?{Authorization:'Bearer '+session.access_token}:{},cache:'no-store'});
      const data=await response.json(); if(!response.ok) throw new Error(data.error||'Could not load discussions');
      setCategories(data.categories||[]); setTopics(data.topics||[]);
      if(!newCategory && data.categories?.length) setNewCategory(data.categories[0].id);
    }catch(e){setError(e.message||'Could not load community');}finally{setLoading(false);}
  }
  useEffect(()=>{load();},[]);
  const visibleTopics=categoryId==='all'?topics:topics.filter(t=>t.category_id===categoryId);
  async function submit(e){
    e.preventDefault(); setSaving(true);setError('');
    try{
      const {data:{session}}=await supabase.auth.getSession();
      if(!session?.access_token) throw new Error('Please sign in to start a discussion.');
      const response=await fetch('/api/community',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},body:JSON.stringify({categoryId:newCategory,title,body})});
      const data=await response.json();if(!response.ok)throw new Error(data.error||'Could not publish topic');
      setTitle('');setBody('');setShowComposer(false);await load();
    }catch(e){setError(e.message||'Could not publish topic');}finally{setSaving(false);}
  }
  return <div className="min-h-screen bg-slate-50 py-8 px-4"><div className="max-w-6xl mx-auto">
    <div className="rounded-2xl bg-gradient-to-r from-slate-900 to-teal-800 text-white p-7 md:p-10 mb-7">
      <p className="text-sm uppercase tracking-widest text-teal-200 font-semibold">Abbaa Carraa Ethiopia</p>
      <h1 className="text-3xl md:text-4xl font-bold mt-2">Community Forum</h1>
      <p className="mt-3 text-slate-200 max-w-2xl">Connect, ask questions and share experiences with participants, creators, shops and partners across Ethiopia.</p>
      <div className="mt-5 flex flex-wrap gap-3"><button onClick={()=>user?setShowComposer(v=>!v):window.location.assign('/login?redirect=/community')} className="rounded-lg bg-white text-slate-900 font-semibold px-5 py-3">{showComposer?'Close':'Start a discussion'}</button><a href="https://t.me/" target="_blank" rel="noreferrer" className="rounded-lg border border-white/50 px-5 py-3">Telegram community</a></div>
    </div>
    {error&&<div role="alert" className="mb-4 rounded-lg bg-red-50 text-red-700 p-3">{error}</div>}
    {showComposer&&<form onSubmit={submit} className="bg-white rounded-xl border p-5 mb-6 space-y-3">
      <h2 className="font-bold text-xl">Create a discussion</h2>
      <select value={newCategory} onChange={e=>setNewCategory(e.target.value)} className="w-full border rounded-lg p-3" required>{categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select>
      <input value={title} onChange={e=>setTitle(e.target.value)} minLength={8} maxLength={180} placeholder="Discussion title" className="w-full border rounded-lg p-3" required/>
      <textarea value={body} onChange={e=>setBody(e.target.value)} minLength={10} maxLength={12000} rows={5} placeholder="What would you like to discuss?" className="w-full border rounded-lg p-3" required/>
      <button disabled={saving} className="bg-teal-700 text-white rounded-lg px-5 py-3 font-semibold disabled:opacity-50">{saving?'Publishing…':'Publish discussion'}</button>
    </form>}
    <div className="flex flex-wrap gap-2 mb-5"><button onClick={()=>setCategoryId('all')} className={`px-4 py-2 rounded-full text-sm ${categoryId==='all'?'bg-slate-900 text-white':'bg-white border'}`}>All topics</button>{categories.map(c=><button key={c.id} onClick={()=>setCategoryId(c.id)} className={`px-4 py-2 rounded-full text-sm ${categoryId===c.id?'bg-teal-700 text-white':'bg-white border'}`}>{c.name}</button>)}</div>
    {loading?<div className="bg-white rounded-xl p-8 text-center">Loading community…</div>:visibleTopics.length===0?<div className="bg-white rounded-xl p-10 text-center border"><h2 className="font-semibold text-lg">No discussions yet</h2><p className="text-slate-500 mt-2">Start the first conversation in this community.</p></div>:<div className="grid gap-3">{visibleTopics.map(t=><Link key={t.id} href={`/community/${t.id}`} className="block bg-white border rounded-xl p-5 hover:border-teal-400 hover:shadow-sm transition"><div className="flex flex-wrap justify-between gap-2"><span className="text-xs font-semibold uppercase text-teal-700">{categories.find(c=>c.id===t.category_id)?.name||'Community'}</span>{t.is_pinned&&<span className="text-xs text-amber-700">Pinned</span>}</div><h2 className="font-bold text-lg mt-2">{t.title}</h2><p className="text-slate-600 mt-1 line-clamp-2">{t.body}</p><div className="text-xs text-slate-500 mt-3">{new Date(t.created_at).toLocaleString()} · {t.reply_count} replies · {t.like_count} likes</div></Link>)}</div>}
  </div></div>;
}
