# Abbaa Carraa Ethiopia — Stakeholder Commission & Platform Fee Policy

**Status:** Product-owner-approved policy baseline; implementation and release verification remain in progress.  
**Currency:** Ethiopian Birr (ETB).  
**Scope:** Regular Pools, City VIP, Merkato VIP, Agent referrals, creator-operated pools, and Independent Shops.

## 1. Governing principles

1. The advertised winner prize is protected. Platform Fees are funded on top of the prize and must not be deducted from the winner's advertised prize.
2. Platform-operated pools and creator-operated pools use separate financial models. Never apply both models to the same pool.
3. The platform must snapshot approved rates, targets, payout destinations, and agreements for each pool. Later setting changes apply only to new pools unless a separately approved change is made.
4. Participant payment verification, creator fee verification, and Agent referral earnings are separate accounting events.
5. No 2% charity deduction or tax is part of this approved model. Do not label a Platform Fee as tax.
6. Do not use the old 10% creator / 10% platform split for independently operated pools.
7. Preserve historical financial records and ledger rows. Corrections must be additive and auditable.

## 2. Platform-operated pools

Applies to Regular Pools, City VIP, and Merkato VIP pools created and operated by Abbaa Carraa Ethiopia.

- The Super Admin configures the total Platform Fee percentage independently for each program.
- The total rate is configurable from 0% to 100%; 20% is only a possible setting, not a hard-coded cap or permanent default.
- The whole configured Platform Fee belongs to the platform before any eligible Agent referral earnings are paid.
- The Platform Fee is added on top of the advertised winner prize.
- Participant payments go to the official platform accounts:
  - CBE: 1000601091686
  - Telebirr: 0913277922
- The Admin verifies participant payment proof and authorizes ticket issuance.
- The Admin initiates the winner draw and oversees fulfillment.

### Calculation

Let P be the advertised total prize and r be the Super Admin's configured rate as a percentage.

- Platform Fee = P × r / 100
- Required collection target = P + Platform Fee

**Illustration only:** If the advertised prize is ETB 500,000 and the configured rate is 20%, the Platform Fee is ETB 100,000 and the collection target is ETB 600,000. The winner's ETB 500,000 prize remains protected. If the Super Admin selects a different rate, the amount changes accordingly.

## 3. Agent referral earnings

Agent referral earnings are not a second Platform Fee and are not a participant surcharge.

- Each Agent must be approved and have an individually approved commission rate.
- The Agent must accept the current Agent commission agreement and rate version.
- Earnings accrue only on eligible, verified participant payments attributed to that Agent.
- Earnings are paid from the platform's share of Platform Fees for platform-operated pools.
- Referral earnings must be capped so total Agent payouts cannot exceed the platform share available for that pool/payment.
- The rate and agreement version must be snapshotted and recorded for audit.
- No Agent referral earnings are paid on the Agent's own independently operated pool.
- An Agent who creates a pool is treated as a creator for that pool and is subject to the creator-operated 5% fee model.

No universal Agent percentage is specified in this policy. The Super Admin approves each Agent's rate individually; the system must not invent a default payout rate.

## 4. Creator-operated pools: Agent, Vendor, Organization, and other approved creators

Applies to pools created by an approved Agent, Vendor, Organization, or other eligible independent creator, including creator pools categorized under City VIP or Merkato VIP.

- The creator uses their own approved bank or Telebirr account to receive participant collections.
- The creator must be approved, accept the applicable agreement, and have an approved payout destination.
- Each pool must be separately reviewed and approved by the Super Admin before public listing.
- The approved collection target is recorded and locked for that pool.
- Platform Fee = 5% of the approved total collection target.
- Fee payment trigger = the same ETB amount as the Platform Fee.
- The fee is separate from the prize and must not reduce the winner's prize.
- At the trigger, the creator is notified and must submit payment proof.
- If the fee remains unpaid/unverified, the pool remains publicly visible as paused, but new reservations and participation are blocked.
- After Admin verifies the fee payment, the pool may automatically resume if no other hold or pause applies.
- Admin verifies participant payment proof and controls ticket issuance. The creator cannot verify their own participants.
- The creator may initiate the winner draw only for their own approved pool, subject to draw eligibility, security controls, and Admin oversight. Admin may suspend or block an unsafe draw.

### Calculation and trigger example

If the approved collection target is ETB 1,000,000:

- Platform Fee = ETB 1,000,000 × 5% = **ETB 50,000**.
- Fee payment trigger = **ETB 50,000 in verified participant collections**.
- The trigger is not ETB 10,000 and is not an independently configurable ETB 100,000 threshold.

The same 5% rule applies to Agents, Vendors, Organizations, and independent creators. Do not apply the old creator/platform 10/10 split.

## 5. Independent Shops

Independent Shops have a separate shop-owner agreement and fee ledger, but the same approved fee principle:

- Platform Fee = 5% of the Admin-approved total collection target.
- Fee trigger = the same amount as the calculated 5% fee.
- Example: approved target ETB 1,000,000 → fee ETB 50,000 → trigger at ETB 50,000 verified collections.
- Shop participant collections go to the shop's approved bank or Telebirr destination.
- The shop owner submits fee payment proof; Admin verifies it.
- When the fee becomes due, shop offers are paused until payment is verified.
- The system must preserve the shop fee snapshot and historical shop_fee_ledger rows.
- The shop fee is not a 2% fee and is not a 2% tax.

### Independent Shop customer commission

