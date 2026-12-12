import Head from 'next/head';
import Link from 'next/link';
import BackButton from '../components/BackButton';

export default function PlatformFees() {
  return (
    <>
      <Head>
        <title>Platform Fees | Abbaa Carraa Ethiopia</title>
        <meta name="description" content="How Platform Fees and Agent Referral Earnings work across Abbaa Carraa Ethiopia." />
      </Head>
      <main className="min-h-screen bg-slate-50 py-10">
        <div className="mx-auto max-w-4xl px-4">
          <div className="mb-4"><BackButton /></div>
          <article className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm md:p-10">
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">Transparent pricing</p>
            <h1 className="mt-2 text-3xl font-bold text-slate-950 md:text-4xl">Platform Fee Policy</h1>
            <p className="mt-3 text-slate-600">Every applicable Platform Fee and the complete amount payable must be shown before a participant confirms payment.</p>
            <div className="mt-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
              <strong>Important:</strong> Platform Fees are service charges, not taxes. The applicable rate, amount, operator, payment destination, and payment trigger must be disclosed before participation.
            </div>
            <div className="mt-8 space-y-8 text-sm leading-7 text-slate-700">
              <section>
                <h2 className="mb-2 text-xl font-bold text-slate-900">1. Platform-operated Regular Pools, City VIP, and Merkato VIP</h2>
                <p>The Super Admin configures the Platform Fee for each platform-operated program. The approved rate and calculated amount are displayed in the pool details and before checkout. This Platform Fee is added on top of the advertised winner prize; it is not deducted from the winner's stated prize.</p>
                <p>Participant payments for platform-operated pools are made to Abbaa Carraa Ethiopia's official payment accounts shown in the approved payment instructions.</p>
                <p>Approved Agents may receive Agent Referral Earnings for eligible, verified participant payments attributed to their valid referral links. The Agent's individually approved rate and agreement govern eligibility. Agent Referral Earnings are paid from the platform's share of the Platform Fee; they are not added to the participant's payment and do not reduce the advertised winner prize.</p>
              </section>
              <section>
                <h2 className="mb-2 text-xl font-bold text-slate-900">2. Independently operated pools and Independent Shops</h2>
                <p>This rule applies when an approved Agent, Vendor, or Organization operates its own pool, and when an approved owner operates an Independent Shop. The operator receives collections through its own payment account that has been reviewed and approved by Abbaa Carraa Ethiopia.</p>
                <p>The Platform Fee is fixed at <strong>5% of the approved total collection target</strong>. The fee amount is also the collection trigger. It becomes due when verified participant collections reach the same ETB amount as the Platform Fee.</p>
                <div className="my-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
                  <p className="font-semibold text-emerald-950">Example</p>
                  <p className="mt-1">Approved collection target: ETB 1,000,000</p>
                  <p>Platform Fee: 5% = ETB 50,000</p>
                  <p>Payment trigger: ETB 50,000 in verified collections</p>
                  <p className="mt-1">The fee is calculated from the approved target—not from the amount collected at the time the trigger is reached.</p>
                </div>
                <p>When verified collections reach the trigger, the operator must pay the due Platform Fee using an approved payment method and submit payment proof. An administrator must verify the payment. If the fee remains unpaid or unverified, the pool or shop is paused and new participation or reservations are blocked. It resumes only after the payment is verified.</p>
                <p>The Platform Fee is separate from the prize and must not be deducted from the winner's advertised prize. Existing participant records and obligations must be preserved during a pause.</p>
              </section>
              <section>
                <h2 className="mb-2 text-xl font-bold text-slate-900">3. Agent Referral Earnings are separate</h2>
                <p>Agent Referral Earnings are not a second Platform Fee and are not an extra participant charge. They apply only to eligible, verified payments attributed to an approved Agent on platform-operated pools, at the individual rate approved by the Super Admin and recorded in the Agent agreement.</p>
                <p>An Agent does not earn referral payouts from the Platform Fee charged on that Agent's own independently operated pool. The independent operator's obligation is the 5% Platform Fee described above.</p>
              </section>
              <section>
                <h2 className="mb-2 text-xl font-bold text-slate-900">4. Disclosure, payment verification, and records</h2>
                <p>Before payment, participants must see the contribution or seat amount, each applicable Platform Fee, and the total payable. Independent operators must see their approved collection target, 5% Platform Fee, matching collection trigger, payment destination, and outstanding balance.</p>
                <p>Only Telebirr and bank transfer are currently approved. A submitted screenshot is a payment claim, not confirmation: the payment remains unverified until an administrator approves it. Financial terms and historical ledger entries must be retained; changing a future fee setting must not rewrite existing approved pool terms or paid records.</p>
              </section>
              <section>
                <h2 className="mb-2 text-xl font-bold text-slate-900">5. Agreements and related policies</h2>
                <p>Independent operators must receive and accept the applicable partner or shop agreement before creating or operating a pool or shop. The agreement records the operator's responsibilities, approved payment account, 5% Platform Fee, matching payment trigger, pause rule, and verification process.</p>
                <p>Read the <Link className="font-semibold text-emerald-700 underline" href="/terms">Terms & Conditions</Link>, <Link className="font-semibold text-emerald-700 underline" href="/independent-shop-rules">Independent Shop Rules</Link>, and <Link className="font-semibold text-emerald-700 underline" href="/trust-safety">Trust & Safety</Link> information. For support, visit <Link className="font-semibold text-emerald-700 underline" href="/contact">Contact Support</Link>.</p>
              </section>
            </div>
          </article>
        </div>
      </main>
    </>
  );
}
