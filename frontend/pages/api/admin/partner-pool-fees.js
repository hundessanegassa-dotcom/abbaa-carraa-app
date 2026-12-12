import { getSupabaseAdmin, getAuthenticatedUser } from '../../../lib/server/paymentSecurity';

async function requireSuperAdmin(admin,userId){
  const {data,error}=await admin.from('admins').select('role').eq('user_id',userId).eq('is_active',true).maybeSingle();
  if(error)throw error;
  return data?.role==='super_admin';
}
export default async function handler(req,res){
  if(!['GET','POST'].includes(req.method)){res.setHeader('Allow','GET, POST');return res.status(405).json({error:'Method not allowed'});}
  try{
    const user=await getAuthenticatedUser(req);
    if(!user)return res.status(401).json({error:'Sign in required'});
    const admin=getSupabaseAdmin();
    if(!(await requireSuperAdmin(admin,user.id)))return res.status(403).json({error:'Super Admin access required'});
    if(req.method==='GET'){
      const {data,error}=await admin.from('partner_pool_fee_ledger')
        .select('*, pool:pools(id,name,prize_name,status,created_by), request:partner_pool_approval_requests(creator_role,payout_destination,fee_proof_url,verified_collection)')
        .in('status',['due','pending']).order('updated_at',{ascending:true}).limit(100);
      if(error)throw error;
      return res.status(200).json({fees:data||[]});
    }
    const ledgerId=String(req.body?.ledgerId||'');
    const decision=String(req.body?.decision||'');
    const notes=String(req.body?.notes||'').trim();
    if(!/^[0-9a-f-]{36}$/i.test(ledgerId)||!['verify','reject'].includes(decision))return res.status(400).json({error:'A valid fee record and decision are required'});
    const {data:ledger,error:readError}=await admin.from('partner_pool_fee_ledger').select('*').eq('id',ledgerId).in('status',['due','pending']).maybeSingle();
    if(readError)throw readError;
    if(!ledger)return res.status(404).json({error:'Fee record is no longer awaiting verification'});
    if(decision==='reject'&&notes.length<5)return res.status(400).json({error:'Provide a reason for rejecting the payment proof'});
    if(decision==='verify'){
      const {error:a}=await admin.from('partner_pool_fee_ledger').update({status:'paid',verified_at:new Date().toISOString(),verified_by:user.id,updated_at:new Date().toISOString()}).eq('id',ledgerId);
      if(a)throw a;
      const {error:b}=await admin.from('partner_pool_approval_requests').update({fee_status:'paid',fee_paid_at:new Date().toISOString(),fee_verified_by:user.id,admin_notes:notes||'Platform Fee payment verified.',updated_at:new Date().toISOString()}).eq('id',ledger.approval_request_id);
      if(b)throw b;
      const {error:c}=await admin.from('pools').update({partner_fee_status:'paid',offers_paused:false}).eq('id',ledger.pool_id);
      if(c)throw c;
      return res.status(200).json({success:true,decision:'verified',pool_id:ledger.pool_id,resumed:true});
    }
    const {error:a}=await admin.from('partner_pool_fee_ledger').update({status:'due',updated_at:new Date().toISOString()}).eq('id',ledgerId);
    if(a)throw a;
    const {error:b}=await admin.from('partner_pool_approval_requests').update({fee_status:'due',fee_proof_url:null,admin_notes:notes,updated_at:new Date().toISOString()}).eq('id',ledger.approval_request_id);
    if(b)throw b;
    const {error:c}=await admin.from('pools').update({partner_fee_status:'due',offers_paused:true}).eq('id',ledger.pool_id);
    if(c)throw c;
    return res.status(200).json({success:true,decision:'rejected'});
  }catch(error){console.error('Partner fee verification failed:',error);return res.status(503).json({error:error.message||'Partner fee verification unavailable'});}
}
