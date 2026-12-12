import { getSupabaseAdmin, getAuthenticatedUser } from '../../../lib/server/paymentSecurity';

async function requireSuperAdmin(admin, userId) {
  const { data, error } = await admin.from('admins')
    .select('role').eq('user_id', userId).eq('is_active', true).maybeSingle();
  if (error) throw error;
  return data?.role === 'super_admin';
}

export default async function handler(req, res) {
  if (!['GET','POST'].includes(req.method)) {
    res.setHeader('Allow','GET, POST');
    return res.status(405).json({ error:'Method not allowed' });
  }
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error:'Sign in required' });
    const admin = getSupabaseAdmin();
    if (!(await requireSuperAdmin(admin,user.id))) return res.status(403).json({ error:'Super Admin access required' });

    if (req.method === 'GET') {
      const { data, error } = await admin.from('partner_pool_approval_requests')
        .select('*, pool:pools(*)').eq('status','pending').order('created_at',{ascending:true}).limit(100);
      if (error) throw error;
      return res.status(200).json({ requests:data || [] });
    }

    const requestId = String(req.body?.requestId || '');
    const decision = String(req.body?.decision || '');
    const notes = String(req.body?.notes || '').trim();
    const payoutVerified = req.body?.payoutVerified === true;
    if (!/^[0-9a-f-]{36}$/i.test(requestId) || !['approve','reject'].includes(decision)) {
      return res.status(400).json({ error:'A valid request and decision are required' });
    }
    if (decision === 'reject' && notes.length < 5) return res.status(400).json({ error:'Provide a clear rejection reason' });

    const { data: request, error: readError } = await admin.from('partner_pool_approval_requests')
      .select('*').eq('id',requestId).eq('status','pending').maybeSingle();
    if (readError) throw readError;
    if (!request) return res.status(404).json({ error:'This pool is no longer awaiting review' });

    if (decision === 'approve') {
      if (!payoutVerified) return res.status(400).json({ error:'Confirm that the payout destination has been checked and approved before publishing this pool' });
      const { error: queueError } = await admin.from('partner_pool_approval_requests').update({
        status:'approved', reviewed_by:user.id, reviewed_at:new Date().toISOString(),
        admin_notes:notes || 'Payout destination verified by Super Admin.'
      }).eq('id',requestId).eq('status','pending');
      if (queueError) throw queueError;
      const { error: poolError } = await admin.from('pools').update({
        status:'active', lifecycle_status:'active', offers_paused:false,
        partner_fee_status:'not_due'
      }).eq('id',request.pool_id).eq('created_by',request.creator_user_id);
      if (poolError) throw poolError;
      const { error: ledgerError } = await admin.from('partner_pool_fee_ledger').upsert({
        pool_id:request.pool_id, approval_request_id:request.id,
        creator_user_id:request.creator_user_id, fee_rate:5,
        approved_collection_target:request.approved_collection_target,
        fee_amount:request.platform_fee_amount, trigger_amount:request.fee_trigger_amount,
        status:'not_due'
      },{ onConflict:'pool_id' });
      if (ledgerError) throw ledgerError;
      return res.status(200).json({ success:true, decision:'approved', pool_id:request.pool_id, public:true, fee_amount:request.platform_fee_amount });
    }

    const { error: queueError } = await admin.from('partner_pool_approval_requests').update({
      status:'rejected', reviewed_by:user.id, reviewed_at:new Date().toISOString(), admin_notes:notes
    }).eq('id',requestId).eq('status','pending');
    if (queueError) throw queueError;
    const { error: poolError } = await admin.from('pools').update({
      status:'rejected', lifecycle_status:'rejected', offers_paused:true
    }).eq('id',request.pool_id).eq('created_by',request.creator_user_id);
    if (poolError) throw poolError;
    return res.status(200).json({ success:true, decision:'rejected', pool_id:request.pool_id });
  } catch (error) {
    console.error('Partner pool review failed:',error);
    return res.status(503).json({ error:error.message || 'Partner pool review unavailable' });
  }
}
