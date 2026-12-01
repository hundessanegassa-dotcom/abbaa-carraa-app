import { getSupabaseAdmin, getAuthenticatedUser } from '../../../../lib/server/paymentSecurity';
async function isAdmin(admin,userId) {
  const { data: profile, error } = await admin.from('profiles').select('role,user_type').eq('id',userId).maybeSingle();
  if(error) throw error;
  if(profile?.role==='admin'||profile?.user_type==='admin') return true;
  const { data: record, error: adminError } = await admin.from('admins').select('user_id').eq('user_id',userId).eq('is_active',true).maybeSingle();
  if(adminError) throw adminError;
  return !!record;
}
export default async function handler(req,res) {
  if(req.method!=='GET') return res.status(405).json({error:'Method not allowed'});
  try {
    const user=await getAuthenticatedUser(req);
    if(!user) return res.status(401).json({error:'Sign in required'});
    const admin=getSupabaseAdmin();
    if(!(await isAdmin(admin,user.id))) return res.status(403).json({error:'Platform Admin access required'});
    const {data: ledger,error}=await admin.from('shop_fee_ledger').select('*').order('created_at',{ascending:false});
    if(error) throw error;
    const ids=(ledger||[]).map(row=>row.shop_id);
    const {data: shops, error: shopError}=ids.length
      ? await admin.from('shops').select('id,shop_name,shop_username,status,offers_paused,platform_fee_status,platform_fee_rate,platform_fee_threshold,platform_fee_due,platform_fee_amount,total_collected').in('id',ids)
      : {data:[],error:null};
    if(shopError) throw shopError;
    const map=new Map((shops||[]).map(shop=>[shop.id,shop]));
    return res.status(200).json({rows:(ledger||[]).map(row=>({...row,shop:map.get(row.shop_id)||null}))});
  } catch(error) {
    console.error('Shop fee ledger lookup failed:',error);
    return res.status(503).json({error:'Shop fee ledger is unavailable'});
  }
}
