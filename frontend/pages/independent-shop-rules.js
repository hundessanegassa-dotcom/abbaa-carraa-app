import Head from 'next/head';
import Link from 'next/link';
import BackButton from '../components/BackButton';

const rules = [
  ['1. Independent operation', 'Each Independent Shop is operated by the owner or business identified on its public shop page. Participants must be shown the owner or business name, verification status, and approved contact channel before joining.'],
  ['2. Shop-specific rules', 'The owner must submit shop-specific rules covering the prize, cash equivalent, contribution amount, collection target, number of seats and winners, draw schedule, fulfillment date, payment instructions, refunds or cancellations where applicable, and complaint contact. These rules require Super Admin approval before publication.'],
  ['3. Accurate listings and frozen terms', 'The owner must provide accurate information and supporting documents. Once verified participant payments begin, key terms must not be changed unilaterally. Exceptional changes require Super Admin approval, a documented reason, an audit record, and appropriate participant notice and protection.'],
  ['4. Platform fee', 'The platform fee is fixed at 5% of the collection target approved by the Super Admin. The fee amount is locked when the shop is approved. It is not a tax and is separate from any customer-facing commission or discount the owner chooses to offer.'],
  ['5. When the fee becomes payable', 'The full platform fee becomes payable when verified collections reach the amount of the platform fee. There is no separate ETB 100,000 collection threshold. For example, if the approved target is ETB 5,000,000, the platform fee is ETB 250,000 and becomes payable when verified collections reach ETB 250,000.'],
  ['6. Non-payment and pause', 'If a fee becomes due and remains unpaid, the Super Admin may pause the shop. While paused, no new participants, seats, or payments may be accepted and the owner may not create new pools or change existing pool settings. The owner may still access records, communicate with existing participants, and submit fee payment for verification.'],
  ['7. Existing participants remain protected', 'A pause does not cancel or postpone obligations already owed to existing participants. The owner remains responsible for scheduled draws, prize or cash-equivalent fulfillment, deliveries, participant updates, and complaint responses. Existing participants retain access to tickets, payment records, rules, announcements, pool status, and support.'],
  ['8. Participant acknowledgement', 'Before a participant makes their first payment to a shop, the participant must be able to read the platform-wide Independent Shop Rules and actively acknowledge them. The system must record the participant, shop, rules version, and acceptance time.'],
  ['9. Material rule updates', 'When the platform-wide rules materially change, affected participants must be notified and must review and accept the new version before making another payment to that shop. Previous acceptance records must be preserved.'],
  ['10. Shop owner agreement', 'The owner must accept the current Shop Owner Agreement before creating a shop. The accepted version and timestamp must be recorded. Material changes to the agreement require renewed acceptance as configured by the platform.'],
  ['11. Complaints and investigations', 'Participants may report suspected fraud, misleading information, payment problems, unfair draws, missing prizes, or breaches of shop rules. The intended process includes confidential reporting, evidence, tracking, investigation, appeals, and an auditable decision.'],
  ['12. Suspension and records', 'The Super Admin may suspend a shop where credible evidence indicates fraud, serious participant harm, or a major breach. Suspension reasons and decisions must be recorded. Participant and payment records must not be deleted or hidden as a consequence of suspension.']
];

export default function IndependentShopRules() {
  return (
    <>
      <Head><title>Independent Shop Rules | Abbaa Carraa Ethiopia</title><meta name="description" content="Rules and responsibilities for owners and participants of Independent Shops." /></Head>
      <main className="min-h-screen bg-slate-50 py-10">
        <div className="mx-auto max-w-4xl px-4">
          <div className="mb-4"><BackButton /></div>
          <article className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm md:p-10">
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">Independent Shops</p>
            <h1 className="mt-2 text-3xl font-bold text-slate-950 md:text-4xl">Independent Shop Rules</h1>
            <p className="mt-3 text-slate-600">Rules for independent shop owners and participants. These rules supplement the general platform terms.</p>
            <p className="mt-2 text-xs font-medium text-slate-500">Rules version: 2026-12-05-v1</p>
            <div className="mt-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
              <strong>Draft for review.</strong> This page reflects the agreed product policy. It must be reconciled with the implemented shop workflow and reviewed by qualified Ethiopian legal counsel before production publication.
            </div>
            <div className="mt-8 space-y-7">
              {rules.map(([title, body]) => <section id={title.startsWith('10.') ? 'shop-owner-agreement' : undefined} key={title}><h2 className="font-bold text-slate-900">{title}</h2><p className="mt-2 text-sm leading-7 text-slate-700">{body}</p></section>)}
            </div>
            <div className="mt-8 rounded-xl bg-slate-50 p-4 text-sm text-slate-700">
              Also read the <Link className="font-semibold text-emerald-700 underline" href="/trust-safety">Trust & Safety page</Link>, <Link className="font-semibold text-emerald-700 underline" href="/platform-fees">Platform Fees & Commission Policy</Link>, and <Link className="font-semibold text-emerald-700 underline" href="/terms">Terms & Conditions</Link>.
            </div>
          </article>
        </div>
      </main>
    </>
  );
}
