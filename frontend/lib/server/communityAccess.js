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

export async function canAccessCommunityCategory(db, userId, accessLevel) {
  if (accessLevel === 'public') return true;
  if (!userId) return false;
  if (accessLevel === 'member') return true;
  if (accessLevel === 'partner') return hasCommunityPartnerAccess(db, userId);
  return false;
}
