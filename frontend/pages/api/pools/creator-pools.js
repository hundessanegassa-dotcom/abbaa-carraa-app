import {getSupabaseAdmin,getAuthenticatedUser} from '../../../lib/server/paymentSecurity';
export default async function handler(req,res){
  if(req.method!=='GET')return res.status(405).json({error:'Method not allowed'});
  try{
    const user=await getAuthenticatedUser(req);if(!user)return res.status(401).json({error:'Sign in required'});
    const admin=getSupabaseAdmin();
    const {data:pools,error}=await admin.from('pools').select('id,name,prize_name,target_amount,required_collection,current_amount,total_seats,contribution_amount,is_featured,featured_at,feature_note,created_at,status,number_of_winners,cash_equivalent_value,prize_fulfillment_date')
      .eq('created_by',user.id).order('created_at',{ascending:false});
    if(error)throw error;
    const rows=pools||[];
    const ids=rows.map(p=>p.id);
    const {data:contributions,error:contributionError}=ids.length
      ? await admin.from('contributions').select('pool_id,amount,status,seat_numbers').in('pool_id',ids)
      : {data:[],error:null};
    if(contributionError)throw contributionError;
    const {data:manual,error:manualError}=ids.length
      ? await admin.from('regular_pool_participants').select('pool_id,contribution_amount,payment_status,seat_numbers').in('pool_id',ids).eq('payment_status','verified')
      : {data:[],error:null};
    if(manualError)throw manualError;
    const stats=new Map();
    for(const row of [...(contributions||[]).filter(x=>x.status==='completed'),...(manual||[]).map(x=>({...x,amount:x.contribution_amount}))]){
      const s=stats.get(row.pool_id)||{amount:0,seats:0};s.amount+=Number(row.amount||0);s.seats+=Array.isArray(row.seat_numbers)&&row.seat_numbers.length?row.seat_numbers.length:1;stats.set(row.pool_id,s);
    }
    return res.status(200).json({pools:rows.map(pool=>{const s=stats.get(pool.id)||{amount:0,seats:0};const target=Number(pool.total_seats)>0?Number(pool.total_seats)*Number(pool.contribution_amount||0):Number(pool.required_collection||(Number(pool.target_amount||0)*1.2)/0.98);return {...pool,verified_collection:s.amount,verified_seats:s.seats,progress_percent:target?Math.min(100,s.amount/target*100):0};})});
  }catch(error){console.error('Creator pool list failed:',error);return res.status(503).json({error:'Your pool list is unavailable'});}
}
