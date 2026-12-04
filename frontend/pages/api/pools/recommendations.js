import { getSupabaseAdmin, getAuthenticatedUser } from '../../../lib/server/paymentSecurity';

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const admin = getSupabaseAdmin();
    const user = await getAuthenticatedUser(req).catch(() => null);
    const { data: pools, error: poolError } = await admin.from('pools')
      .select('id,name,prize_name,description,category,target_amount,required_collection,contribution_amount,entry_fee,current_amount,total_seats,banner_url,image_url,is_featured,created_at,status')
      .eq('status', 'active');
    if (poolError) throw poolError;
    if (!pools?.length) return res.status(200).json({ recommendations: [] });

    const ids = pools.map(pool => pool.id);
    const { data: contributions, error: contributionError } = await admin.from('contributions')
      .select('pool_id,amount,status,user_id,seat_numbers')
      .in('pool_id', ids);
    if (contributionError) throw contributionError;

    const { data: manualParticipants, error: manualError } = await admin.from('regular_pool_participants')
      .select('pool_id,contribution_amount,payment_status,user_id,seat_numbers')
      .in('pool_id', ids).eq('payment_status','verified');
    if (manualError) throw manualError;

    let preferredCategories = [];
    if (user) {
      const { data: history } = await admin.from('contributions')
        .select('pool_id,pools(category)')
        .eq('user_id', user.id).eq('status', 'completed');
      preferredCategories = [...new Set((history || []).map(row => row.pools?.category).filter(Boolean))];
    }

    const stats = new Map();
    for (const contribution of contributions || []) {
      if (contribution.status !== 'completed') continue;
      const current = stats.get(contribution.pool_id) || { verifiedCount: 0, verifiedCollection: 0 };
      current.verifiedCount += 1;
      current.verifiedCollection += Number(contribution.amount || 0);
      stats.set(contribution.pool_id, current);
    }

    for (const participant of manualParticipants || []) {
      const current = stats.get(participant.pool_id) || { verifiedCount: 0, verifiedCollection: 0 };
      current.verifiedCount += Array.isArray(participant.seat_numbers) && participant.seat_numbers.length ? participant.seat_numbers.length : 1;
      current.verifiedCollection += Number(participant.contribution_amount || 0);
      stats.set(participant.pool_id, current);
    }

    const now = Date.now();
    const recommendations = pools.map(pool => {
      const metrics = stats.get(pool.id) || { verifiedCount: 0, verifiedCollection: 0 };
      const target = Number(pool.total_seats) > 0 ? Number(pool.total_seats) * Number(pool.contribution_amount || pool.entry_fee || 0) : Number(pool.required_collection || (Number(pool.target_amount || 0) * 1.2) / 0.98);
      const progress = target > 0 ? Math.min(100, metrics.verifiedCollection / target * 100) : 0;
      const ageDays = Math.max(0, (now - new Date(pool.created_at).getTime()) / 86400000);
      const categoryMatch = preferredCategories.includes(pool.category);
      const featuredBoost = pool.is_featured ? 20 : 0;
      const participationScore = Math.min(20, Math.log2(metrics.verifiedCount + 1) * 5);
      const progressScore = progress * 0.25;
      const freshnessScore = Math.max(0, 10 - ageDays / 3);
      const preferenceScore = categoryMatch ? 10 : 0;
      const score = featuredBoost + participationScore + progressScore + freshnessScore + preferenceScore;
      const reason = pool.is_featured ? 'Featured by the pool manager'
        : categoryMatch ? 'Matches a category you previously joined'
        : metrics.verifiedCount > 0 ? 'Has verified participant activity'
        : 'Recently published active pool';
      return {
        ...pool,
        recommendation_score: Math.round(score * 100) / 100,
        verified_participants: metrics.verifiedCount,
        verified_collection: metrics.verifiedCollection,
        progress_percent: Math.round(progress * 10) / 10,
        recommendation_reason: reason
      };
    }).sort((a, b) => b.recommendation_score - a.recommendation_score).slice(0, 6);

    res.setHeader('Cache-Control', 'private, s-maxage=20, stale-while-revalidate=40');
    return res.status(200).json({ recommendations });
  } catch (error) {
    console.error('Evidence-based pool recommendations failed:', error);
    return res.status(503).json({ error: 'Recommendations are temporarily unavailable' });
  }
}
