import {getSupabaseAdmin,getAuthenticatedUser} from '../../../lib/server/paymentSecurity';
async function isAdmin(admin,userId){
  const {data:profile,error}=await admin.from('profiles').select('role,user_type').eq('id',userId).maybeSingle();if(error)throw error;
  if(profile?.role==='admin'||profile?.user_type==='admin')return true;
  const {data:record,error:adminError}=await admin.from('admins').select('user_id').eq('user_id',userId).eq('is_active',true).maybeSingle();if(adminError)throw adminError;return !!record;
}
export default async function handler(req,res){
  if(!['POST','DELETE'].includes(req.method))return res.status(405).json({error:'Method not allowed'});
  try{
    const user=await getAuthenticatedUser(req);if(!user)return res.status(401).json({error:'Sign in required'});
    const admin=getSupabaseAdmin();const poolId=String(req.body?.poolId||'');
    if(!/^[0-9a-f-]{36}$/i.test(poolId))return res.status(400).json({error:'Valid pool ID required'});
    const {data:pool,error:poolError}=await admin.from('pools').select('*').eq('id',poolId).maybeSingle();
    if(poolError)throw poolError;if(!pool)return res.status(404).json({error:'Pool not found'});
    const allowed=pool.created_by===user.id||await isAdmin(admin,user.id);
    if(!allowed)return res.status(403).json({error:'Only the pool creator or Platform Admin can manage this pool'});

    const [{count:contributionCount,error:contributionError},{count:participantCount,error:participantError}]=await Promise.all([
      admin.from('contributions').select('id',{count:'exact',head:true}).eq('pool_id',poolId),
      admin.from('regular_pool_participants').select('id',{count:'exact',head:true}).eq('pool_id',poolId)
    ]);
    if(contributionError)throw contributionError;if(participantError)throw participantError;
    const hasParticipants=(contributionCount||0)+(participantCount||0)>0;

    if(req.method==='DELETE'){
      if(hasParticipants)return res.status(409).json({error:'A pool with participant or payment records cannot be deleted. Pause it and preserve the audit history.'});
      const {error}=await admin.from('pools').delete().eq('id',poolId);if(error)throw error;
      return res.status(200).json({success:true});
    }

    const body=req.body||{};
    const sensitive=['prize_name','description','image_url','banner_url','end_date','category','city','target_amount','contribution_amount','entry_fee','total_seats','number_of_winners','cash_equivalent_value','prize_fulfillment_date','prize_description','prize_structure'];
    if(hasParticipants){
      for(const key of sensitive){
        if(body[key]!==undefined){
          const current=key==='entry_fee'?pool.entry_fee:pool[key];
          const numericKeys=['target_amount','contribution_amount','entry_fee','total_seats','number_of_winners','cash_equivalent_value'];
          const same=numericKeys.includes(key)?Number(body[key])===Number(current):JSON.stringify(body[key])===JSON.stringify(current);
          if(!same)return res.status(409).json({error:'Prize, winner, seat and financial terms are locked after participation begins. You may update the description, banner or end date.'});
        }
      }
    }
    if(body.status!==undefined&&!['active','paused'].includes(body.status))return res.status(400).json({error:'Only active or paused status can be set manually; completion is reserved for the audited draw'});
    const patch={updated_at:new Date().toISOString()};
    for(const key of ['prize_name','description','image_url','banner_url','end_date','category','city','status']){
      if(body[key]!==undefined)patch[key]=body[key];
    }
    if(body.status!==undefined){
      patch.lifecycle_status=body.status;
      if(body.status==='paused'){
        patch.non_fee_hold=true;
        patch.offers_paused=true;
      }else{
        patch.non_fee_hold=false;
        patch.offers_paused=['due','pending'].includes(pool.partner_fee_status)||pool.partner_fee_pause_active===true;
      }
    }
    if(!hasParticipants){
      const prize=Number(body.target_amount??pool.target_amount);
      const contribution=Number(body.contribution_amount??body.entry_fee??pool.contribution_amount??pool.entry_fee);
      const winners=Number(body.number_of_winners??pool.number_of_winners??1);
      const cash=Number(body.cash_equivalent_value??pool.cash_equivalent_value??prize);
      const fulfillment=body.prize_fulfillment_date??pool.prize_fulfillment_date;
      const prizeDescription=body.prize_description??pool.prize_description??body.description??pool.description;
      if(!Number.isFinite(prize)||prize<=0||!Number.isFinite(contribution)||contribution<=0||!Number.isInteger(winners)||winners<1||winners>100||!Number.isFinite(cash)||cash<=0||!fulfillment){
        return res.status(400).json({error:'Valid prize, contribution, winner count, cash equivalent and fulfillment date are required'});
      }
      const totalRate=Number(pool.admin_commission_rate ?? 20);
      const creatorIsAdmin = !pool.created_by || await isAdmin(admin, pool.created_by);
      const creatorRate=Number(pool.creator_commission_rate ?? (creatorIsAdmin ? 0 : 10));
      const platformRate=Number(pool.platform_commission_rate ?? (totalRate-creatorRate));
      if(![totalRate,creatorRate,platformRate].every(Number.isFinite)||Math.abs(creatorRate+platformRate-totalRate)>0.001){
        return res.status(409).json({error:'This pool has invalid saved commission settings. Ask the Super Admin to review it.'});
      }
      const gross=prize*totalRate/100;const charity=0;const required=prize+gross;
      patch.target_amount=prize;patch.contribution_amount=contribution;patch.entry_fee=contribution;
      patch.required_collection=required;patch.total_seats=Math.ceil(required/contribution);
      patch.number_of_winners=winners;patch.cash_equivalent_value=cash;
      patch.prize_fulfillment_date=fulfillment;patch.prize_description=prizeDescription;
      patch.gross_commission_amount=gross;patch.creator_commission_rate=creatorRate;patch.platform_commission_rate=platformRate;patch.creator_commission_amount=prize*creatorRate/100;patch.platform_commission_amount=prize*platformRate/100;patch.charity_amount=charity;patch.net_commission_amount=gross-charity;
      patch.prize_structure=Array.from({length:winners},(_,i)=>({rank:i+1,prize_amount:prize/winners,cash_equivalent_value:cash/winners,prize_description:prizeDescription}));
    }
    const {data,error}=await admin.from('pools').update(patch).eq('id',poolId).select('*').single();
    if(error)throw error;
    return res.status(200).json({success:true,pool:data,terms_locked:hasParticipants});
  }catch(error){console.error('Pool update failed:',error);return res.status(503).json({error:error.message||'Pool update is unavailable'});}
}
