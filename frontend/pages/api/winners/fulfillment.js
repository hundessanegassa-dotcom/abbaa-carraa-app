import { getSupabaseAdmin, getAuthenticatedUser } from '../../../lib/server/paymentSecurity';
export default async function handler(req,res) {
  if(!['GET','POST'].includes(req.method)) return res.status(405).json({error:'Method not allowed'});
  try {
    const user=await getAuthenticatedUser(req);
    if(!user) return res.status(401).json({error:'Sign in required'});
    const admin=getSupabaseAdmin();
    if(req.method==='GET'){
      const {data,error}=await admin.from('winner_fulfillments').select('*').eq('user_id',user.id).order('created_at',{ascending:false});
      if(error) throw error;
      return res.status(200).json({fulfillments:data||[]});
    }
    const id=String(req.body?.id||'');
    const choice=String(req.body?.choice||'');
    if(!/^[0-9a-f-]{36}$/i.test(id)||!['product','cash'].includes(choice)) return res.status(400).json({error:'Choose product or cash for a valid winner record'});
    const {data,error}=await admin.from('winner_fulfillments').update({winner_choice:choice,selected_at:new Date().toISOString()})
      .eq('id',id).eq('user_id',user.id).eq('status','pending').select('*').maybeSingle();
    if(error) throw error;
    if(!data) return res.status(409).json({error:'This fulfillment choice can no longer be changed'});
    return res.status(200).json({success:true,fulfillment:data});
  }catch(error){
    console.error('Winner fulfillment request failed:',error);
    return res.status(503).json({error:'Winner fulfillment is unavailable'});
  }
}
