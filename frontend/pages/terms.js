import Head from 'next/head';
import Link from 'next/link';
import BackButton from '../components/BackButton';

const Section = ({ title, children }) => (
  <section>
    <h2 className="mb-3 text-xl font-bold text-slate-900">{title}</h2>
    <div className="space-y-3 text-sm leading-7 text-slate-700">{children}</div>
  </section>
);

export default function Terms() {
  return (
    <>
      <Head><title>Terms & Conditions | Abbaa Carraa Ethiopia</title><meta name="description" content="Terms and conditions for Abbaa Carraa Ethiopia programs and independent shops." /></Head>
      <main className="min-h-screen bg-slate-50 py-10">
        <div className="mx-auto max-w-4xl px-4">
          <div className="mb-4"><BackButton /></div>
          <article className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm md:p-10">
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">Platform terms</p>
            <h1 className="mt-2 text-3xl font-bold text-slate-950 md:text-4xl">Terms & Conditions</h1>
            <p className="mt-2 text-sm text-slate-500">Final platform terms · Version 2.0</p>
            <div className="mt-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
              <strong>Published platform terms.</strong> These terms apply together with the program-specific rules and payment details shown before a participant joins. Nothing in these terms limits a right or protection that cannot lawfully be limited under applicable Ethiopian law.
            </div>
            <div className="mt-8 space-y-8">
              <Section title="1. Scope and acceptance">
                <p>These terms are intended to govern use of Abbaa Carraa Ethiopia and its four program areas: Regular Pools, City VIP, Merkato VIP, and Independent Shops. Additional program-specific or shop-specific rules may apply and must be shown before participation.</p>
                <p>Users should review the applicable terms before registering, creating a pool or shop, selecting seats, or making a payment.</p>
              </Section>
              <Section title="2. Accounts and eligibility">
                <p>Users must provide accurate account and contact information, protect their login credentials, and promptly correct information that becomes inaccurate. Eligibility requirements, including any age or identity requirements, must be displayed in the applicable registration and program flow and are subject to legal review.</p>
                <p>Abbaa Carraa may investigate suspected duplicate, fraudulent, abusive, or unauthorized accounts while preserving legitimate participant records and access.</p>
              </Section>
              <Section title="3. Programs and operator responsibility">
                <p>Regular Pools, City VIP, and Merkato VIP are subject to the platform's published program rules and Super Admin approval. Pool creators and partners may operate only within their approved permissions. Each pool must be approved before it becomes visible to participants.</p>
                <p>Independent Shops are operated by the owner or business identified on the shop page. The owner is responsible for the accuracy of shop-specific information and for fulfilling the shop's published prize, draw, and cash-equivalent commitments. The platform remains responsible for its own systems, payment-verification workflow, records, and oversight duties.</p>
              </Section>
              <Section title="4. Pool and shop information">
                <p>Before payment, the relevant page must disclose the contribution amount, seat or participation limit, listed prize, cash-equivalent amount where offered, number of winners, draw date or schedule, winner-selection method, fulfillment date, operator identity, and applicable fees. Material changes after verified payments begin require authorized review, a documented reason, and participant protection.</p>
                <p>For Independent Shops, the platform-wide rules and shop-specific rules must be available before a participant joins.</p>
              </Section>
              <Section title="5. Payments and verification">
                <p>The currently approved payment methods are Telebirr and bank transfer. For bank transfers, users submit a payment screenshot for administrator verification. A submitted screenshot is not proof that the platform has verified the payment. Participation and ticket status must reflect the actual verification state.</p>
                <p>Other payment methods must not be presented as accepted unless formally enabled, tested, and approved.</p>
              </Section>
              <Section title="6. Platform Fees and Agent Referral Earnings">
                <p>For platform-operated Regular Pools, City VIP, and Merkato VIP, the Super Admin configures the applicable Platform Fee. It is added on top of the listed winner's prize, not deducted from that prize. The exact rate, amount, calculation basis, and total payable must be displayed before payment. Eligible Agent Referral Earnings on these pools are paid from the platform's share and do not increase the participant's charge.</p>
                <p>Independent Shops and independently operated pools created by approved Agents, Vendors, or Organizations have a Platform Fee equal to 5% of the approved collection target. The fee amount is also the verified-collection trigger: it becomes due when verified collections reach that same amount. If unpaid, the pool or shop pauses and new participation is blocked until payment is submitted and verified by an administrator. The fee is separate from the winner's prize and is not deducted from it. These creators use their own approved payment accounts. This is a Platform Fee, not a tax.</p>
                <p>See the <Link className="font-semibold text-emerald-700 underline" href="/platform-fees">Platform Fee Policy</Link>.</p>
              </Section>
              <Section title="7. Draws, winners, and prize fulfillment">
                <p>Each pool or shop must disclose its winner-selection method and draw schedule. Draws must be carried out through the authorized platform workflow and supported by retained records. Public result information must not expose private participant or payment details.</p>
                <p>Any cash-equivalent commitment must state the amount and fulfillment date. The operator responsible for the prize must meet the published obligation. Independent Shop commitments remain the responsibility of the identified shop owner, subject to applicable platform duties and law.</p>
              </Section>
              <Section title="8. Complaints, appeals, and suspension">
                <p>Users should have a way to report misleading information, payment-verification problems, suspected fraud, unfair draws, undelivered prizes, or breaches of rules. The planned complaint workflow includes tracking references, evidence, confidential reports, investigation, updates, appeals, and audit history.</p>
                <p>The Super Admin may apply proportionate temporary restrictions when necessary to protect participants or records. Suspension must not erase existing participant records or cancel obligations owed to existing participants.</p>
              </Section>
              <Section title="9. Changes to these terms">
                <p>Material changes should normally be announced at least seven days before taking effect. Urgent security, fraud-prevention, or legally required changes may take effect sooner with a documented reason. Where renewed acceptance is required, the platform must record the version accepted and the acceptance time.</p>
              </Section>
              <Section title="10. Support and applicable law">
                <p>For assistance, visit <Link className="font-semibold text-emerald-700 underline" href="/contact">Contact Support</Link>. These are the platform operator’s published terms and remain subject to applicable Ethiopian law and any mandatory statutory rights.</p>
              </Section>
            </div>
          </article>
        </div>
      </main>
    </>
  );
}
