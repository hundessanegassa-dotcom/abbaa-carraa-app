import { useState, useEffect, useRef } from 'react';
import { supabase } from '../lib/supabase';
import toast from 'react-hot-toast';
import PoolCallControls from './PoolCallControls';

export default function LiveChat({ poolId, poolName }) {
  const [messages, setMessages] = useState([]);
  const [newMessage, setNewMessage] = useState('');
  const [user, setUser] = useState(null);
  const [userProfile, setUserProfile] = useState(null);
  const [isOpen, setIsOpen] = useState(false);
  const [participants, setParticipants] = useState(0);
  const [selectedCallPeer, setSelectedCallPeer] = useState(null);
  const messagesEndRef = useRef(null);

  useEffect(() => {
    if (!poolId) return undefined;
    let active = true;
    const syncUser = async () => {
      const { data: { user: currentUser } } = await supabase.auth.getUser();
      if (!active) return;
      setUser(currentUser || null);
      if (currentUser) {
        await fetchMessages();
        const { data: profile } = await supabase.from('profiles').select('full_name').eq('id', currentUser.id).maybeSingle();
        if (active) setUserProfile(profile || null);
      } else setUserProfile(null);
    };
    syncUser();
    fetchMessages();
    fetchParticipants();
    const { data: authListener } = supabase.auth.onAuthStateChange(() => { syncUser(); });
    const cleanupSubscription = setupRealtimeSubscription();
    return () => { active = false; authListener?.subscription?.unsubscribe(); if (cleanupSubscription) cleanupSubscription(); };
  }, [poolId]);

  async function fetchUser() {
    const { data: { user } } = await supabase.auth.getUser();
    setUser(user);
    if (user) {
      const { data: profile } = await supabase.from('profiles').select('full_name').eq('id', user.id).single();
      setUserProfile(profile);
    }
  }

  async function fetchMessages() {
    const { data, error } = await supabase.from('chat_messages').select('*, profiles(full_name)')
      .eq('pool_id', poolId).order('created_at', { ascending: true }).limit(100);
    if (!error && data) { setMessages(data); scrollToBottom(); }
  }

  async function fetchParticipants() {
    const thirtyMinutesAgo = new Date(Date.now() - 30 * 60 * 1000).toISOString();
    const { data, error } = await supabase.from('chat_messages').select('user_id', { distinct: true })
      .eq('pool_id', poolId).gte('created_at', thirtyMinutesAgo);
    if (!error && data) setParticipants(data.length);
  }

  function setupRealtimeSubscription() {
    const subscription = supabase.channel('chat:' + poolId)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages', filter: 'pool_id=eq.' + poolId }, payload => {
        setMessages(prev => [...prev, payload.new]);
        scrollToBottom();
        fetchParticipants();
      }).subscribe();
    return () => subscription.unsubscribe();
  }

  function scrollToBottom() {
    setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 100);
  }

  async function sendMessage(event) {
    event.preventDefault();
    if (!newMessage.trim()) return;
    if (!user) { toast.error('Please login to chat'); return; }
    try {
      const { error } = await supabase.from('chat_messages').insert({ pool_id: poolId, user_id: user.id, message: newMessage.trim() });
      if (error) throw error;
      setNewMessage('');
    } catch (error) {
      console.error('Send message error:', error);
      toast.error('Failed to send message');
    }
  }

  function formatTime(timestamp) {
    return new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  return (
    <>
      {/* Keep the call listener mounted even when the chat panel is closed, so incoming calls are not missed. */}
      {user && <div className="fixed bottom-4 right-20 z-[51]">
        <PoolCallControls poolId={poolId} poolName={poolName} currentUserId={user.id} peerUserId={selectedCallPeer?.id || null} />
      </div>}

      <button type="button" aria-label={isOpen ? 'Close live chat' : 'Open live chat'} aria-expanded={isOpen}
        onClick={() => setIsOpen(!isOpen)}
        className="fixed bottom-24 md:bottom-5 right-4 z-[1000] inline-flex items-center gap-2 rounded-full bg-emerald-700 px-4 py-3 font-semibold text-white shadow-xl ring-2 ring-white hover:bg-emerald-800 focus:outline-none focus:ring-4 focus:ring-emerald-200 transition">
        <span aria-hidden="true">{isOpen ? '✕' : '💬'}</span><span className="text-sm">{isOpen ? 'Close chat' : 'Live Chat'}</span>
        {participants > 0 && !isOpen && <span className="absolute -top-1 -right-1 bg-red-500 text-white text-xs rounded-full w-5 h-5 flex items-center justify-center">{participants}</span>}
      </button>

      {isOpen && (
        <div className="fixed bottom-20 right-4 w-[min(24rem,calc(100vw-2rem))] h-[min(34rem,calc(100vh-7rem))] bg-white rounded-xl shadow-2xl flex flex-col z-50 border border-gray-200">
          <div className="bg-gradient-to-r from-green-700 to-teal-700 text-white p-3 rounded-t-xl flex justify-between items-center gap-2">
            <div className="min-w-0">
              <span className="block font-semibold">💬 {poolName} Live Chat</span>
              <span className="text-xs text-green-100">Chat with verified pool participants.</span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button type="button" onClick={() => {
                const latestParticipant = [...messages].reverse().find(msg => msg.user_id && msg.user_id !== user?.id);
                if (!latestParticipant) {
                  toast('A participant must send a chat message before you can call them.');
                  return;
                }
                setSelectedCallPeer({ id: latestParticipant.user_id, name: latestParticipant.profiles?.full_name || 'Pool participant' });
              }} className="rounded-lg bg-white px-2.5 py-2 text-xs font-bold text-emerald-800 shadow-sm hover:bg-emerald-50">📹 Video call</button>
              <button type="button" aria-label="Close live chat" onClick={() => setIsOpen(false)}>✕</button>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {messages.length === 0 ? <p className="text-center text-gray-400">No messages yet. Be the first!</p> : messages.map((msg, idx) => {
              const isOwn = msg.user_id === user?.id;
              return (
                <div key={msg.id || idx} className={'flex ' + (isOwn ? 'justify-end' : 'justify-start')}>
                  <div className={'max-w-[82%] rounded-lg p-2 ' + (isOwn ? 'bg-green-100' : 'bg-gray-100')}>
                    {!isOwn && <p className="text-xs font-bold text-green-700">{msg.profiles?.full_name || 'Pool participant'}</p>}
                    <p className="text-sm break-words">{msg.message}</p>
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs text-gray-400">{formatTime(msg.created_at)}</p>
                      {user && !isOwn && msg.user_id && <button type="button"
                        onClick={() => setSelectedCallPeer({ id: msg.user_id, name: msg.profiles?.full_name || 'Pool participant' })}
                        className="inline-flex items-center rounded-full bg-emerald-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-800">📹 Call</button>}
                    </div>
                  </div>
                </div>
              );
            })}
            <div ref={messagesEndRef} />
          </div>
          {user && <div className="border-t bg-emerald-50 px-3 py-2 flex items-center justify-between gap-2 text-xs">
            <span className="min-w-0 truncate text-emerald-900">{selectedCallPeer ? 'Selected: ' + selectedCallPeer.name : 'Select a participant to call'}</span>
            <span className="shrink-0 font-bold text-emerald-800">Use 📹 Call button beside their message</span>
            {selectedCallPeer && <button type="button" onClick={() => setSelectedCallPeer(null)} className="text-gray-500">Clear</button>}
          </div>}
          {user ? <form onSubmit={sendMessage} className="border-t p-2 flex gap-2">
            <input type="text" value={newMessage} onChange={event => setNewMessage(event.target.value)}
              placeholder="Type a message..." className="min-w-0 flex-1 p-2 border rounded-lg text-sm" />
            <button type="submit" className="bg-green-700 text-white px-3 py-1 rounded-lg text-sm font-semibold">Send</button>
          </form> : <div className="border-t bg-slate-50 p-3 text-center"><p className="text-sm text-slate-600">Sign in to send messages and join pool calls.</p><button type="button" onClick={() => { const next = window.location.pathname + window.location.search; localStorage.setItem('abbaa_redirect_after_login', next); sessionStorage.setItem('redirectAfterLogin', next); window.location.assign('/login?next=' + encodeURIComponent(next)); }} className="mt-2 inline-flex items-center justify-center rounded-lg bg-emerald-700 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-800">Sign in to chat</button></div>}
        </div>
      )}
    </>
  );
}
