/**
 * PrizeHub Ethiopia commission calculations.
 *
 * Prize-pool baseline:
 * - targetAmount is the prize amount the winner must receive.
 * - Gross commission is 20% of that prize amount and is added on top.
 * - Charity is 2% of gross commission (never deducted from the winner).
 * - The remaining commission is split 50/50 for eligible partner-attributed
 *   activity; otherwise it belongs to the platform.
 *
 * Independent-shop platform fees are separate and are not calculated here.
 */

/** Validate a non-negative ETB amount. */
function amount(value, label = 'Amount') {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new TypeError(label + ' must be a non-negative number');
  }
  return parsed;
}

/**
 * Calculate the published pool economics from the winner's prize value.
 * Existing partner role labels are retained for callers; any approved
 * partner role receives half of the post-charity commission. Admin-created
 * pools allocate the post-charity commission to the platform unless an
 * eligible, server-validated referral is recorded at contribution level.
 */
export function calculateCommission(targetAmount, isAdmin = false, programType = 'regular', partnerRole = 'none', creatorCommissionRate = 0) {
  const prize = amount(targetAmount, 'Prize amount');
  const commissionRate = isAdmin ? 20 : amount(creatorCommissionRate, 'Shop commission rate');
  if (commissionRate > 100) throw new RangeError('Shop commission rate cannot exceed 100%');

  const grossCommission = prize * (commissionRate / 100);
  const charityContribution = isAdmin ? grossCommission * 0.02 : 0;
  const netCommission = grossCommission - charityContribution;
  const creatorCommission = isAdmin ? 0 : netCommission;
  const platformCommission = isAdmin ? netCommission : 0;

  return {
    targetAmount: prize,
    winnerAmount: prize,
    grossCommission,
    charityContribution,
    netCommission,
    totalCommission: grossCommission,
    creatorCommission,
    platformCommission,
    totalCollection: prize + grossCommission,
    creatorRate: isAdmin ? 0 : commissionRate,
    potentialReferralShare: netCommission * 0.50,
    platformRate: prize ? (platformCommission / prize) * 100 : 0,
    totalCommissionRate: commissionRate,
    charityRateOfCommission: isAdmin ? 2 : 0,
    winnerPercentage: 100,
    creatorPercentage: prize ? (creatorCommission / prize) * 100 : 0,
    platformPercentage: prize ? (platformCommission / prize) * 100 : 0,
    programType,
    partnerRole,
    isAdmin: Boolean(isAdmin)
  };
}
/**
 * Allocate the commission embedded in a verified contribution.
 * A contribution is part of the full pool collection (prize + 20% gross
 * commission), so its commission component is 20/120 of the paid amount.
 * The caller MUST establish referral attribution on the server.
 */
export function calculateReferralCommission(contributionAmount, isReferred = false) {
  const paidAmount = amount(contributionAmount, 'Contribution amount');
  const grossCommission = paidAmount * (20 / 120);
  const charityContribution = grossCommission * 0.02;
  const netCommission = grossCommission - charityContribution;
  const influencerCommission = isReferred ? netCommission * 0.50 : 0;
  const platformCommission = netCommission - influencerCommission;

  return {
    contributionAmount: paidAmount,
    grossCommission,
    charityContribution,
    netCommission,
    totalCommission: grossCommission,
    influencerCommission,
    platformCommission,
    influencerRate: paidAmount ? (influencerCommission / paidAmount) * 100 : 0,
    platformRate: paidAmount ? (platformCommission / paidAmount) * 100 : 0,
    charityRateOfCommission: 2
  };
}

/** Format the approved pool calculation for display. */
export function formatCommission(targetAmount, isAdmin = false, programType = 'regular', partnerRole = 'none') {
  const calc = calculateCommission(targetAmount, isAdmin, programType, partnerRole);
  return {
    winnerGets: 'ETB ' + calc.winnerAmount.toLocaleString(),
    creatorGets: 'ETB ' + calc.creatorCommission.toLocaleString() + ' (' + calc.creatorRate.toFixed(2) + '% of prize)',
    platformGets: 'ETB ' + calc.platformCommission.toLocaleString() + ' (' + calc.platformRate.toFixed(2) + '% of prize)',
    charityGets: 'ETB ' + calc.charityContribution.toLocaleString(),
    totalCollection: 'ETB ' + calc.totalCollection.toLocaleString(),
    summary: '20% gross commission added on top; 2% of commission goes to charity.',
    shortSummary: 'Referral shares are paid only on completed, server-validated attributed contributions.'
  };
}

/**
 * Calculate seat count for a stated collection target.
 * This generic helper does not assume whether the caller passes prize value
 * or total collection; use calculatePoolSeats for prize-based pool creation.
 */
