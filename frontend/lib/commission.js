/**
 * PrizeHub Ethiopia commission calculations.
 *
 * Prize-pool baseline:
 * - targetAmount is the prize amount the winner must receive.
 * - Gross commission uses the saved per-program rate and is added on top.
 * - Charity is 2% of gross commission (never deducted from the winner).
 * - Agents earn 10% of each verified, server-attributed contribution.
 * - The charity allocation is 2% of the gross pool commission.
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
 * Referral payouts are not estimated from a pool-level partner role. The
 * database awards 10% of each completed, server-validated attributed payment.
 */
export function calculateCommission(targetAmount, isAdmin = false, programType = 'regular', partnerRole = 'none', configuredRates = null) {
  const prize = amount(targetAmount, 'Prize amount');
  const rates = configuredRates || { total: 20, creator: 10, platform: 10 };
  const totalRate = Number(rates.total ?? 20);
  const creatorRate = isAdmin ? 0 : Number(rates.creator ?? 10);
  const platformRate = isAdmin ? totalRate : Number(rates.platform ?? (totalRate - creatorRate));
  if (![totalRate, creatorRate, platformRate].every(Number.isFinite)
    || totalRate < 0 || totalRate > 100 || creatorRate < 0 || platformRate < 0
    || Math.abs(creatorRate + platformRate - totalRate) > 0.001) {
    throw new TypeError('Commission settings are invalid');
  }
  const grossCommission = prize * totalRate / 100;
  const charityContribution = grossCommission * 0.02;
  const netCommission = grossCommission - charityContribution;
  const creatorCommission = prize * creatorRate / 100;
  const platformCommission = prize * platformRate / 100;
  return {
    targetAmount: prize, winnerAmount: prize, grossCommission, charityContribution,
    netCommission, totalCommission: grossCommission, creatorCommission, platformCommission,
    totalCollection: prize + grossCommission, creatorRate, platformRate, totalCommissionRate: totalRate,
    potentialReferralShare: Math.round((prize + grossCommission) * 0.10 * 100) / 100,
    charityRateOfCommission: 2,\n    totalCommissionRate: rate, winnerPercentage: 100,
    creatorPercentage: creatorRate, platformPercentage: platformRate,
    programType, partnerRole, isAdmin: Boolean(isAdmin)
  };
}

/**
 * Allocate the commission embedded in a verified contribution.
 * A contribution is part of the full pool collection (prize + 20% gross
 * commission), so its commission component is 20/120 of the paid amount.
 * The caller MUST establish referral attribution on the server.
 */
export function calculateReferralCommission(contributionAmount, isReferred = false, totalCommissionRate = 20) {
  const paidAmount = amount(contributionAmount, 'Contribution amount');
  const rate = amount(totalCommissionRate, 'Commission rate');\n  if (rate > 100) throw new TypeError('Commission rate cannot exceed 100%');\n  const grossCommission = paidAmount * (rate / (100 + rate));
  const charityContribution = grossCommission * 0.02;
  const netCommission = grossCommission - charityContribution;
  // Keep the UI estimate identical to record_agent_commission_from_verified_participant().
  const influencerCommission = isReferred ? Math.round(paidAmount * 0.10 * 100) / 100 : 0;
  const platformCommission = Math.max(0, netCommission - influencerCommission);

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
    summary: calc.totalCommissionRate + '% gross commission added on top; 2% of commission goes to charity.',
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

/** Calculate seats using the complete pool collection (prize + gross commission). */
export function calculatePoolSeats(prizeAmount, contributionAmount, totalCommissionRate = 20) {
  const prize = amount(prizeAmount, 'Prize amount');
  const contribution = amount(contributionAmount, 'Contribution amount');
  if (contribution <= 0) {
    return { seats: 0, totalCollection: 0, prizeAmount: prize, requiredCollection: prize * (1 + totalCommissionRate / 100), overage: 0, contributionAmount: contribution };
  }
  const rate = amount(totalCommissionRate, 'Commission rate');\n  if (rate > 100) throw new TypeError('Commission rate cannot exceed 100%');\n  const requiredCollection = prize * (1 + rate / 100);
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
export function calculateWinnerPayout(targetAmount, totalCommissionRate = 20) {
  const prize = amount(targetAmount, 'Prize amount');
  const rate = amount(totalCommissionRate, 'Commission rate');\n  if (rate > 100) throw new TypeError('Commission rate cannot exceed 100%');\n  const grossCommission = prize * rate / 100;
  const charityContribution = grossCommission * 0.02;
  return {
    grossAmount: prize,
    netAmount: prize,
    winnerAmount: prize,
    grossCommission,
    charityContribution,
    charityPercentage: 2,
    totalCommissionRate: rate,\n    totalCommissionRate: rate,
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
export function calculatePlatformEarnings(totalVolume, totalCommissionRate = 20) {
  const volume = amount(totalVolume, 'Total volume');
  const rate = amount(totalCommissionRate, 'Commission rate');\n  if (rate > 100) throw new TypeError('Commission rate cannot exceed 100%');\n  const grossCommission = volume * (rate / (100 + rate));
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
    agent: { asCreator: 0, asParticipant: 10, description: 'Agents earn 10% of each verified contribution attributed to their active referral.' },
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
