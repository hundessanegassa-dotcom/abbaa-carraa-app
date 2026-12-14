import { createHmac, randomUUID } from 'crypto';
import { getSupabaseAdmin, getAuthenticatedUser } from '../../../lib/server/paymentSecurity';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ACTIVE_CALL_STATUSES = ['ringing', 'accepted'];

function iceServers() {
  const servers = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
  const turnUrl = process.env.TURN_URL;
  const turnSecret = process.env.TURN_SHARED_SECRET;
  if (turnUrl && turnSecret) {
    const expires = Math.floor(Date.now() / 1000) + 3600;
    const username = String(expires);
    const credential = createHmac('sha1', turnSecret).update(username).digest('base64');
    servers.push({ urls: turnUrl.split(',').map(value => value.trim()).filter(Boolean), username, credential });
  }
  return { iceServers: servers, turnConfigured: servers.length > 1 };
}

async function isVerifiedPoolMember(db, poolId, userId) {
  const checks = await Promise.all([
    db.from('regular_pool_participants').select('id').eq('pool_id', poolId).eq('user_id', userId)
      .eq('payment_status', 'verified').or('status.eq.active,status.is.null').limit(1),
    db.from('merkato_vip_participants').select('id').eq('pool_id', poolId).eq('user_id', userId)
      .eq('payment_status', 'verified').eq('status', 'active').limit(1),
    db.from('city_vip_participants').select('id').eq('pool_id', poolId).eq('user_id', userId)
      .eq('payment_status', 'verified').eq('status', 'active').limit(1),
    db.from('contributions').select('id').eq('pool_id', poolId).eq('user_id', userId)
      .eq('status', 'completed').limit(1),
    db.from('shop_participants').select('id').eq('shop_id', poolId).eq('user_id', userId)
      .eq('status', 'active').limit(1),
    db.from('city_vip_chat_rooms').select('city_id,pool_type,period_start').eq('chat_pool_id', poolId).maybeSingle()
  ]);
  if (checks.some((result, index) => index !== 5 && result.error)) throw new Error('Could not verify pool chat membership.');
  const cityRoom = checks[5]?.data;
  let cityMember = false;
  if (cityRoom) {
    const { data, error } = await db.from('city_vip_participants').select('id')
      .eq('city_id', cityRoom.city_id).eq('pool_type', cityRoom.pool_type)
      .eq('period_start', cityRoom.period_start).eq('user_id', userId)
      .eq('payment_status', 'verified').or('status.eq.active,status.is.null').limit(1);
    if (error) throw new Error('Could not verify City VIP membership.');
    cityMember = !!data?.length;
  }
  return checks.slice(0, 5).some(result => result.data?.length) || cityMember;
}