export function calculateSeats(targetAmount, contributionAmount) {
  const target = amount(targetAmount, 'Target amount');
  const contribution = amount(contributionAmount, 'Contribution amount');
  if (contribution <= 0) {
    return { seats: 0, totalCollection: 0, targetAmount: target, overage: 0, contributionAmount: contribution, formattedSeats: '0 seats', formattedOverage: 'Not calculated' };
  }
  const seats = Math.ceil(target / contribution);
  const totalCollection = seats * contribution;
  const overage = Math.max(0, totalCollection - target);
  return {
    seats,
    totalCollection,
    targetAmount: target,
    overage,
    contributionAmount: contribution,
    formattedSeats: seats + (seats === 1 ? ' seat' : ' seats'),
    formattedOverage: overage > 0 ? 'ETB ' + overage.toLocaleString() + ' extra' : 'Exact match'
  };
}

/** Calculate seats using the prize plus the applicable admin or shop commission. */
export function calculatePoolSeats(prizeAmount, contributionAmount, commissionRate = 20) {
  const prize = amount(prizeAmount, 'Prize amount');
  const contribution = amount(contributionAmount, 'Contribution amount');
  const rate = amount(commissionRate, 'Commission rate');
  if (rate > 100) throw new RangeError('Commission rate cannot exceed 100%');
  if (contribution <= 0) {
    return { seats: 0, totalCollection: 0, prizeAmount: prize, requiredCollection: prize * (1 + rate / 100), overage: 0, contributionAmount: contribution };
  }
  const requiredCollection = prize * (1 + rate / 100);
  const seats = Math.ceil(requiredCollection / contribution);
  const totalCollection = seats * contribution;
  return {
    seats,
    totalCollection,
    prizeAmount: prize,
    requiredCollection,
    overage: totalCollection - requiredCollection,
    contributionAmount: contribution
  };
}

/**
 * The winner receives the full advertised prize. Charity is paid from the
 * commission, never deducted from the winner's cash/product value.
 */
export function calculateWinnerPayout(targetAmount) {
  const prize = amount(targetAmount, 'Prize amount');
  const grossCommission = prize * 0.20;
  const charityContribution = grossCommission * 0.02;
  return {
    grossAmount: prize,
    netAmount: prize,
    winnerAmount: prize,
    grossCommission,
    charityContribution,
    charityPercentage: 2,
    formattedGross: 'ETB ' + prize.toLocaleString(),
    formattedCharity: 'ETB ' + charityContribution.toLocaleString(),
    formattedNet: 'ETB ' + prize.toLocaleString()
  };
}

/** Legacy referral incentive calculator retained for existing UI compatibility. */
export function calculateReferralBonus() {
  // Legacy flat bonuses are disabled. Approved-agent commission is calculated
  // only from verified referral attribution in allocate_pool_commission.
  return {
    referrerBonus: 0,
    newUserDiscount: 0,
    referrerBonusRate: 0,
    newUserDiscountRate: 0,
    formattedReferrerBonus: 'ETB 0',
    formattedNewUserDiscount: 'ETB 0'
  };
}

/**
 * Estimate commission on a pool's total paid collection. This is a gross
 * estimate only; actual platform earnings must be reconciled against verified
 * contributions and server-validated referral attribution.
 */
export function calculatePlatformEarnings(totalVolume) {
  const volume = amount(totalVolume, 'Total volume');
  const grossCommission = volume * (20 / 120);
  const charityFund = grossCommission * 0.02;
  const netCommission = grossCommission - charityFund;
  return {
    totalVolume: volume,
    grossCommission,
    charityFund,
    netCommission,
    platformRateOfCollection: volume ? (netCommission / volume) * 100 : 0,
    charityRateOfCommission: 2,
    formattedPlatformRevenue: 'ETB ' + netCommission.toLocaleString(),
    formattedCharityFund: 'ETB ' + charityFund.toLocaleString()
  };
}

/** Role descriptions kept conservative until the applicable agreement is verified. */
export function getRoleCommission(role) {
  const commissionMap = {
    individual: { asCreator: 0, asParticipant: 0, description: 'Individual participants do not earn pool commission.' },
    agent: { asCreator: 0, asParticipant: 0, description: 'Eligible referral earnings are calculated from verified, attributed contributions after charity.' },
    vendor: { asCreator: 0, asParticipant: 0, description: 'Vendor compensation follows the currently accepted vendor agreement.' },
    organization: { asCreator: 0, asParticipant: 0, description: 'Organization compensation follows the currently accepted organization agreement.' },
    admin: { asCreator: 0, asParticipant: 0, description: 'Admin-created pool commission is allocated to the platform after charity, subject to eligible referrals.' }
  };
  return commissionMap[role] || commissionMap.individual;
}

if (typeof window !== 'undefined') {
  window.commissionUtils = {
    calculateCommission,
    calculateReferralCommission,
    formatCommission,
    calculateSeats,
    calculatePoolSeats,
    calculateWinnerPayout,
    calculateReferralBonus,
    calculatePlatformEarnings,
    getRoleCommission
  };
}

export default {
  calculateCommission,
  calculateReferralCommission,
  formatCommission,
  calculateSeats,
  calculatePoolSeats,
  calculateWinnerPayout,
  calculateReferralBonus,
  calculatePlatformEarnings,
  getRoleCommission
};
