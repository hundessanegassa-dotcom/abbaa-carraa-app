import crypto from 'crypto';
import { getSupabaseAdmin, getAuthenticatedUser } from '../../../../lib/server/paymentSecurity';

async function isAdmin(admin, userId) {
  const { data: profile, error } = await admin.from('profiles').select('user_type,role').eq('id', userId).maybeSingle();
  if (error) throw error;
  if (profile?.user_type === 'admin' || profile?.role === 'admin') return true;
  const { data: record, error: adminError } = await admin.from('admins').select('user_id').eq('user_id', userId).eq('is_active', true).maybeSingle();
  if (adminError) throw adminError;
  return !!record;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in required' });
    const admin = getSupabaseAdmin();
    if (!(await isAdmin(admin, user.id))) return res.status(403).json({ error: 'Platform Admin access required' });

    const { tableName, participantId, approved } = req.body || {};
    const tables = {
      merkato: { participant: 'merkato_vip_participants', seats: 'merkato_vip_seats' },
      city: { participant: 'city_vip_participants', seats: 'city_vip_seats' },
      regular: { participant: 'regular_pool_participants', seats: 'pool_seats' }
    };
    const kind = tables[tableName];
    if (!kind || !/^[0-9a-f-]{36}$/i.test(String(participantId || '')) || typeof approved !== 'boolean') {
      return res.status(400).json({ error: 'Invalid verification request' });
    }

    const { data: participant, error: lookupError } = await admin.from(kind.participant)
      .select('*')
      .eq('id', participantId).maybeSingle();
    if (lookupError) throw lookupError;
    if (!participant) return res.status(404).json({ error: 'Participant record not found' });

    const wasVerified = participant.payment_status === 'verified';
    if (wasVerified && !approved) return res.status(409).json({ error: 'A verified payment cannot be rejected through this action; use the audited refund/reversal process' });
    const updateData = approved
      ? {
          payment_status: 'verified',
          verified_at: participant.verified_at || new Date().toISOString(),
          verified_by: user.id,
          status: 'active',
          ...(participant.ticket_token ? {} : { ticket_token: crypto.randomUUID(), ticket_number: 'PH-' + crypto.randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase() })
        }
      : { payment_status: 'rejected', status: 'cancelled' };
    const { error: updateError } = await admin.from(kind.participant).update(updateData).eq('id', participantId);
    if (updateError) throw updateError;

    if (approved && !wasVerified && tableName === 'regular' && participant.pool_id) {
      const { data: pool, error: poolError } = await admin.from('pools').select('current_amount').eq('id', participant.pool_id).single();
      if (poolError) throw poolError;
      const { error: totalError } = await admin.from('pools')
        .update({ current_amount: Number(pool.current_amount || 0) + Number(participant.contribution_amount || 0) })
        .eq('id', participant.pool_id);
      if (totalError) throw totalError;
    }

    if (approved) {
      const programType = tableName === 'regular' ? 'regular' : tableName === 'city' ? 'city_vip' : 'merkato_vip';
      const { error: allocationError } = await admin.rpc('allocate_pool_commission', {
        p_payment_id: participant.id,
        p_pool_id: tableName === 'regular' ? participant.pool_id : null,
        p_user_id: participant.user_id,
        p_amount: Number(participant.contribution_amount || 0),
        p_program_type: programType,
        p_city_code: tableName === 'city' ? participant.city : null
      });
      if (allocationError) throw allocationError;
    }

    const seatNumbers = participant.seat_numbers || [];
    if (seatNumbers.length) {
      let seatQuery = admin.from(kind.seats).update({
        status: approved ? 'taken' : 'available',
        user_id: approved ? participant.user_id : null,
        reserved_by: null,
        reserved_until: null,
        reserved_at: null
      }).in('seat_number', seatNumbers);

      if (tableName === 'regular') {
        seatQuery = seatQuery.eq('pool_id', participant.pool_id);
      } else if (tableName === 'city') {
        seatQuery = seatQuery.eq('pool_id', 'city_' + participant.city + '_' + participant.pool_type);
      } else {
        seatQuery = seatQuery.eq('pool_id', 'merkato_' + (participant.tier || participant.pool_type || 'daily'));
      }
      seatQuery = seatQuery.eq('reserved_by', participant.user_id);
      const { error: seatError } = await seatQuery;
      if (seatError) throw seatError;
    }

    return res.status(200).json({ success: true, payment_status: approved ? 'verified' : 'rejected' });
  } catch (error) {
    console.error('Admin payment verification failed:', error);
    return res.status(503).json({ error: error.message || 'Payment verification service unavailable' });
  }
}