async function getCallForParticipant(db, callId, userId) {
  const { data, error } = await db.from('chat_call_sessions').select('*').eq('id', callId).maybeSingle();
  if (error) throw error;
  if (!data || ![data.caller_user_id, data.callee_user_id].includes(userId)) return null;
  return data;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Vary', 'Authorization');
  if (!['GET', 'POST'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in to use pool calls.' });
    const db = getSupabaseAdmin();

    if (req.method === 'GET') {
      const callId = String(req.query.callId || '');
      if (callId) {
        if (!UUID.test(callId)) return res.status(400).json({ error: 'Invalid call.' });
        const call = await getCallForParticipant(db, callId, user.id);
        if (!call) return res.status(404).json({ error: 'Call not found.' });
        const { data: signals, error } = await db.from('chat_call_signals').select('id, sender_user_id, kind, payload, created_at')
          .eq('call_id', callId).eq('target_user_id', user.id).order('created_at', { ascending: true }).limit(100);
        if (error) throw error;
        return res.status(200).json({ call, signals: signals || [], ...iceServers() });
      }

      const staleBefore = new Date(Date.now() - 45 * 1000).toISOString();
      const { error: staleError } = await db.from('chat_call_sessions').update({ status: 'missed', ended_at: new Date().toISOString(), updated_at: new Date().toISOString() })
        .eq('status', 'ringing').lt('created_at', staleBefore);
      if (staleError) throw staleError;
      const { data: calls, error } = await db.from('chat_call_sessions').select('*')
        .or('caller_user_id.eq.' + user.id + ',callee_user_id.eq.' + user.id)
        .in('status', ACTIVE_CALL_STATUSES).order('created_at', { ascending: false }).limit(10);
      if (error) throw error;
      return res.status(200).json({ calls: calls || [], ...iceServers() });
    }

    const action = String(req.body?.action || '');
    const callId = String(req.body?.callId || '');
    if (action === 'start') {
      const poolId = String(req.body?.poolId || '');
      const calleeUserId = String(req.body?.calleeUserId || '');
      if (!UUID.test(poolId) || !UUID.test(calleeUserId) || calleeUserId === user.id) {
        return res.status(400).json({ error: 'Choose a valid pool member to call.' });
      }
      const [{ data: pool, error: poolError }, { data: shop, error: shopError }, { data: cityRoom, error: cityRoomError }, { data: room, error: roomError }] = await Promise.all([
        db.from('pools').select('id,status,lifecycle_status,offers_paused,non_fee_hold').eq('id', poolId).maybeSingle(),
        db.from('shops').select('id,status,offers_paused').eq('id', poolId).maybeSingle(),
        db.from('city_vip_chat_rooms').select('chat_pool_id').eq('chat_pool_id', poolId).maybeSingle(),
        db.from('chat_rooms').select('id').eq('pool_id', poolId).eq('is_active', true).maybeSingle()
      ]);
      if (poolError || shopError || cityRoomError || roomError) throw poolError || shopError || cityRoomError || roomError;
      const poolCanCall = !!pool && pool.status === 'active' && pool.lifecycle_status === 'active' && !pool.offers_paused && !pool.non_fee_hold;
      const shopCanCall = !!shop && shop.status === 'active' && !shop.offers_paused;
      const cityCanCall = !!cityRoom;
      if ((!poolCanCall && !shopCanCall && !cityCanCall) || !room) {
        return res.status(409).json({ error: 'Calls are unavailable for this pool or shop right now.' });
      }
      const [callerAllowed, calleeAllowed] = await Promise.all([
        isVerifiedPoolMember(db, poolId, user.id),
        isVerifiedPoolMember(db, poolId, calleeUserId)
      ]);
      if (!callerAllowed || !calleeAllowed) return res.status(403).json({ error: 'Both people must be verified active participants in this pool.' });
      const { data: existing, error: existingError } = await db.from('chat_call_sessions').select('id')
        .eq('pool_id', poolId).in('status', ACTIVE_CALL_STATUSES)
        .or('and(caller_user_id.eq.' + user.id + ',callee_user_id.eq.' + calleeUserId + '),and(caller_user_id.eq.' + calleeUserId + ',callee_user_id.eq.' + user.id + ')')
        .limit(1);
      if (existingError) throw existingError;
      if (existing?.length) return res.status(409).json({ error: 'There is already an active call between these participants.' });
      const { data: call, error } = await db.from('chat_call_sessions').insert({
        id: randomUUID(), pool_id: poolId, caller_user_id: user.id, callee_user_id: calleeUserId, status: 'ringing'
      }).select('*').single();
      if (error?.code === '23505') return res.status(409).json({ error: 'There is already an active call between these participants.' });
      if (error) throw error;
      return res.status(201).json({ call, ...iceServers() });
    }

    if (!UUID.test(callId)) return res.status(400).json({ error: 'Invalid call.' });
    const call = await getCallForParticipant(db, callId, user.id);
    if (!call) return res.status(404).json({ error: 'Call not found.' });

    if (action === 'accept' || action === 'reject' || action === 'end') {
      if (action === 'accept' && (call.callee_user_id !== user.id || call.status !== 'ringing')) {
        return res.status(409).json({ error: 'This call can no longer be accepted.' });
      }
      if (action === 'reject' && (call.callee_user_id !== user.id || call.status !== 'ringing')) {
        return res.status(409).json({ error: 'This call can no longer be rejected.' });
      }
      if (action === 'end' && !ACTIVE_CALL_STATUSES.includes(call.status)) {
        return res.status(409).json({ error: 'This call has already ended.' });
      }
      const status = action === 'accept' ? 'accepted' : action === 'reject' ? 'rejected' : 'ended';
      const { data: updated, error } = await db.from('chat_call_sessions').update({
        status, updated_at: new Date().toISOString(), ...(status === 'ended' || status === 'rejected' ? { ended_at: new Date().toISOString() } : {})
      }).eq('id', callId).eq('status', call.status).select('*').maybeSingle();
      if (error) throw error;
      if (!updated) return res.status(409).json({ error: 'The call changed. Refresh and try again.' });
      return res.status(200).json({ call: updated });
    }

    if (action === 'signal') {
      if (!ACTIVE_CALL_STATUSES.includes(call.status)) return res.status(409).json({ error: 'This call is no longer active.' });
      const kind = String(req.body?.kind || '');
      const payload = req.body?.payload;
      if (!['offer', 'answer', 'ice-candidate'].includes(kind) || !payload || typeof payload !== 'object' || Array.isArray(payload)) {
        return res.status(400).json({ error: 'Invalid call signal.' });
      }
      const serialized = JSON.stringify(payload);
      if (serialized.length > 16000) return res.status(413).json({ error: 'Call signal is too large.' });
      if ((kind === 'offer' && (call.caller_user_id !== user.id || call.status !== 'ringing')) ||
          (kind === 'answer' && (call.callee_user_id !== user.id || call.status !== 'accepted'))) {
        return res.status(403).json({ error: 'You cannot send this signal at this stage of the call.' });
      }
      const targetUserId = call.caller_user_id === user.id ? call.callee_user_id : call.caller_user_id;
      const { error } = await db.from('chat_call_signals').insert({
        call_id: callId, sender_user_id: user.id, target_user_id: targetUserId, kind, payload
      });
      if (error) throw error;
      return res.status(201).json({ success: true });
    }

    if (action === 'ack-signals') {
      const ids = Array.isArray(req.body?.signalIds) ? req.body.signalIds.filter(id => UUID.test(String(id))).slice(0, 100) : [];
      if (ids.length) {
        const { error } = await db.from('chat_call_signals').delete().eq('call_id', callId).eq('target_user_id', user.id).in('id', ids);
        if (error) throw error;
      }
      return res.status(200).json({ success: true });
    }

    return res.status(400).json({ error: 'Unknown call action.' });
  } catch (error) {
    console.error('Pool call API error:', error);
    return res.status(500).json({ error: 'Could not complete the call action.' });
  }
}
