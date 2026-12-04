/**
 * Shared Abbaa Carraa commission calculations.
 * Pool commission is added on top of the advertised prize; the winner receives 100%.
 * Agent referral commission is a separate 10% of eligible verified attributed contributions.
 * A 2% charity allocation is taken from gross pool commission, not from the prize or participant contribution.
 */
function amount(value, label = 'Amount') {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) throw new TypeError(label + ' must be a non-negative number');
  return parsed;
}
function validatedRates(configuredRates, isAdmin) {
  const rates = configuredRates || { total: 20, creator: 10, platform: 10 };
  const total = amount(rates.total ?? 20, 'Total commission rate');
  const creator = isAdmin ? 0 : amount(rates.creator ?? 10, 'Creator commission rate');
  const platform = isAdmin ? total : amount(rates.platform ?? (total - creator), 'Platform commission rate');
  if (total > 100 || creator > 100 || platform > 100 || Math.abs(creator + platform - total) > 0.001) throw new TypeError('Commission settings are invalid');
  return { total, creator, platform };
}
export function calculateCommission(targetAmount, isAdmin = false, programType = 'regular', partnerRole = 'none', configuredRates = null) {
  const prize = amount(targetAmount, 'Prize amount');
  const rates = validatedRates(configuredRates, isAdmin);
  const grossCommission = Math.round(prize * rates.total) / 100;
  // The charity allocation is 2% of the commission only. It is not a tax
  // and is never deducted from the advertised prize or the winner's payout.
  const charityContribution = Math.round(grossCommission * 2) / 100;
  const netCommission = Math.round((grossCommission - charityContribution) * 100) / 100;
  // Preserve the configured creator/platform split proportionally after charity.
  const creatorCommission = rates.total > 0
    ? Math.round((netCommission * rates.creator / rates.total) * 100) / 100
    : 0;
  const platformCommission = Math.round((netCommission - creatorCommission) * 100) / 100;
  return {
    targetAmount: prize,
    winnerAmount: prize,
    grossCommission,
    charityContribution,
    netCommission,
    totalCommission: grossCommission,
    creatorCommission,
    platformCommission,
    totalCollection: Math.round((prize + grossCommission) * 100) / 100,
    creatorRate: rates.creator,
    platformRate: rates.platform,
    totalCommissionRate: rates.total,
    potentialReferralShare: 0,
    charityRateOfCommission: 2,
    winnerPercentage: 100,
    creatorPercentage: rates.creator,
    platformPercentage: rates.platform,
    programType,
    partnerRole,
    isAdmin: Boolean(isAdmin)
  };
}
export function formatCommission(targetAmount, isAdmin = false, programType = 'regular', partnerRole = 'none', configuredRates = null) {
  const calc = calculateCommission(targetAmount, isAdmin, programType, partnerRole, configuredRates);
  return { winnerGets: 'ETB ' + calc.winnerAmount.toLocaleString(),
    creatorGets: 'ETB ' + calc.creatorCommission.toLocaleString() + ' (' + calc.creatorRate.toFixed(2) + '% of prize)',
    platformGets: 'ETB ' + calc.platformCommission.toLocaleString() + ' (' + calc.platformRate.toFixed(2) + '% of prize)',
    charityGets: 'ETB ' + calc.charityContribution.toLocaleString() + ' (2% of commission)', totalCollection: 'ETB ' + calc.totalCollection.toLocaleString(),
    summary: calc.totalCommissionRate + '% commission is added on top of the advertised prize. A 2% charity allocation is taken from that commission; the winner receives the full advertised prize.',
    shortSummary: 'Agent referral earnings are separate and paid only on verified attributed contributions.' };
}
export function calculateSeats(targetAmount, contributionAmount) {
  const target = amount(targetAmount, 'Target amount'), contribution = amount(contributionAmount, 'Contribution amount');
  if (contribution <= 0) return { seats: 0, totalCollection: 0, targetAmount: target, overage: 0, contributionAmount: contribution, formattedSeats: '0 seats', formattedOverage: 'Not calculated' };
  const seats = Math.ceil(target / contribution), totalCollection = seats * contribution, overage = Math.max(0, totalCollection - target);
  return { seats, totalCollection, targetAmount: target, overage, contributionAmount: contribution,
    formattedSeats: seats + (seats === 1 ? ' seat' : ' seats'), formattedOverage: overage > 0 ? 'ETB ' + overage.toLocaleString() + ' extra' : 'Exact match' };
}
export function calculatePoolSeats(prizeAmount, contributionAmount, totalCommissionRate = 20) {
  const prize = amount(prizeAmount, 'Prize amount'), contribution = amount(contributionAmount, 'Contribution amount'), rate = amount(totalCommissionRate, 'Commission rate');
  if (rate > 100) throw new TypeError('Commission rate cannot exceed 100%');
  const requiredCollection = prize * (1 + rate / 100);
  if (contribution <= 0) return { seats: 0, totalCollection: 0, prizeAmount: prize, requiredCollection, overage: 0, contributionAmount: contribution };
  const seats = Math.ceil(requiredCollection / contribution), totalCollection = seats * contribution;
  return { seats, totalCollection, prizeAmount: prize, requiredCollection, overage: totalCollection - requiredCollection, contributionAmount: contribution };
}
export function calculateWinnerPayout(targetAmount) {
  const prize = amount(targetAmount, 'Prize amount');
  return { grossAmount: prize, netAmount: prize, winnerAmount: prize, grossCommission: 0, charityContribution: 0, charityPercentage: 0,
    formattedGross: 'ETB ' + prize.toLocaleString(), formattedCharity: 'ETB 0', formattedNet: 'ETB ' + prize.toLocaleString() };
}
export function calculateReferralBonus() {
  return { referrerBonus: 0, newUserDiscount: 0, referrerBonusRate: 0, newUserDiscountRate: 0, formattedReferrerBonus: 'ETB 0', formattedNewUserDiscount: 'ETB 0' };
}
export function calculatePlatformEarnings(totalVolume, totalCommissionRate = 20) {
  const volume = amount(totalVolume, 'Total volume'), rate = amount(totalCommissionRate, 'Commission rate');
  if (rate > 100) throw new TypeError('Commission rate cannot exceed 100%');
  const grossCommission = volume * rate / (100 + rate);
  const charityFund = Math.round(grossCommission * 2) / 100;
  const netCommission = Math.round((grossCommission - charityFund) * 100) / 100;
  return { totalVolume: volume, grossCommission, charityFund, netCommission,
    platformRateOfCollection: volume ? netCommission / volume * 100 : 0, charityRateOfCommission: 2,
    totalCommissionRate: rate, formattedPlatformRevenue: 'ETB ' + netCommission.toLocaleString(),
    formattedCharityFund: 'ETB ' + charityFund.toLocaleString() };
}
export function getRoleCommission(role) {
  const map = {
    individual: { asCreator: 0, asParticipant: 0, description: 'Individual participants do not earn pool commission.' },
    agent: { asCreator: 0, asParticipant: 10, description: 'Agents earn a separate 10% of each verified contribution attributed to their active referral.' },
    vendor: { asCreator: 0, asParticipant: 0, description: 'Vendor creator share follows the saved pool commission agreement.' },
    organization: { asCreator: 0, asParticipant: 0, description: 'Organization creator share follows the saved pool commission agreement.' },
    admin: { asCreator: 0, asParticipant: 0, description: 'Admin-created pool commission belongs entirely to the platform.' }
  };
  return map[role] || map.individual;
}
if (typeof window !== 'undefined') window.commissionUtils = { calculateCommission, calculateReferralCommission, formatCommission,
  calculateSeats, calculatePoolSeats, calculateWinnerPayout, calculateReferralBonus, calculatePlatformEarnings, getRoleCommission };
export default { calculateCommission, calculateReferralCommission, formatCommission, calculateSeats, calculatePoolSeats,
  calculateWinnerPayout, calculateReferralBonus, calculatePlatformEarnings, getRoleCommission };
