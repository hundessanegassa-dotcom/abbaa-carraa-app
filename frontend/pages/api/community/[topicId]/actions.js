import { getSupabaseAdmin, getAuthenticatedUser } from '../../../../lib/server/paymentSecurity';
import { canAccessCommunityCategory } from '../../../../lib/server/communityAccess';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  const db = getSupabaseAdmin();
  try {
    const user = await getAuthenticatedUser(req);
    const topicId = String(req.query.topicId || '');
    if (!/^[0-9a-f-]{36}$/i.test(topicId)) return res.status(400).json({ error: 'Invalid discussion.' });

    const { data: topic, error: topicError } = await db.from('forum_topics')
      .select('id,category_id,status').eq('id', topicId).maybeSingle();
    if (topicError) throw topicError;
    if (!topic || !['published', 'locked'].includes(topic.status)) {
      return res.status(404).json({ error: 'Discussion not found.' });
    }
    const { data: category, error: categoryError } = await db.from('forum_categories')
      .select('access_level,is_active').eq('id', topic.category_id).maybeSingle();
    if (categoryError) throw categoryError;
    if (!category?.is_active) return res.status(404).json({ error: 'Discussion category not found.' });
    if (!(await canAccessCommunityCategory(db, user?.id, category.access_level))) {
      return res.status(user ? 403 : 401).json({ error: 'You do not have access to this discussion category.' });
    }

    if (req.method === 'GET') {
      const [{ count, error: countError }, { data: existing, error: likeError }] = await Promise.all([
        db.from('forum_reactions').select('id', { count: 'exact', head: true })
          .eq('topic_id', topicId).eq('reaction', 'like'),
        user
          ? db.from('forum_reactions').select('id').eq('topic_id', topicId).eq('user_id', user.id).eq('reaction', 'like').maybeSingle()
          : Promise.resolve({ data: null, error: null })
      ]);
      if (countError) throw countError;
      if (likeError) throw likeError;
      return res.status(200).json({ likeCount: count || 0, liked: !!existing });
    }

    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return res.status(405).json({ error: 'Method not allowed.' });
    }
    if (!user) return res.status(401).json({ error: 'Sign in required.' });

    if (req.body?.action === 'like') {
      if (topic.status !== 'published') return res.status(409).json({ error: 'This discussion is not accepting reactions.' });
      const { data: existing, error: readError } = await db.from('forum_reactions')
        .select('id').eq('topic_id', topicId).eq('user_id', user.id).eq('reaction', 'like').maybeSingle();
      if (readError) throw readError;
      let liked;
      if (existing) {
        const { error } = await db.from('forum_reactions').delete().eq('id', existing.id);
        if (error) throw error;
        liked = false;
      } else {
        const { error } = await db.from('forum_reactions').insert({ topic_id: topicId, user_id: user.id, reaction: 'like' });
        if (error) throw error;
        liked = true;
      }
      const { count, error: countError } = await db.from('forum_reactions')
        .select('id', { count: 'exact', head: true }).eq('topic_id', topicId).eq('reaction', 'like');
      if (countError) throw countError;
      return res.status(200).json({ liked, likeCount: count || 0 });
    }

    if (req.body?.action === 'report') {
      const reason = typeof req.body.reason === 'string' ? req.body.reason.trim() : '';
      if (reason.length < 5 || reason.length > 1000) {
        return res.status(400).json({ error: 'Explain the concern in 5–1,000 characters.' });
      }
      const postId = String(req.body?.postId || '');
      let target = { topic_id: topicId };
      if (postId) {
        if (!/^[0-9a-f-]{36}$/i.test(postId)) return res.status(400).json({ error: 'Invalid reply reference.' });
        const { data: post, error: postError } = await db.from('forum_posts')
          .select('id').eq('id', postId).eq('topic_id', topicId).eq('status', 'published').maybeSingle();
        if (postError) throw postError;
        if (!post) return res.status(404).json({ error: 'Reply not found.' });
        target = { post_id: postId };
      }
      const { error } = await db.from('forum_reports').insert({
        ...target, reporter_user_id: user.id, reason
      });
      if (error) throw error;
      return res.status(201).json({ success: true });
    }

    return res.status(400).json({ error: 'Unknown community action.' });
  } catch (error) {
    console.error('Community action error:', error);
    return res.status(500).json({ error: 'Could not complete this action.' });
  }
}
