import {getSupabaseAdmin,getAuthenticatedUser} from '../../../../lib/server/paymentSecurity';
export default async function handler(req,res){
 res.setHeader('Cache-Control','private, no-store');
 if(!['GET','PATCH'].includes(req.method)){res.setHeader('Allow','GET, PATCH');return res.status(405).end();}
 try{
  const user=await getAuthenticatedUser(req);if(!user)return res.status(401).json({error:'Sign in required.'});
  const db=getSupabaseAdmin();
  const {data:admin,error:adminError}=await db.from('admins').select('role,is_active').eq('user_id',user.id).maybeSingle();
  if(adminError)throw adminError;if(!admin||admin.role!=='super_admin'||admin.is_active!==true)return res.status(403).json({error:'Super Admin access required.'});
  if(req.method==='GET'){
   const {data,error}=await db.from('forum_reports').select('id,topic_id,post_id,reporter_user_id,reason,status,created_at').in('status',['open','reviewing']).order('created_at',{ascending:true}).limit(100);
   if(error)throw error;
   const topicIds=[...new Set((data||[]).map(r=>r.topic_id).filter(Boolean))];
   const postIds=[...new Set((data||[]).map(r=>r.post_id).filter(Boolean))];
   const [{data:topics,error:topicsError},{data:posts,error:postsError}]=await Promise.all([
    topicIds.length?db.from('forum_topics').select('id,title,body').in('id',topicIds):Promise.resolve({data:[],error:null}),
    postIds.length?db.from('forum_posts').select('id,topic_id,body').in('id',postIds):Promise.resolve({data:[],error:null})
   ]);
   if(topicsError)throw topicsError;if(postsError)throw postsError;
   const topicMap=new Map((topics||[]).map(t=>[t.id,t]));
   const postMap=new Map((posts||[]).map(p=>[p.id,p]));
   const reports=(data||[]).map(r=>({...r,target_title:topicMap.get(r.topic_id)?.title||null,target_body:r.post_id?postMap.get(r.post_id)?.body:topicMap.get(r.topic_id)?.body||null}));
   return res.status(200).json({reports});
  }
  const {reportId,status}=req.body||{};
  if(!/^[0-9a-f-]{36}$/i.test(String(reportId||''))||!['reviewing','resolved','dismissed'].includes(status))return res.status(400).json({error:'Invalid moderation action.'});
  const {data,error}=await db.from('forum_reports').update({status,reviewed_by:user.id,reviewed_at:new Date().toISOString()}).eq('id',reportId).select('id,status').maybeSingle();
  if(error)throw error;if(!data)return res.status(404).json({error:'Report not found.'});return res.status(200).json({success:true,report:data});
 }catch(error){console.error('Forum moderation error:',error);return res.status(500).json({error:'Moderation request failed.'});}
}
