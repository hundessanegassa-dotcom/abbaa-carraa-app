import Head from 'next/head';
import Link from 'next/link';
import BackButton from '../components/BackButton';

export default function PlatformFees() {
  return (
    <>
      <Head><title>Platform Fees & Commission Policy | Abbaa Carraa Ethiopia</title><meta name="description" content="How platform fees and commissions are presented across Abbaa Carraa programs." /></Head>
      <main className="min-h-screen bg-slate-50 py-10">
        <div className="mx-auto max-w-4xl px-4">
          <div className="mb-4"><BackButton /></div>
          <article className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm md:p-10">
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">Transparent pricing</p>
            <h1 className="mt-2 text-3xl font-bold text-slate-950 md:text-4xl">Platform Fees & Commission Policy</h1>
            <p className="mt-3 text-slate-600">The applicable amount and total payable must be disclosed before a participant confirms payment.</p>
            <div className="mt-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
              <strong>Final platform fee policy · Version 2.0.</strong> The live Super Admin-approved configuration and the total shown at checkout determine the applicable amount. Platform fees and commissions are not taxes.
            </div>
            <div className="mt-8 space-y-8 text-sm leading-7 text-slate-700">
              <section>
                <h2 className="text-xl font-bold text-slate-900 mb-2">1. Regular Pools, City VIP, and Merkato VIP</h2>
                <p>The total commission rate is configurable by the Super Admin. There is no fixed 20% ceiling. The commission is added on top of the listed winner's prize and is not deducted from the winner's stated prize amount.</p>
                <p>The pool detail and checkout must disclose the listed prize, applicable commission, any creator or agent share where applicable, and the complete amount required. The actual rate and amount must come from the approved configuration and the calculation used by the platform; the page must not hardcode an outdated rate.</p>
              </section>
              <section>
                <h2 className="text-xl font-bold text-slate-900 mb-2">2. Independent Shops</h2>
                <p>The platform fee is fixed at 5% of the collection target approved by the Super Admin. The amount is locked when the shop is approved. The shop owner's separate customer commission or discount settings do not change the platform's 5% fee.</p>
                <div className="my-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
                  <p className="font-semibold text-emerald-950">Example</p>
                  <p className="mt-1">Approved collection target: ETB 5,000,000</p>
                  <p>Platform fee: 5% = ETB 250,000</p>
                  <p>The fee becomes due when verified collections reach the collection threshold configured by the Super Admin for that shop. The threshold is separate from the 5% fee amount.</p>
                </div>
                <p>The Super Admin must set and disclose the verified-collection threshold for each approved shop. If the threshold is not configured, the shop must not be treated as having a verified payment trigger. If a fee becomes due and remains unpaid, the Super Admin may pause new shop participation until it is paid and verified. Existing participant obligations continue.</p>
              </section>
              <section>
                <h2 className="text-xl font-bold text-slate-900 mb-2">3. Creator and agent commissions</h2>
                <p>Any creator, agent, vendor, or organization commission must follow the current Super Admin-approved program configuration and applicable written agreement. The platform must show the rate, calculation basis, eligible transactions, and payout status before the relevant party relies on it. This page does not create a commission entitlement that is not present in an approved agreement or ledger.</p>
              </section>
              <section>
                <h2 className="text-xl font-bold text-slate-900 mb-2">4. No hidden charges</h2>
                <p>Before payment, participants must see the contribution or seat amount, each applicable additional charge, and the total payable. Shop owners must see their approved target, locked platform fee, payment trigger, and outstanding balance.</p>
                <p>Platform fees and commissions are not to be described as taxes. Any legally required tax treatment must be separately determined and reviewed by qualified professionals.</p>
              </section>
              <section>
                <h2 className="text-xl font-bold text-slate-900 mb-2">5. Questions and related policies</h2>
                <p>Read the <Link className="font-semibold text-emerald-700 underline" href="/independent-shop-rules">Independent Shop Rules</Link> and <Link className="font-semibold text-emerald-700 underline" href="/trust-safety">Trust & Safety</Link> information. For support, visit <Link className="font-semibold text-emerald-700 underline" href="/contact">Contact Support</Link>.</p>
              </section>
            </div>
          </article>
        </div>
      </main>
    </>
  );
}
