import { getSupabaseAdmin, getAuthenticatedUser } from '../../../lib/server/paymentSecurity';
export default async function handler(req,res){
  if(req.method!=='POST')return res.status(405).json({error:'Method not allowed'});
  try{
    const user=await getAuthenticatedUser(req);
    if(!user)return res.status(401).json({error:'Sign in required'});
    const code=String(req.body?.referralCode||'').trim().toUpperCase();
    const programType=String(req.body?.programType||'all');
    const requestedCityCode=String(req.body?.cityCode||'').trim()||null;
    if(!/^[A-Z0-9_]{6,32}$/.test(code))return res.status(400).json({error:'Invalid referral code'});
    if(!['all','regular','city_vip','merkato_vip','shop'].includes(programType))return res.status(400).json({error:'Invalid referral program'});
    const admin=getSupabaseAdmin();
    const {data:agent,error:agentError}=await admin.from('agents').select('id,user_id,is_approved,verified,status,referral_code,program_type,city_code').eq('referral_code',code).maybeSingle();
    if(agentError)throw agentError;
    if(!agent||agent.user_id===user.id||agent.is_approved!==true)return res.status(404).json({error:'Referral code is not active'});
    const agentProgramType=agent.program_type||'all';
    if(agentProgramType!=='all'&&agentProgramType!==programType)return res.status(400).json({error:'This referral code is not enabled for the selected program'});
    if(agent.city_code&&programType!=='city_vip')return res.status(400).json({error:'This referral code is restricted to its assigned City VIP program'});
    if(agent.city_code&&requestedCityCode&&agent.city_code!==requestedCityCode)return res.status(400).json({error:'This referral code is not enabled for the selected city'});
    const cityCode=programType==='city_vip'?(agent.city_code||requestedCityCode):null;
    let existingQuery=admin.from('agent_referrals').select('id,agent_id,referral_code')
      .eq('customer_id',user.id).eq('is_active',true);
    if(programType!=='all') existingQuery=existingQuery.in('program_type',[programType,'all']);
    const {data:existing,error:existingError}=await existingQuery.limit(1).maybeSingle();
    if(existingError)throw existingError;
    if(existing)return res.status(200).json({success:true,already_attributed:true});

    const {data:profile}=await admin.from('profiles').select('full_name,email').eq('id',user.id).maybeSingle();
    const {data:priorReferral,error:priorReferralError}=await admin.from('referrals').select('id')
      .eq('referrer_id',agent.user_id).eq('referred_user_id',user.id).limit(1).maybeSingle();
    if(priorReferralError)throw priorReferralError;
    let referral=priorReferral;
    if(!referral){
      const {data:createdReferral,error:referralError}=await admin.from('referrals').insert({
        referrer_id:agent.user_id,
        referred_user_id:user.id,
        referred_name:profile?.full_name||profile?.email||user.email||'Abbaa Carraa participant',
        status:'pending',amount:0
      }).select('id').single();
      if(referralError)throw referralError;
      referral=createdReferral;
    }
    const {error:linkError}=await admin.from('agent_referrals').insert({
      customer_id:user.id,
      agent_id:agent.id,
      program_type:programType,
      city_code:cityCode,
      pool_id:null,
      assigned_via:'referral_link',
      referral_code:code,
      referral_record_id:referral.id,
      is_active:true
    });
    if(linkError?.code==='23505')return res.status(200).json({success:true,already_attributed:true});
    if(linkError)throw linkError;
    return res.status(201).json({success:true,attributed:true});
  }catch(error){
    console.error('Referral attribution failed:',error);
    return res.status(503).json({error:'Referral attribution could not be saved'});
  }
}
