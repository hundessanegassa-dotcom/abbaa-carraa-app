import { getSupabaseAdmin, getAuthenticatedUser } from '../../../lib/server/paymentSecurity';

export default async function handler(req,res) {
  if(req.method!=='POST') return res.status(405).json({error:'Method not allowed'});
  try {
    const user=await getAuthenticatedUser(req);
    if(!user) return res.status(401).json({error:'Sign in required'});
    const shopId=String(req.body?.shopId||'');
    const ticketIds=req.body?.ticketIds;
    const approved=req.body?.approved;
    if(!/^[0-9a-f-]{36}$/i.test(shopId)||!Array.isArray(ticketIds)||ticketIds.length<1||ticketIds.length>50||
      ticketIds.some(id=>!/^[0-9a-f-]{36}$/i.test(String(id)))||new Set(ticketIds).size!==ticketIds.length||typeof approved!=='boolean') {
      return res.status(400).json({error:'Invalid shop payment verification request'});
    }
    const admin=getSupabaseAdmin();
    const {data:shop,error:shopError}=await admin.from('shops').select('id,owner_id').eq('id',shopId).maybeSingle();
    if(shopError) throw shopError;
    if(!shop) return res.status(404).json({error:'Shop not found'});
    const {data:platformAdmin,error:adminError}=await admin.from('admins').select('user_id').eq('user_id',user.id).eq('is_active',true).maybeSingle();
    if(adminError) throw adminError;
    if(shop.owner_id!==user.id&&!platformAdmin) return res.status(403).json({error:'Only this shop owner can review its payments'});
    const {data,error}=await admin.rpc('verify_shop_payment',{p_shop_id:shopId,p_ticket_ids:ticketIds,p_admin_id:user.id,p_approved:approved});
    if(error) throw error;
    if(!data?.success) return res.status(409).json({error:'Shop payment verification did not complete'});
    return res.status(200).json(data);
  } catch(error) {
    console.error('Shop payment verification failed:',error);
    return res.status(409).json({error:error.message||'Shop payment verification failed'});
  }
}
