import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import toast from 'react-hot-toast';

export default function PoolCallControls({ poolId, poolName, currentUserId, peerUserId }) {
  const [call, setCall] = useState(null);
  const [incoming, setIncoming] = useState(null);
  const [phase, setPhase] = useState('idle');
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [remoteReady, setRemoteReady] = useState(false);
  const pcRef = useRef(null);
  const localRef = useRef(null);
  const remoteRef = useRef(null);
  const handledSignals = useRef(new Set());
  const offerStarted = useRef(false);
  const callRef = useRef(null);

  const api = useCallback(async (method, body, query = '') => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token) throw new Error('Please sign in again.');
    const response = await fetch('/api/chat/calls' + query, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Call request failed.');
    return result;
  }, []);

  const stopMedia = useCallback(() => {
    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.close();
      pcRef.current = null;
    }
    if (localRef.current) localRef.current.getTracks().forEach(track => track.stop());
    localRef.current = null;
    if (remoteRef.current) remoteRef.current.getTracks().forEach(track => track.stop());
    remoteRef.current = null;
    setRemoteReady(false);
  }, []);

  const endCall = useCallback(async (notify = true) => {
    const active = callRef.current;
    if (notify && active) {
      try { await api('POST', { action: 'end', callId: active.id }); } catch (_) {}
    }
    stopMedia();
    callRef.current = null;
    setCall(null);
    setIncoming(null);
    setPhase('idle');
    offerStarted.current = false;
    handledSignals.current.clear();
  }, [api, stopMedia]);

  useEffect(() => () => { stopMedia(); }, [stopMedia]);

  const sendSignal = useCallback(async (active, kind, payload) => {
    await api('POST', { action: 'signal', callId: active.id, kind, payload });
  }, [api]);

  const createPeer = useCallback(async (active, iceServers) => {
    if (pcRef.current) return pcRef.current;
    const pc = new RTCPeerConnection({ iceServers: iceServers || [{ urls: 'stun:stun.l.google.com:19302' }] });
    pcRef.current = pc;
    const local = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
    localRef.current = local;
    local.getTracks().forEach(track => pc.addTrack(track, local));
    const remote = new MediaStream();
    remoteRef.current = remote;
    pc.ontrack = event => {
      event.streams[0]?.getTracks().forEach(track => remote.addTrack(track));
      setRemoteReady(true);
    };
    pc.onicecandidate = event => {
      if (event.candidate) sendSignal(active, 'ice-candidate', event.candidate.toJSON()).catch(() => {});
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
        toast.error('Call connection lost. Check your network and TURN configuration.');
      }
    };
    return pc;
  }, [sendSignal]);

  const startCall = async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) throw new Error('This browser does not support video calls.');
      const result = await api('POST', { action: 'start', poolId, calleeUserId: peerUserId });
      callRef.current = result.call;
      setCall(result.call);
      setPhase('ringing');
      toast.success('Calling pool participant…');
    } catch (error) { toast.error(error.message); }
  };

  const acceptCall = async () => {
    try {
      const result = await api('POST', { action: 'accept', callId: incoming.id });
      callRef.current = result.call;
      setCall(result.call);
      setIncoming(null);
      setPhase('connecting');
    } catch (error) { toast.error(error.message); }
  };

  useEffect(() => {
    if (!currentUserId || !poolId) return undefined;
    let stopped = false;
    const poll = async () => {
      try {
        const result = await api('GET', null);
        if (stopped) return;
        const activeCalls = (result.calls || []).filter(item => item.pool_id === poolId);
        const offered = activeCalls.find(item => item.callee_user_id === currentUserId && item.status === 'ringing');
        if (offered && !callRef.current) setIncoming(offered);
        const mine = callRef.current;
        if (!mine) return;
        const refreshed = activeCalls.find(item => item.id === mine.id);
        if (refreshed) {
          callRef.current = refreshed;
          setCall(refreshed);
          if (refreshed.status === 'rejected' || refreshed.status === 'missed' || refreshed.status === 'ended') {
            toast('Call ended.');
            await endCall(false);
            return;
          }
          if (refreshed.status === 'accepted' && refreshed.caller_user_id === currentUserId && !offerStarted.current) {
            offerStarted.current = true;
            const pc = await createPeer(refreshed, result.iceServers);
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            await sendSignal(refreshed, 'offer', pc.localDescription.toJSON());
            setPhase('connecting');
          }
        }
        if (mine) {
          const details = await api('GET', null, '?callId=' + encodeURIComponent(mine.id));
          for (const signal of details.signals || []) {
            if (handledSignals.current.has(signal.id)) continue;
            handledSignals.current.add(signal.id);
            const pc = await createPeer(mine, details.iceServers);
            if (signal.kind === 'offer' && mine.callee_user_id === currentUserId) {
              await pc.setRemoteDescription(new RTCSessionDescription(signal.payload));
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              await sendSignal(mine, 'answer', pc.localDescription.toJSON());
              setPhase('connecting');
            } else if (signal.kind === 'answer' && mine.caller_user_id === currentUserId) {
              await pc.setRemoteDescription(new RTCSessionDescription(signal.payload));
            } else if (signal.kind === 'ice-candidate' && signal.sender_user_id !== currentUserId) {
              try { await pc.addIceCandidate(new RTCIceCandidate(signal.payload)); } catch (_) {}
            }
          }
          const ids = (details.signals || []).filter(s => handledSignals.current.has(s.id)).map(s => s.id);
          if (ids.length) await api('POST', { action: 'ack-signals', callId: mine.id, signalIds: ids });
        }
      } catch (error) {
        if (!stopped && error.message && !error.message.includes('401')) console.warn('Call polling:', error.message);
      }
    };
    poll();
    const timer = setInterval(poll, 1800);
    return () => { stopped = true; clearInterval(timer); };
  }, [api, currentUserId, poolId, createPeer, sendSignal, endCall]);

  const toggleMute = () => {
    localRef.current?.getAudioTracks().forEach(track => { track.enabled = muted; });
    setMuted(!muted);
  };
  const toggleCamera = () => {
    localRef.current?.getVideoTracks().forEach(track => { track.enabled = cameraOff; });
    setCameraOff(!cameraOff);
  };

  if (peerUserId === currentUserId) return null;
  return (
    <div className="inline-flex items-center gap-2 flex-wrap">
      {phase === 'idle' && peerUserId && <button type="button" onClick={startCall} className="text-xs rounded-lg border border-green-600 text-green-700 px-2 py-1 hover:bg-green-50" title="Start a video call">📹 Call</button>}
      {incoming && !call && (
        <div className="fixed z-[70] bottom-24 right-4 bg-white shadow-2xl border rounded-xl p-4 w-72">
          <p className="font-semibold">Incoming pool video call</p>
          <p className="text-sm text-gray-600 mb-3">{poolName}</p>
          <div className="flex gap-2"><button onClick={acceptCall} className="flex-1 bg-green-600 text-white rounded-lg py-2">Accept</button><button onClick={async () => { try { await api('POST', { action: 'reject', callId: incoming.id }); setIncoming(null); } catch (e) { toast.error(e.message); } }} className="flex-1 border rounded-lg py-2">Decline</button></div>
        </div>
      )}
      {call && (
        <div className="fixed z-[70] inset-0 bg-black/90 flex flex-col items-center justify-center p-4">
          <div className="w-full max-w-3xl">
            <div className="flex justify-between text-white mb-3"><div><p className="font-semibold">{poolName} call</p><p className="text-sm text-gray-300">{phase === 'ringing' ? 'Ringing…' : remoteReady ? 'Connected' : 'Connecting…'}</p></div><button onClick={() => endCall(true)} className="bg-red-600 rounded-lg px-4 py-2">End call</button></div>
            <div className="relative bg-gray-900 rounded-2xl overflow-hidden aspect-video">
              <video autoPlay playsInline ref={node => { if (node && remoteRef.current && node.srcObject !== remoteRef.current) node.srcObject = remoteRef.current; }} className="w-full h-full object-cover" />
              <video autoPlay muted playsInline ref={node => { if (node && localRef.current && node.srcObject !== localRef.current) node.srcObject = localRef.current; }} className="absolute bottom-3 right-3 w-1/4 rounded-xl border-2 border-white object-cover" />
              {!remoteReady && <div className="absolute inset-0 flex items-center justify-center text-white">Waiting for the other participant…</div>}
            </div>
            <div className="flex justify-center gap-3 mt-4"><button onClick={toggleMute} className="bg-white rounded-full px-4 py-2">{muted ? 'Unmute' : 'Mute'}</button><button onClick={toggleCamera} className="bg-white rounded-full px-4 py-2">{cameraOff ? 'Camera on' : 'Camera off'}</button></div>
          </div>
        </div>
      )}
    </div>
  );
}
