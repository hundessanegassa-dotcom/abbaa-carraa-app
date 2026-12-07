/**
 * Shared Abbaa Carraa commission calculations.
 * Pool commission is added on top of the advertised prize; the winner receives 100%.
 * Agent referral commission uses each Agent's individually Super Admin-approved rate.
 * No tax or charity deduction is applied to pool commission.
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
  const creatorCommission = Math.round(prize * rates.creator) / 100;
  const platformCommission = Math.round((grossCommission - creatorCommission) * 100) / 100;
  return { targetAmount: prize, winnerAmount: prize, grossCommission, charityContribution: 0, netCommission: grossCommission,
    totalCommission: grossCommission, creatorCommission, platformCommission, totalCollection: prize + grossCommission,
    creatorRate: rates.creator, platformRate: rates.platform, totalCommissionRate: rates.total, potentialReferralShare: 0,
    charityRateOfCommission: 0, winnerPercentage: 100, creatorPercentage: rates.creator, platformPercentage: rates.platform,
    programType, partnerRole, isAdmin: Boolean(isAdmin) };
}
/** Independent referral calculation; never subtract it from creator/platform pool commission. */
export function calculateReferralCommission(contributionAmount, isReferred = false, approvedRate = 0) {
  const paidAmount = amount(contributionAmount, 'Contribution amount');
  const rate = amount(approvedRate ?? 0, 'Approved referral rate');
  if (rate > 100) throw new TypeError('Approved referral rate cannot exceed 100%');
  const influencerCommission = isReferred ? Math.round(paidAmount * rate) / 100 : 0;
  return { contributionAmount: paidAmount, grossCommission: influencerCommission, charityContribution: 0,
    netCommission: influencerCommission, totalCommission: influencerCommission, influencerCommission,
    platformCommission: 0, influencerRate: isReferred ? rate : 0, platformRate: 0, charityRateOfCommission: 0 };
}
export function formatCommission(targetAmount, isAdmin = false, programType = 'regular', partnerRole = 'none', configuredRates = null) {
  const calc = calculateCommission(targetAmount, isAdmin, programType, partnerRole, configuredRates);
  return { winnerGets: 'ETB ' + calc.winnerAmount.toLocaleString(),
    creatorGets: 'ETB ' + calc.creatorCommission.toLocaleString() + ' (' + calc.creatorRate.toFixed(2) + '% of prize)',
    platformGets: 'ETB ' + calc.platformCommission.toLocaleString() + ' (' + calc.platformRate.toFixed(2) + '% of prize)',
    charityGets: 'ETB 0', totalCollection: 'ETB ' + calc.totalCollection.toLocaleString(),
    summary: calc.totalCommissionRate + '% commission is added on top of the advertised prize; winner receives the full prize.',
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
  return { totalVolume: volume, grossCommission, charityFund: 0, netCommission: grossCommission,
    platformRateOfCollection: volume ? grossCommission / volume * 100 : 0, charityRateOfCommission: 0,
    totalCommissionRate: rate, formattedPlatformRevenue: 'ETB ' + grossCommission.toLocaleString(), formattedCharityFund: 'ETB 0' };
}
export function getRoleCommission(role) {
  const map = {
    individual: { asCreator: 0, asParticipant: 0, description: 'Individual participants do not earn pool commission.' },
    agent: { asCreator: 0, asParticipant: 0, description: 'Agent referral commission follows the individual rate approved by the Super Admin and recorded in the agreement.' },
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
