import { getSupabaseAdmin, getAuthenticatedUser } from '../../../lib/server/paymentSecurity';

export default async function handler(req,res){
  if(!['GET','POST'].includes(req.method)){res.setHeader('Allow','GET, POST');return res.status(405).json({error:'Method not allowed'});}
  try{
    const user=await getAuthenticatedUser(req);
    if(!user)return res.status(401).json({error:'Sign in required'});
    const admin=getSupabaseAdmin();
    if(req.method==='GET'){
      const {data,error}=await admin.from('partner_pool_approval_requests')
        .select('id,pool_id,creator_role,approved_collection_target,platform_fee_amount,fee_trigger_amount,verified_collection,fee_status,fee_due_at,fee_proof_url')
        .eq('creator_user_id',user.id).eq('status','approved').in('fee_status',['due','pending','paid']).order('created_at',{ascending:false});
      if(error)throw error;
      return res.status(200).json({fees:data||[]});
    }
    const requestId=String(req.body?.requestId||'');
    const proofUrl=String(req.body?.proofUrl||'').trim();
    if(!/^[0-9a-f-]{36}$/i.test(requestId)||!/^https:\/\//i.test(proofUrl))return res.status(400).json({error:'A valid fee request and HTTPS payment proof URL are required'});
    const {data:request,error:readError}=await admin.from('partner_pool_approval_requests')
      .select('id,pool_id,fee_status').eq('id',requestId).eq('creator_user_id',user.id).eq('status','approved').maybeSingle();
    if(readError)throw readError;
    if(!request||!['due','pending'].includes(request.fee_status))return res.status(409).json({error:'No payable Platform Fee is due for this pool'});
    const {error:updateError}=await admin.from('partner_pool_approval_requests').update({fee_status:'pending',fee_proof_url:proofUrl,updated_at:new Date().toISOString()}).eq('id',requestId);
    if(updateError)throw updateError;
    const {error:ledgerError}=await admin.from('partner_pool_fee_ledger').update({status:'pending',proof_url:proofUrl,submitted_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq('pool_id',request.pool_id);
    if(ledgerError)throw ledgerError;
    const {error:poolError}=await admin.from('pools').update({partner_fee_status:'pending',offers_paused:true}).eq('id',request.pool_id).eq('created_by',user.id);
    if(poolError)throw poolError;
    return res.status(200).json({success:true,fee_status:'pending'});
  }catch(error){console.error('Partner fee submission failed:',error);return res.status(503).json({error:error.message||'Platform Fee submission unavailable'});}
}
