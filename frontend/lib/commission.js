/**
 * Commission calculations for Abbaa Carraa.
 * Platform-operated pools: Super Admin-configured Platform Fee belongs to the platform.
 * Partner-operated pools and Independent Shops: separate 5% Platform Fee model.
 * Independent Shop customer commission is a separate owner-selected surcharge.
 */
function amount(value, label = 'Amount') {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) throw new TypeError(label + ' must be a non-negative number');
  return parsed;
}
function normalizedPlatformRate(configuredRates) {
  const rate = amount(configuredRates?.total ?? configuredRates?.platform ?? 20, 'Platform Fee rate');
  if (rate > 100) throw new TypeError('Platform Fee rate cannot exceed 100%');
  return rate;
}
export function calculateCommission(prizeAmount, isAdmin = true, programType = 'regular', partnerRole = 'none', configuredRates = null) {
  const prize = amount(prizeAmount, 'Advertised winner prize');
  const rate = normalizedPlatformRate(configuredRates);
  const platformFee = Math.round(prize * rate) / 100;
  return {
    targetAmount: prize, winnerAmount: prize, grossCommission: platformFee,
    charityContribution: 0, netCommission: platformFee, totalCommission: platformFee,
    creatorCommission: 0, platformCommission: platformFee,
    totalCollection: prize + platformFee, creatorRate: 0, platformRate: rate,
    totalCommissionRate: rate, potentialReferralShare: 0,
    charityRateOfCommission: 0, winnerPercentage: 100, creatorPercentage: 0,
    platformPercentage: rate, programType, partnerRole, isAdmin: Boolean(isAdmin)
  };
}
export function calculatePartnerPlatformFee(approvedCollectionTarget) {
  const target = amount(approvedCollectionTarget, 'Approved collection target');
  const fee = Math.round(target * 5) / 100;
  return { approvedCollectionTarget: target, platformFeeRate: 5, platformFeeAmount: fee, feeTriggerCollection: fee };
}
export function calculateShopCustomerCommission(baseSeatPrice, selectedRate = 0) {
  const base = amount(baseSeatPrice, 'Base seat price');
  const rate = amount(selectedRate, 'Customer commission rate');
  if (rate > 0 && rate < 1) throw new TypeError('Customer commission must be 0% or at least 1%');
  const surcharge = Math.round(base * rate) / 100;
  return { baseSeatPrice: base, customerCommissionRate: rate, customerCommissionPerSeat: surcharge, participantSeatPrice: base + surcharge };
}
export function calculateReferralCommission(contributionAmount, isReferred = false, approvedRate = 0, availablePlatformShare = Infinity) {
  const paidAmount = amount(contributionAmount, 'Contribution amount');
  const rate = amount(approvedRate ?? 0, 'Approved referral rate');
  const available = availablePlatformShare === Infinity ? Infinity : amount(availablePlatformShare, 'Available platform share');
  if (rate > 100) throw new TypeError('Approved referral rate cannot exceed 100%');
  const requested = isReferred ? Math.round(paidAmount * rate) / 100 : 0;
  const influencerCommission = Math.min(requested, available);
  return { contributionAmount: paidAmount, requestedCommission: requested, grossCommission: influencerCommission,
    charityContribution: 0, netCommission: influencerCommission, totalCommission: influencerCommission,
    influencerCommission, platformCommission: 0, influencerRate: isReferred ? rate : 0,
    platformRate: 0, capApplied: influencerCommission < requested, charityRateOfCommission: 0 };
}
export function formatCommission(targetAmount, isAdmin = true, programType = 'regular', partnerRole = 'none', configuredRates = null) {
  const calc = calculateCommission(targetAmount, isAdmin, programType, partnerRole, configuredRates);
  return { winnerGets: 'ETB ' + calc.winnerAmount.toLocaleString(),
    creatorGets: 'ETB 0', platformGets: 'ETB ' + calc.platformCommission.toLocaleString() + ' (' + calc.platformRate.toFixed(2) + '% of prize)',
    charityGets: 'ETB 0', totalCollection: 'ETB ' + calc.totalCollection.toLocaleString(),
    summary: calc.totalCommissionRate + '% Platform Fee is added on top of the advertised prize; winner receives the full prize.',
    shortSummary: 'Eligible Agent referral earnings are separate and paid only from available platform share on verified attributed payments.' };
}
export function calculateSeats(targetAmount, contributionAmount) {
  const target = amount(targetAmount, 'Target amount'), contribution = amount(contributionAmount, 'Contribution amount');
  if (contribution <= 0) return { seats: 0, totalCollection: 0, targetAmount: target, overage: 0, contributionAmount: contribution, formattedSeats: '0 seats', formattedOverage: 'Not calculated' };
  const seats = Math.ceil(target / contribution), totalCollection = seats * contribution, overage = Math.max(0, totalCollection - target);
  return { seats, totalCollection, targetAmount: target, overage, contributionAmount: contribution,
    formattedSeats: seats + (seats === 1 ? ' seat' : ' seats'), formattedOverage: overage > 0 ? 'ETB ' + overage.toLocaleString() + ' extra' : 'Exact match' };
}
export function calculatePoolSeats(prizeAmount, contributionAmount, totalCommissionRate = 20) {
  const prize = amount(prizeAmount, 'Prize amount'), contribution = amount(contributionAmount, 'Contribution amount'), rate = amount(totalCommissionRate, 'Platform Fee rate');
  if (rate > 100) throw new TypeError('Platform Fee rate cannot exceed 100%');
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
  const volume = amount(totalVolume, 'Total volume'), rate = amount(totalCommissionRate, 'Platform Fee rate');
  if (rate > 100) throw new TypeError('Platform Fee rate cannot exceed 100%');
  const fee = volume * rate / (100 + rate);
  return { totalVolume: volume, grossCommission: fee, charityFund: 0, netCommission: fee,
    platformRateOfCollection: volume ? fee / volume * 100 : 0, charityRateOfCommission: 0,
    totalCommissionRate: rate, formattedPlatformRevenue: 'ETB ' + fee.toLocaleString(), formattedCharityFund: 'ETB 0' };
}
export function getRoleCommission(role) {
  const map = {
    individual: { asCreator: 0, asParticipant: 0, description: 'Individual participants do not earn pool commission.' },
    agent: { asCreator: 0, asParticipant: 0, description: 'Agent referral earnings follow the individually approved rate and are capped by the platform share available on the referred payment. Agent-created pools pay the 5% Platform Fee.' },
    vendor: { asCreator: 0, asParticipant: 0, description: 'Vendor-operated pools pay a 5% Platform Fee on the approved collection target; vendors do not earn a creator commission share.' },
    organization: { asCreator: 0, asParticipant: 0, description: 'Organization-operated pools pay a 5% Platform Fee on the approved collection target; organizations do not earn a creator commission share.' },
    admin: { asCreator: 0, asParticipant: 0, description: 'Platform-operated pool Platform Fee belongs to the platform.' }
  };
  return map[role] || map.individual;
}
if (typeof window !== 'undefined') window.commissionUtils = { calculateCommission, calculatePartnerPlatformFee, calculateShopCustomerCommission, calculateReferralCommission, formatCommission,
  calculateSeats, calculatePoolSeats, calculateWinnerPayout, calculateReferralBonus, calculatePlatformEarnings, getRoleCommission };
export default { calculateCommission, calculatePartnerPlatformFee, calculateShopCustomerCommission, calculateShopCustomerCommission, calculateReferralCommission, formatCommission, calculateSeats, calculatePoolSeats,
  calculateWinnerPayout, calculateReferralBonus, calculatePlatformEarnings, getRoleCommission };