- An Independent Shop owner may choose no customer commission (0%) or set a customer commission starting at 1%, with no platform-imposed upper percentage limit.
- When enabled, the rate is calculated on each seat's base contribution. The resulting ETB commission is added on top of the base seat contribution and is earned by the shop owner; it is never deducted from the advertised winner prize.
- The exact percentage, ETB commission per seat, and total amount payable per seat (base contribution + customer commission) must be displayed clearly on the public shop page and again before the participant submits payment.
- The chosen rate is snapshotted for the offer. Any later change must be disclosed and must not silently alter an existing reservation or payment.
- This customer commission is separate from the shop owner's 5% Platform Fee. It does not reduce, replace, or count toward that fee. The 5% fee and its verified-collection trigger are calculated from the approved base collection target, excluding customer commission.

**Illustration:** Base seat contribution ETB 1,000 and shop customer commission 10% means ETB 100 customer commission, so the participant pays ETB 1,100 per seat. The shop owner earns the additional ETB 100; the advertised winner prize remains protected. The shop's 5% Platform Fee is calculated separately from the approved base collection target.

## 6. Participant and payment rules

- Participants pay the displayed contribution/entry amount using the pool's approved payment instructions.
- Payment methods are bank transfer with screenshot proof and Telebirr. Chapa is not part of the current approved payment model.
- No transaction reference is required; the screenshot proof is sufficient for submission.
- A participant's payment remains pending until Admin verification.
- Only after verification may the system issue the official downloadable ticket.
- Participant payment verification is separate from the creator's Platform Fee payment verification.

## 7. Stakeholder responsibility matrix

| Stakeholder | Financial entitlement / obligation | Who verifies / controls |
|---|---|---|
| Super Admin / Platform | Receives the configured Platform Fee on platform-operated pools; approves rates, creators, targets, and payout destinations | Super Admin controls settings and approvals |
| Agent — referral role | Individually approved referral earnings from platform share on eligible verified referrals | Platform verifies attribution, payment, cap, and payout |
| Agent — pool creator | Pays 5% of approved collection target for own pool; no referral earnings on own pool | Admin approves pool and verifies fee/payment; Agent may initiate own eligible draw |
| Vendor | Pays 5% of approved collection target for own pool | Admin approves pool and verifies payments/fee; Vendor may initiate own eligible draw |
| Organization | Pays 5% of approved collection target for own pool | Admin approves pool and verifies payments/fee; Organization may initiate own eligible draw |
| Independent Shop owner | Pays 5% of approved shop collection target; may separately earn optional 1%+ customer commission on top of each base seat contribution | Admin approves shop and verifies fee payment; customer-facing commission and total price must be disclosed |
| Participant | Pays the displayed contribution; receives ticket only after payment verification | Admin verifies participant payment |
| Winner | Receives the advertised prize or its approved cash equivalent | Admin oversees prize fulfillment |

## 8. Ledger and control requirements

The application must keep distinct records for:

1. Platform-operated pool Platform Fees and their rate/amount snapshots.
2. Agent referral earnings, attribution, approved rate, cap, and payout status.
3. Creator-operated pool 5% Platform Fees, approved collection target, trigger, proof, verification, pause/resume history.
4. Independent Shop 5% Platform Fees and shop-specific ledger entries.
5. Participant contributions, proof, Admin verification, and ticket issuance.

Every financial event must be idempotent, tied to its pool/payment, and auditable. A retry must not duplicate a fee or Agent commission. Historical ledger rows must not be silently recalculated when settings change.

## 9. Implementation audit findings at the time this policy was written

The live database and audit branch were inspected. The following discrepancies remain relevant:

- Live commission_rates currently stores Regular Pools as 20% total with a 10% creator / 10% platform split. This is obsolete and must be replaced with platform-only fee allocation for platform-operated pools.
- City VIP and Merkato VIP currently store 20% platform rates. These are configurable values, not fixed policy rates.
- The generic pool-creation API still applies legacy commission-split logic to partner-created pools and creates them as active. This is a release blocker until role-neutral approval and the partner 5% fee workflow are implemented.
- The verified participant commission trigger allocates a portion of the gross collection to the fee using the stored rate; this calculation must be tested against the prize-plus-fee target and pool-specific snapshots before being accepted. Historical ledger entries must remain unchanged.
- The audit branch now includes a migration to cap each Agent referral payout at the platform share available on that verified payment, record the cap amount, and exclude independent shop/partner fees from the platform-operated pool referral payout path. This migration is committed but not yet applied or tested against live transactions.
- The live Independent Shop approval function previously used a separately configurable collection threshold. The audit-branch migration now sets the trigger equal to the 5% fee amount, counts only each ticket's base contribution (excluding the optional customer commission), removes the legacy 100% customer-commission ceiling, and aligns shop status checks with the pending-approval/rejected and pending-fee states already written by the RPCs. This migration is committed but not applied to the live database.
- The shop's optional customer commission is separate from the 5% Platform Fee. The creation API, UI, database constraint, public price disclosure, and payment summary must all support 0% (disabled) or any rate from 1% upward without an artificial 100% cap.
- No Agent records, commission rows, or Independent Shop fee-ledger rows were present in the live query results at the time of this audit. A lack of rows is not proof that the workflows are fully tested.

**Release condition:** Do not describe the commissioning system as production-ready until the corrected settings, fee calculations, triggers, referral caps, approval checks, payment verification, ledgers, and authenticated end-to-end workflows have been tested successfully.
