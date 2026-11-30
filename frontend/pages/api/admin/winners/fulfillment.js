import { getSupabaseAdmin, getAuthenticatedUser } from '../../../../lib/server/paymentSecurity';
async function isAdmin(admin,userId){
  const {data:profile,error}=await admin.from('profiles').select('role,user_type').eq('id',userId).maybeSingle();
  if(error)throw error;
  if(profile?.role==='admin'||profile?.user_type==='admin')return true;
  const {data:record,error:adminError}=await admin.from('admins').select('user_id').eq('user_id',userId).eq('is_active',true).maybeSingle();
  if(adminError)throw adminError;
  return !!record;
}
export default async function handler(req,res){
  if(!['GET','POST'].includes(req.method))return res.status(405).json({error:'Method not allowed'});
  try{
    const user=await getAuthenticatedUser(req);
    if(!user)return res.status(401).json({error:'Sign in required'});
    const admin=getSupabaseAdmin();
    if(!(await isAdmin(admin,user.id)))return res.status(403).json({error:'Platform Admin access required'});
    if(req.method==='GET'){
      const {data,error}=await admin.from('winner_fulfillments').select('*').order('created_at',{ascending:false});
      if(error)throw error;
      return res.status(200).json({fulfillments:data||[]});
    }
    const id=String(req.body?.id||'');
    const status=String(req.body?.status||'');
    const evidenceUrl=String(req.body?.evidenceUrl||'').trim();
    const adminNote=String(req.body?.adminNote||'').slice(0,2000);
    if(!/^[0-9a-f-]{36}$/i.test(id)||!['in_progress','fulfilled','delayed','cancelled'].includes(status))return res.status(400).json({error:'Invalid fulfillment update'});
    if(status==='fulfilled'&&!evidenceUrl)return res.status(400).json({error:'Fulfillment evidence is required before marking as fulfilled'});
    const patch={status,evidence_url:evidenceUrl||null,admin_note:adminNote,updated_by:user.id};
    if(status==='fulfilled')patch.fulfilled_at=new Date().toISOString();
    const {data,error}=await admin.from('winner_fulfillments').update(patch).eq('id',id).select('*').maybeSingle();
    if(error)throw error;
    if(!data)return res.status(404).json({error:'Winner fulfillment record not found'});
    return res.status(200).json({success:true,fulfillment:data});
  }catch(error){
    console.error('Admin fulfillment update failed:',error);
    return res.status(503).json({error:'Could not update winner fulfillment'});
  }
}
