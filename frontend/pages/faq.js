import Head from 'next/head';
import Link from 'next/link';
import BackButton from '../components/BackButton';
import { useState } from 'react';

const categories = [
  {
    title: 'Programs',
    questions: [
      ['What programs are available?', 'Abbaa Carraa has four program areas: Regular Pools, City VIP, Merkato VIP, and Independent Shops. Available offers, locations, prices, seat limits, winners, and schedules are shown on each approved listing.'],
      ['How do City VIP and Merkato VIP locations work?', 'City VIP locations and Merkato market areas are configured through the platform. The available city, market, and submarket options may change. Check the active listings for the current choices.'],
      ['Do I choose a tier before seats in Merkato VIP?', 'Yes. Select the available Merkato VIP tier first. After choosing the tier, continue to seat selection and payment.']
    ]
  },
  {
    title: 'Joining and payments',
    questions: [
      ['How do I join?', 'Create or sign in to your account, open an approved listing, read its rules and financial details, choose an available seat or participation option, and follow the payment instructions.'],
      ['Which payment methods are accepted?', 'The currently approved methods are Telebirr and bank transfer. For a bank transfer, upload a screenshot for administrator verification. A payment is not confirmed until it is verified.'],
      ['Are there extra fees?', 'Any applicable Platform Fee and the complete total payable must be shown before you confirm payment. See the Platform Fees policy.'],
      ['When can I download my ticket?', 'Ticket availability depends on the payment status and the rules of the selected program. A payment awaiting verification is not the same as an approved payment.']
    ]
  },
  {
    title: 'Winners and prizes',
    questions: [
      ['When is a draw held?', 'The draw date or schedule is shown on each approved pool or shop listing. Do not rely on a general schedule if the individual listing shows a different date.'],
      ['How are winners selected?', 'The listing must explain the authorized winner-selection method. Results and relevant audit records are retained. The platform does not claim blockchain verification unless that feature is actually implemented and independently verifiable.'],
      ['What if the physical prize is unavailable?', 'Where a cash equivalent is offered, the amount and fulfillment date are shown on the listing. For Independent Shops, the shop owner is responsible for the shop’s published prize or cash-equivalent commitment.']
    ]
  },
  {
    title: 'Independent Shops',
    questions: [
      ['Who operates an Independent Shop?', 'Each shop is operated by the owner or business identified on its shop page. Review the owner identity, verification status, contact channel, and shop-specific rules before joining.'],
      ['What is the Platform Fee for an independent shop or partner-created pool?', 'The Platform Fee is 5% of the approved collection target. The same amount is the verified-collection trigger. If the fee is unpaid when that collection level is reached, the pool or shop pauses and new participation is blocked until an administrator verifies payment.'],
      ['What happens if a shop is paused?', 'New participation and payments are blocked while the shop is paused. Existing participants retain access to their tickets and records, and the owner remains responsible for existing draw, prize, delivery, and communication obligations.'],
      ['Must I accept the shop rules?', 'Yes. Participants must read and acknowledge the platform-wide Independent Shop Rules before their first payment to a shop. Material rule updates require renewed acceptance before another payment.']
    ]
  },
  {
    title: 'Creators, fees and support',
    questions: [
      ['Can I create a pool or shop?', 'Users may apply for an eligible creator role. Applications and individual pools or shops are subject to Super Admin review and approval.'],
      ['How are Platform Fees and Agent Referral Earnings handled?', 'For platform-operated Regular Pools, City VIP, and Merkato VIP, the Super Admin sets the Platform Fee and it is shown before payment. Approved Agents may earn referral earnings on verified payments attributed to their referral links; these earnings come from the platform share and do not increase participant charges. Independently operated Agent, Vendor, Organization, and Shop pools use the separate 5% Platform Fee rule.'],
      ['How do I report a problem?', 'Use the Report a Problem link in the footer or contact support. The dedicated tracking, confidential-reporting, and appeal workflow is being finalized; do not send sensitive evidence through an unverified channel.'],
      ['Where can I read the rules?', 'See the Terms & Conditions, Privacy Policy, Trust & Safety, Independent Shop Rules, and Platform Fees policy linked in the footer.']
    ]
  }
];

export default function FAQ() {
  const [open, setOpen] = useState('0-0');
  return (
    <>
      <Head><title>Frequently Asked Questions | Abbaa Carraa Ethiopia</title></Head>
      <main className="min-h-screen bg-slate-50 py-10">
        <div className="mx-auto max-w-4xl px-4">
          <div className="mb-4"><BackButton /></div>
          <header className="mb-8 text-center">
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">Help centre</p>
            <h1 className="mt-2 text-3xl font-bold text-slate-950 md:text-4xl">Frequently Asked Questions</h1>
            <p className="mt-3 text-slate-600">Answers about programs, payments, prizes, independent shops, and support.</p>
          </header>
          <div className="space-y-6">
            {categories.map((category, categoryIndex) => (
              <section key={category.title} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h2 className="mb-4 text-lg font-bold text-slate-900">{category.title}</h2>
                <div className="divide-y divide-slate-100">
                  {category.questions.map(([question, answer], questionIndex) => {
                    const id = categoryIndex + '-' + questionIndex;
                    const expanded = open === id;
                    return (
                      <div key={id} className="py-3">
                        <button type="button" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : id)} className="flex w-full items-center justify-between gap-4 text-left font-semibold text-slate-800">
                          <span>{question}</span><span aria-hidden="true" className="text-emerald-700">{expanded ? '−' : '+'}</span>
                        </button>
                        {expanded && <p className="mt-3 whitespace-pre-line text-sm leading-7 text-slate-600">{answer}</p>}
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
          <p className="mt-8 text-center text-sm text-slate-600">Need more help? <Link className="font-semibold text-emerald-700 underline" href="/contact">Contact Support</Link>.</p>
        </div>
      </main>
    </>
  );
}
