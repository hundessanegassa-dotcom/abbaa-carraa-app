/**
 * Shared Abbaa Carraa commission calculations.
 * Pool commission is added on top of the advertised prize; the winner receives 100%.
 * Agent referral commission is a separate 10% of eligible verified attributed contributions.
 * A 2% charity allocation is deducted from each participant contribution before commission is calculated.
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
  const totalCollection = Math.round(((prize + grossCommission) / 0.98) * 100) / 100;
  // Charity is 2% of the total verified participant contributions, before
  // commission. It is separate from commission and is not an extra tax.
  const charityContribution = Math.round(totalCollection * 2) / 100;
  const netCommission = grossCommission;
  const creatorCommission = rates.total > 0
    ? Math.round((grossCommission * rates.creator / rates.total) * 100) / 100
    : 0;
  const platformCommission = Math.round((grossCommission - creatorCommission) * 100) / 100;
  return {
    targetAmount: prize,
    winnerAmount: prize,
    grossCommission,
    charityContribution,
    netCommission,
    totalCommission: grossCommission,
    creatorCommission,
    platformCommission,
    totalCollection,
    creatorRate: rates.creator,
    platformRate: rates.platform,
    totalCommissionRate: rates.total,
    potentialReferralShare: 0,
    charityRateOfCommission: 0,
    charityRateOfContribution: 2,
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
    charityGets: 'ETB ' + calc.charityContribution.toLocaleString() + ' (2% of participant contributions)', totalCollection: 'ETB ' + calc.totalCollection.toLocaleString(),
    summary: calc.totalCommissionRate + '% commission is added on top of the advertised prize. A separate 2% of participant contributions is allocated to charity before commission; the winner receives the full advertised prize.',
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
  const requiredCollection = Math.round((prize * (1 + rate / 100) / 0.98) * 100) / 100;
  if (contribution <= 0) return { seats: 0, totalCollection: 0, prizeAmount: prize, requiredCollection, overage: 0, contributionAmount: contribution };
  const seats = Math.ceil(requiredCollection / contribution), totalCollection = seats * contribution;
  return { seats, totalCollection, prizeAmount: prize, requiredCollection, overage: totalCollection - requiredCollection, contributionAmount: contribution };
}
export function calculateWinnerPayout(targetAmount) {
  const prize = amount(targetAmount, 'Prize amount');
  return { grossAmount: prize, netAmount: prize, winnerAmount: prize, grossCommission: 0, charityContribution: 0, charityPercentage: 0,
    formattedGross: 'ETB ' + prize.toLocaleString(), formattedCharity: 'ETB 0', formattedNet: 'ETB ' + prize.toLocaleString() };
}
/** Calculate an agent referral on the contribution remaining after the separate 2% charity allocation. */
export function calculateReferralCommission(contributionAmount, isReferred = false) {
  const paidAmount = amount(contributionAmount, 'Contribution amount');
  const charityContribution = Math.round(paidAmount * 2) / 100;
  const commissionableAmount = Math.round((paidAmount - charityContribution) * 100) / 100;
  const influencerCommission = isReferred
    ? Math.round(commissionableAmount * 10) / 100
    : 0;
  return {
    contributionAmount: paidAmount,
    commissionableAmount,
    grossCommission: influencerCommission,
    charityContribution,
    netCommission: influencerCommission,
    totalCommission: influencerCommission,
    influencerCommission,
    platformCommission: 0,
    influencerRate: isReferred ? 10 : 0,
    platformRate: 0,
    charityRateOfCommission: 0,
    charityRateOfContribution: 2
  };
}
export function calculateReferralBonus() {
  return { referrerBonus: 0, newUserDiscount: 0, referrerBonusRate: 0, newUserDiscountRate: 0, formattedReferrerBonus: 'ETB 0', formattedNewUserDiscount: 'ETB 0' };
}
export function calculatePlatformEarnings(totalVolume, totalCommissionRate = 20) {
  const volume = amount(totalVolume, 'Total volume'), rate = amount(totalCommissionRate, 'Commission rate');
  if (rate > 100) throw new TypeError('Commission rate cannot exceed 100%');
  const charityFund = Math.round(volume * 2) / 100;
  const commissionableCollection = volume - charityFund;
  const grossCommission = commissionableCollection * rate / (100 + rate);
  const netCommission = grossCommission;
  return { totalVolume: volume, grossCommission, charityFund, netCommission,
    platformRateOfCollection: volume ? grossCommission / volume * 100 : 0, charityRateOfCommission: 0, charityRateOfContribution: 2,
    totalCommissionRate: rate, formattedPlatformRevenue: 'ETB ' + netCommission.toLocaleString(),
    formattedCharityFund: 'ETB ' + charityFund.toLocaleString() };
}
export function getRoleCommission(role) {
  const map = {
    individual: { asCreator: 0, asParticipant: 0, description: 'Individual participants do not earn pool commission.' },
    agent: { asCreator: 0, asParticipant: 10, description: 'Agents earn 10% of verified attributed contributions after the separate 2% charity allocation.' },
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
