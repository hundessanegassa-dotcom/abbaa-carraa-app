export async function hasCommunityPartnerAccess(db, userId) {
  if (!userId) return false;
  const checks = await Promise.all([
    db.from('agents').select('id').eq('user_id', userId).eq('is_approved', true).eq('status', 'active').limit(1),
    db.from('vendors').select('id').eq('user_id', userId).eq('is_approved', true).eq('verified', true).eq('status', 'active').limit(1),
    db.from('organizations').select('id').eq('user_id', userId).eq('is_approved', true).eq('verified', true).eq('status', 'active').limit(1),
    db.from('pool_creators').select('id').eq('user_id', userId).eq('verification_status', 'verified').limit(1),
    db.from('shops').select('id').eq('owner_id', userId).eq('status', 'active').limit(1)
  ]);
  return checks.some(result => !result.error && Array.isArray(result.data) && result.data.length > 0);
}
