import {getSupabaseAdmin,getAuthenticatedUser} from '../../../../lib/server/paymentSecurity';
export default async function handler(req,res){
 res.setHeader('Cache-Control','private, no-store');
 const db=getSupabaseAdmin();
 try{
  const user=await getAuthenticatedUser(req);if(!user)return res.status(401).json({error:'Sign in required.'});
  const topicId=String(req.query.topicId||'');if(!/^[0-9a-f-]{36}$/i.test(topicId))return res.status(400).json({error:'Invalid discussion.'});
  if(req.method==='POST'&&req.body?.action==='like'){
   const {data:topic,error:topicError}=await db.from('forum_topics').select('id,status').eq('id',topicId).maybeSingle();if(topicError)throw topicError;if(!topic||topic.status!=='published')return res.status(404).json({error:'Discussion not found.'});
   const {data:existing,error:readError}=await db.from('forum_reactions').select('id').eq('topic_id',topicId).eq('user_id',user.id).eq('reaction','like').maybeSingle();if(readError)throw readError;
   if(existing){const {error}=await db.from('forum_reactions').delete().eq('id',existing.id);if(error)throw error;return res.status(200).json({liked:false});}
   const {error}=await db.from('forum_reactions').insert({topic_id:topicId,user_id:user.id,reaction:'like'});if(error)throw error;return res.status(200).json({liked:true});
  }
  if(req.method==='POST'&&req.body?.action==='report'){
   const reason=typeof req.body.reason==='string'?req.body.reason.trim():'';
   if(reason.length<5||reason.length>1000)return res.status(400).json({error:'Explain the concern in 5–1,000 characters.'});
   const {error}=await db.from('forum_reports').insert({topic_id:topicId,reporter_user_id:user.id,reason});
   if(error)throw error;return res.status(201).json({success:true});
  }
  res.setHeader('Allow','POST');return res.status(405).json({error:'Method not allowed'});
 }catch(error){console.error('Community action error:',error);return res.status(500).json({error:'Could not complete this action.'});}
}
