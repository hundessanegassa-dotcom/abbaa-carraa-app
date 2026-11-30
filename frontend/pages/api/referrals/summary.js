import { getSupabaseAdmin, getAuthenticatedUser } from '../../../lib/server/paymentSecurity';
export default async function handler(req,res){
  if(req.method!=='GET')return res.status(405).json({error:'Method not allowed'});
  try{
    const user=await getAuthenticatedUser(req);if(!user)return res.status(401).json({error:'Sign in required'});
    const admin=getSupabaseAdmin();
    const {data:agent,error:agentError}=await admin.from('agents').select('id,referral_code,is_approved,status,program_type,city_code').eq('user_id',user.id).maybeSingle();
    if(agentError)throw agentError;
    if(!agent||agent.is_approved!==true)return res.status(200).json({isAgent:false,referrals:[],earnings:0,pending:0});
    const [{data:referrals,error:refError},{data:earnings,error:earnError},{data:commissions,error:commissionError}]=await Promise.all([
      admin.from('agent_referrals').select('id,customer_id,program_type,city_code,assigned_via,is_active,first_contribution_amount,total_contribution_amount,assigned_at').eq('agent_id',agent.id).order('assigned_at',{ascending:false}),
      admin.from('referral_earnings').select('amount,type,created_at').eq('user_id',user.id),
      admin.from('commissions').select('commission_amount,status').eq('user_id',user.id)
    ]);
    if(refError)throw refError;if(earnError)throw earnError;if(commissionError)throw commissionError;
    const earned=(earnings||[]).reduce((sum,row)=>sum+Number(row.amount||0),0);
    const pending=(commissions||[]).filter(row=>row.status==='pending').reduce((sum,row)=>sum+Number(row.commission_amount||0),0);
    const confirmed=(referrals||[]).reduce((sum,row)=>sum+Number(row.total_contribution_amount||0),0);
    return res.status(200).json({isAgent:true,agent,referrals:referrals||[],referralCount:(referrals||[]).length,totalReferredContributions:confirmed,earnings:earned,pending});
  }catch(error){console.error('Agent referral summary failed:',error);return res.status(503).json({error:'Referral summary is unavailable'});}
}
