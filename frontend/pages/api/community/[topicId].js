import { getSupabaseAdmin, getAuthenticatedUser } from '../../../lib/server/paymentSecurity';

export default async function handler(req,res) {
  res.setHeader('Cache-Control','no-store');
  const db=getSupabaseAdmin();
  const user=await getAuthenticatedUser(req);
  const topicId=String(req.query.topicId||'');
  if(!/^[0-9a-f-]{36}$/i.test(topicId)) return res.status(400).json({error:'Invalid discussion.'});
  try {
    if(req.method==='GET') {
      const {data:topic,error}=await db.from('forum_topics').select('id,category_id,author_user_id,title,body,status,is_pinned,created_at').eq('id',topicId).maybeSingle();
      if(error) throw error;
      if(!topic || !['published','locked'].includes(topic.status)) return res.status(404).json({error:'Discussion not found.'});
      const {data:category}=await db.from('forum_categories').select('id,slug,name,access_level').eq('id',topic.category_id).maybeSingle();
      if(category?.access_level==='partner') {
        if(!user) return res.status(401).json({error:'Sign in required.'});
        const [a,v,o,c]=await Promise.all([
          db.from('agents').select('id').eq('user_id',user.id).eq('is_approved',true).eq('status','active').limit(1),
          db.from('vendors').select('id').eq('user_id',user.id).eq('is_approved',true).eq('verified',true).eq('status','active').limit(1),
          db.from('organizations').select('id').eq('user_id',user.id).eq('is_approved',true).eq('verified',true).eq('status','active').limit(1),
          db.from('pool_creators').select('id').eq('user_id',user.id).eq('verification_status','verified').limit(1),
          db.from('shops').select('id').eq('owner_id',user.id).eq('status','active').limit(1)
        ]);
        if(![a,v,o,c].some(x=>!x.error&&x.data?.length)) return res.status(403).json({error:'Approved partner access required.'});
      }
      const {data:posts,error:postsError}=await db.from('forum_posts').select('id,author_user_id,body,created_at').eq('topic_id',topicId).eq('status','published').order('created_at');
      if(postsError) throw postsError;
      return res.status(200).json({topic,category,posts:posts||[]});
    }
    if(req.method==='POST') {
      if(!user) return res.status(401).json({error:'Sign in to reply.'});
      const body=typeof req.body?.body==='string'?req.body.body.trim():'';
      if(!body||body.length>8000) return res.status(400).json({error:'Reply must be between 1 and 8,000 characters.'});
      const {data:topic,error}=await db.from('forum_topics').select('id,category_id,status').eq('id',topicId).maybeSingle();
      if(error) throw error;
      if(!topic||topic.status!=='published') return res.status(409).json({error:'This discussion is not accepting replies.'});
      const {data:category,error:categoryError}=await db.from('forum_categories').select('access_level').eq('id',topic.category_id).maybeSingle();
      if(categoryError) throw categoryError;
      if(category?.access_level==='partner'){
        const checks=await Promise.all([
          db.from('agents').select('id').eq('user_id',user.id).eq('is_approved',true).eq('status','active').limit(1),
          db.from('vendors').select('id').eq('user_id',user.id).eq('verified',true).limit(1),
          db.from('organizations').select('id').eq('user_id',user.id).eq('verified',true).limit(1),
          db.from('pool_creators').select('id').eq('user_id',user.id).limit(1)
        ]);
        if(!checks.some(x=>!x.error&&x.data?.length)) return res.status(403).json({error:'Approved partner access required.'});
      }
      const {error:insertError}=await db.from('forum_posts').insert({topic_id:topicId,author_user_id:user.id,body,status:'published'});
      if(insertError) throw insertError;
      return res.status(201).json({success:true});
    }
    res.setHeader('Allow','GET, POST');
    return res.status(405).json({error:'Method not allowed'});
  } catch(error) {
    console.error('Community topic API error:',error);
    return res.status(500).json({error:'Could not load or update this discussion.'});
  }
}
