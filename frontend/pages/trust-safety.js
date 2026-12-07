import Head from 'next/head';
import Link from 'next/link';
import BackButton from '../components/BackButton';

const Section = ({ title, children, id }) => (
  <section id={id} className="scroll-mt-24">
    <h2 className="text-xl font-bold text-slate-900 mb-3">{title}</h2>
    <div className="space-y-3 text-sm leading-7 text-slate-700">{children}</div>
  </section>
);

export default function TrustSafety() {
  return (
    <>
      <Head><title>Trust & Safety | Abbaa Carraa Ethiopia</title><meta name="description" content="Participant rights, payment transparency, independent shop responsibilities, and complaint handling." /></Head>
      <main className="min-h-screen bg-slate-50 py-10">
        <div className="mx-auto max-w-4xl px-4">
          <div className="mb-4"><BackButton /></div>
          <article className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm md:p-10">
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">Participant information</p>
            <h1 className="mt-2 text-3xl font-bold text-slate-950 md:text-4xl">Trust & Safety</h1>
            <p className="mt-3 text-slate-600">How Abbaa Carraa explains program operators, payment verification, winner selection, participant records, and complaints.</p>
            <div className="mt-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
              <strong>Final Trust & Safety policy · Version 2.0.</strong> This page describes the platform's operating controls and participant protections. It applies together with the published Terms & Conditions and does not limit mandatory rights under applicable Ethiopian law.
            </div>
            <div className="mt-8 space-y-8">
              <Section title="1. Four programs, clear operator identity">
                <p>Abbaa Carraa brings four program areas together: Regular Pools, City VIP, Merkato VIP, and Independent Shops. Each listing must identify the program, its operator, the location where relevant, the contribution amount, seat or participation limit, prize and cash-equivalent value, number of winners, draw date, and fulfillment terms.</p>
                <p>Regular Pools, City VIP, and Merkato VIP operate under the platform's program rules and Super Admin oversight. Independent Shops are operated by the identified shop owner. The responsible operator must be clear before a participant joins.</p>
              </Section>
              <Section title="2. Participant information before payment">
                <p>Before confirming payment, participants should be able to review the total amount payable, any applicable additional charge, the prize description and cash equivalent, draw arrangements, fulfillment date, and the rules that apply to that specific pool or shop. No fee should be hidden or introduced unexpectedly at checkout.</p>
                <p>Independent Shop pages should also show the verified owner or business name, verification status, approved contact channel, shop-specific rules, and a clear explanation that the shop is independently operated.</p>
              </Section>
              <Section title="3. Accepted payment methods">
                <p>The currently approved payment methods are Telebirr and bank transfer. For bank transfers, the participant submits a payment screenshot for administrator verification. A submitted screenshot is not itself confirmation that payment has been verified. Participants should retain their ticket and payment records.</p>
                <p>Other payment methods must not be displayed as accepted unless the platform has formally enabled and tested them.</p>
              </Section>
              <Section id="cash-equivalent" title="4. Winner selection and prize fulfillment">
                <p>Each pool or shop listing must disclose its winner-selection method and scheduled draw. Draws must be performed through the authorized workflow, with the result and relevant audit record retained. Public results may identify the winning ticket or seat and fulfillment status, but must not expose private participant or payment information.</p>
                <p>Where a cash equivalent is offered, its amount and fulfillment date must be displayed before payment. The operator responsible for the prize must meet the published obligation.</p>
              </Section>
              <Section title="5. Independent Shop responsibilities">
                <p>An Independent Shop owner is responsible for the accuracy of the shop's offer, published rules, payment instructions, draw commitments, and prize or cash-equivalent fulfillment. The platform's review and oversight do not automatically make the platform the guarantor of every independent owner's promise.</p>
                <p>Abbaa Carraa remains responsible for its own platform functions, including the security and operation of its systems, the payment-verification workflow it provides, records under its control, and the oversight actions it undertakes.</p>
                <p>Read the <Link className="font-semibold text-emerald-700 underline" href="/independent-shop-rules">Independent Shop Rules</Link> before joining an independent shop.</p>
              </Section>
              <Section title="6. Complaints, confidential reports, and appeals">
                <p>Participants must have a clear route to report misleading listings, payment-verification problems, suspicious activity, unfair draws, undelivered prizes, cash-equivalent disputes, or breaches of published rules. The intended complaint process includes a unique tracking reference, evidence submission, status updates, investigation history, confidential reporting, and an appeal or reopening process.</p>
                <p>Confidential complainant identity must be restricted to authorized investigators and access must be logged. A reported shop owner or creator must not automatically receive the complainant's identity.</p>
                <p>Emergency restrictions may be applied when necessary to protect participants or records. Existing participants must retain access to their tickets, payment history, pool or shop information, and complaint updates.</p>
              </Section>
              <Section title="7. Shop and pool suspension">
                <p>The Super Admin may temporarily suspend a pool, creator, or shop when there is a credible concern about fraud, serious participant harm, or a major breach of approved rules. The reason, evidence, actions, review, and reinstatement decision must be recorded.</p>
                <p>Suspension must not erase participant records or cancel obligations already owed to existing participants. New participation may be blocked while existing participants retain access to their records and support.</p>
              </Section>
              <Section title="8. Privacy and personal information">
                <p>Participant identity, contact details, payment evidence, and complaint evidence should be collected only for clear purposes, protected against unauthorized access, and retained only as long as required. See the <Link className="font-semibold text-emerald-700 underline" href="/privacy">Privacy Policy</Link>.</p>
              </Section>
              <Section title="9. Contact and further rules">
                <p>For general support, visit <Link className="font-semibold text-emerald-700 underline" href="/contact">Contact Support</Link>. For the platform's fees, see the <Link className="font-semibold text-emerald-700 underline" href="/platform-fees">Platform Fees & Commission Policy</Link>. For general contractual terms, see <Link className="font-semibold text-emerald-700 underline" href="/terms">Terms & Conditions</Link>.</p>
              </Section>
            </div>
          </article>
        </div>
      </main>
    </>
  );
}
