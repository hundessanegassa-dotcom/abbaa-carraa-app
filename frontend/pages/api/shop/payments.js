import { getSupabaseAdmin, getAuthenticatedUser } from '../../../lib/server/paymentSecurity';

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in required' });
    const admin = getSupabaseAdmin();
    const { data: shops, error: shopError } = await admin.from('shops')
      .select('id,shop_name,shop_username').eq('owner_id', user.id);
    if (shopError) throw shopError;
    if (!shops?.length) return res.status(200).json({ rows: [] });
    const shopMap = new Map(shops.map(s => [s.id,s]));
    const { data: tickets, error } = await admin.from('shop_tickets')
      .select('id,shop_id,user_id,ticket_number,seat_number,contribution_amount,payment_method,payment_proof_path,payment_submitted_at')
      .in('shop_id', shops.map(s => s.id)).eq('payment_status','pending')
      .eq('status','pending_payment').order('payment_submitted_at',{ascending:true});
    if (error) throw error;
    const groups = new Map();
    for (const t of tickets || []) {
      const path = t.payment_proof_path || '';
      if (!path.startsWith(t.user_id + '/shop-payments/' + t.shop_id + '/') || path.length > 500 || path.includes('..') || path.includes(String.fromCharCode(92))) continue;
      const key = [t.shop_id,t.user_id,path,t.payment_submitted_at].join('|');
      if (!groups.has(key)) groups.set(key,{shop_id:t.shop_id,user_id:t.user_id,payment_proof_path:path,payment_submitted_at:t.payment_submitted_at,payment_method:t.payment_method,ticket_ids:[],ticket_numbers:[],seat_numbers:[],amount:0});
      const g=groups.get(key); g.ticket_ids.push(t.id); g.ticket_numbers.push(t.ticket_number); g.seat_numbers.push(t.seat_number); g.amount+=Number(t.contribution_amount||0);
    }
    const rows=[...groups.values()];
    const userIds=[...new Set(rows.map(r=>r.user_id))];
    const {data:profiles,error:profileError}=userIds.length ? await admin.from('profiles').select('id,full_name,email').in('id',userIds) : {data:[],error:null};
    if(profileError) throw profileError;
    const profileMap=new Map((profiles||[]).map(p=>[p.id,p]));
    const enriched=await Promise.all(rows.map(async row=>{
      const {data:signed,error:signError}=await admin.storage.from('payment-proofs').createSignedUrl(row.payment_proof_path,300);
      return {...row,shop:shopMap.get(row.shop_id),participant:profileMap.get(row.user_id)||null,proof_url:signError?null:signed?.signedUrl||null};
    }));
    return res.status(200).json({rows:enriched});
  } catch(error) {
    console.error('Owner shop payment list failed:',error);
    return res.status(503).json({error:'Your shop payment review is unavailable'});
  }
}
