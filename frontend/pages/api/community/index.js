import { getSupabaseAdmin, getAuthenticatedUser } from '../../../lib/server/paymentSecurity';

async function hasPartnerAccess(db, userId) {
  const checks = [
    db.from('agents').select('id').eq('user_id', userId).eq('is_approved', true).eq('status', 'active').limit(1),
    db.from('vendors').select('id').eq('user_id', userId).eq('is_approved', true).eq('verified', true).eq('status', 'active').limit(1),
    db.from('organizations').select('id').eq('user_id', userId).eq('is_approved', true).eq('verified', true).eq('status', 'active').limit(1),
    db.from('pool_creators').select('id').eq('user_id', userId).eq('verification_status', 'verified').limit(1),
    db.from('shops').select('id').eq('owner_id', userId).eq('status', 'active').limit(1)
  ];
  const results = await Promise.all(checks);
  return results.some((r) => !r.error && Array.isArray(r.data) && r.data.length > 0);
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const db = getSupabaseAdmin();
  try {
    const user = await getAuthenticatedUser(req);
    if (req.method === 'GET') {
      const { data: categories, error: categoryError } = await db.from('forum_categories')
        .select('id,slug,name,description,access_level,sort_order')
        .eq('is_active', true).order('sort_order');
      if (categoryError) throw categoryError;
      const partner = user ? await hasPartnerAccess(db, user.id) : false;
      const visible = (categories || []).filter(c =>
        c.access_level === 'public' || (c.access_level === 'member' && !!user) || (c.access_level === 'partner' && partner)
      );
      const categoryIds = visible.map(c => c.id);
      let topics = [];
      if (categoryIds.length) {
        const { data, error } = await db.from('forum_topics')
          .select('id,category_id,author_user_id,title,body,status,is_pinned,view_count,created_at,updated_at')
          .in('category_id', categoryIds).eq('status','published')
          .order('is_pinned',{ascending:false}).order('created_at',{ascending:false}).limit(60);
        if (error) throw error;
        topics = data || [];
      }
      const topicIds = topics.map(t => t.id);
      let posts = [], reactions = [];
      if (topicIds.length) {
        const [p,r] = await Promise.all([
          db.from('forum_posts').select('topic_id').in('topic_id',topicIds).eq('status','published'),
          db.from('forum_reactions').select('topic_id').in('topic_id',topicIds)
        ]);
        if (!p.error) posts = p.data || [];
        if (!r.error) reactions = r.data || [];
      }
      const counts = (rows) => rows.reduce((a,x)=>{a[x.topic_id]=(a[x.topic_id]||0)+1;return a;},{});
      return res.status(200).json({categories:visible,topics:topics.map(t=>({...t,reply_count:counts(posts)[t.id]||0,like_count:counts(reactions)[t.id]||0}))});
    }
    if (req.method === 'POST') {
      if (!user) return res.status(401).json({error:'Sign in to start a discussion.'});
      const { categoryId, title, body } = req.body || {};
      if (typeof title !== 'string' || title.trim().length < 8 || title.trim().length > 180 ||
          typeof body !== 'string' || body.trim().length < 10 || body.trim().length > 12000) {
        return res.status(400).json({error:'Enter a title (8–180 characters) and discussion (10–12,000 characters).'});
      }
      const {data:category,error:categoryError}=await db.from('forum_categories').select('*').eq('id',categoryId).eq('is_active',true).maybeSingle();
      if(categoryError) throw categoryError;
      if(!category) return res.status(404).json({error:'Discussion category not found.'});
      if(category.access_level==='partner' && !(await hasPartnerAccess(db,user.id))) return res.status(403).json({error:'Approved partner access required.'});
      const {data,error}=await db.from('forum_topics').insert({category_id:category.id,author_user_id:user.id,title:title.trim(),body:body.trim(),status:'published'}).select('id').single();
      if(error) throw error;
      return res.status(201).json({success:true,topicId:data.id});
    }
    res.setHeader('Allow','GET, POST');
    return res.status(405).json({error:'Method not allowed'});
  } catch(error) {
    console.error('Community API error:',error);
    return res.status(500).json({error:'Community request could not be completed.'});
  }
}
