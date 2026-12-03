/**
 * Shared commission calculations for Abbaa Carraa Ethiopia.
 * Commission is added on top of the winner's advertised prize.
 * Charity (where configured) is funded from gross commission, not the prize.
 * Agent referral commission remains a separate 10% of verified attributed payments.
 */

function amount(value, label = 'Amount') {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new TypeError(label + ' must be a non-negative number');
  }
  return parsed;
}

function validatedRates(configuredRates, isAdmin) {
  const rates = configuredRates || { total: 20, creator: 10, platform: 10 };
  const total = amount(rates.total ?? 20, 'Total commission rate');
  const creator = isAdmin ? 0 : amount(rates.creator ?? 10, 'Creator commission rate');
  const platform = isAdmin ? total : amount(rates.platform ?? (total - creator), 'Platform commission rate');
  if (total > 100 || creator > 100 || platform > 100 ||
      Math.abs(creator + platform - total) > 0.001) {
    throw new TypeError('Commission settings are invalid');
  }
  return { total, creator, platform };
}

export function calculateCommission(targetAmount, isAdmin = false, programType = 'regular', partnerRole = 'none', configuredRates = null) {
  const prize = amount(targetAmount, 'Prize amount');
  const rates = validatedRates(configuredRates, isAdmin);
  const grossCommission = prize * rates.total / 100;
  const charityContribution = grossCommission * 0.02;
  const netCommission = grossCommission - charityContribution;
  const creatorCommission = prize * rates.creator / 100;
  const platformCommission = prize * rates.platform / 100;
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
    creatorRate: rates.creator,
    platformRate: rates.platform,
    totalCommissionRate: rates.total,
    potentialReferralShare: Math.round((prize + grossCommission) * 0.10 * 100) / 100,
    charityRateOfCommission: 2,
    winnerPercentage: 100,
    creatorPercentage: rates.creator,
    platformPercentage: rates.platform,
    programType,
    partnerRole,
    isAdmin: Boolean(isAdmin)
  };
}

export function calculateReferralCommission(contributionAmount, isReferred = false, totalCommissionRate = 20) {
  const paidAmount = amount(contributionAmount, 'Contribution amount');
  const rate = amount(totalCommissionRate, 'Commission rate');
  if (rate > 100) throw new TypeError('Commission rate cannot exceed 100%');
  const grossCommission = paidAmount * (rate / (100 + rate));
  const charityContribution = grossCommission * 0.02;
  const netCommission = grossCommission - charityContribution;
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
    influencerRate: paidAmount ? influencerCommission / paidAmount * 100 : 0,
    platformRate: paidAmount ? platformCommission / paidAmount * 100 : 0,
    charityRateOfCommission: 2
  };
}

export function formatCommission(targetAmount, isAdmin = false, programType = 'regular', partnerRole = 'none', configuredRates = null) {
  const calc = calculateCommission(targetAmount, isAdmin, programType, partnerRole, configuredRates);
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

export function calculatePoolSeats(prizeAmount, contributionAmount, totalCommissionRate = 20) {
  const prize = amount(prizeAmount, 'Prize amount');
  const contribution = amount(contributionAmount, 'Contribution amount');
  const rate = amount(totalCommissionRate, 'Commission rate');
  if (rate > 100) throw new TypeError('Commission rate cannot exceed 100%');
  const requiredCollection = prize * (1 + rate / 100);
  if (contribution <= 0) {
    return { seats: 0, totalCollection: 0, prizeAmount: prize, requiredCollection, overage: 0, contributionAmount: contribution };
  }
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

export function calculateWinnerPayout(targetAmount, totalCommissionRate = 20) {
  const prize = amount(targetAmount, 'Prize amount');
  const rate = amount(totalCommissionRate, 'Commission rate');
  if (rate > 100) throw new TypeError('Commission rate cannot exceed 100%');
  const grossCommission = prize * rate / 100;
  const charityContribution = grossCommission * 0.02;
  return {
    grossAmount: prize,
    netAmount: prize,
    winnerAmount: prize,
    grossCommission,
    charityContribution,
    charityPercentage: 2,
    totalCommissionRate: rate,
    formattedGross: 'ETB ' + prize.toLocaleString(),
    formattedCharity: 'ETB ' + charityContribution.toLocaleString(),
    formattedNet: 'ETB ' + prize.toLocaleString()
  };
}

export function calculateReferralBonus() {
  return {
    referrerBonus: 0,
    newUserDiscount: 0,
    referrerBonusRate: 0,
    newUserDiscountRate: 0,
    formattedReferrerBonus: 'ETB 0',
    formattedNewUserDiscount: 'ETB 0'
  };
}

export function calculatePlatformEarnings(totalVolume, totalCommissionRate = 20) {
  const volume = amount(totalVolume, 'Total volume');
  const rate = amount(totalCommissionRate, 'Commission rate');
  if (rate > 100) throw new TypeError('Commission rate cannot exceed 100%');
  const grossCommission = volume * (rate / (100 + rate));
  const charityFund = grossCommission * 0.02;
  const netCommission = grossCommission - charityFund;
  return {
    totalVolume: volume,
    grossCommission,
    charityFund,
    netCommission,
    platformRateOfCollection: volume ? netCommission / volume * 100 : 0,
    charityRateOfCommission: 2,
    totalCommissionRate: rate,
    formattedPlatformRevenue: 'ETB ' + netCommission.toLocaleString(),
    formattedCharityFund: 'ETB ' + charityFund.toLocaleString()
  };
}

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
