import Head from 'next/head';
import Link from 'next/link';
import BackButton from '../components/BackButton';

const programs = [
  { title: 'Regular Pools', icon: '🎁', description: 'Approved prize pools with listing-specific contribution amounts, seat limits, winner details, draw schedules, and fulfillment terms.', href: '/listings' },
  { title: 'City VIP', icon: '🏙️', description: 'City-based participation configured by the platform, with current locations and offers shown in the active listings.', href: '/cities' },
  { title: 'Merkato VIP', icon: '🏪', description: 'Market-based participation with platform-configured areas and tiers. Participants choose a tier before selecting seats.', href: '/merkato-vip' },
  { title: 'Independent Shops', icon: '🛍️', description: 'Independent shop owners can apply to operate their own shop under platform rules, approval, and oversight.', href: '/create-shop' }
];

export default function About() {
  return (
    <>
      <Head><title>About Abbaa Carraa Ethiopia</title><meta name="description" content="Learn about Abbaa Carraa Ethiopia and its four program areas." /></Head>
      <main className="min-h-screen bg-slate-50">
        <section className="bg-gradient-to-r from-slate-950 via-emerald-950 to-teal-900 py-16 text-white">
          <div className="mx-auto max-w-6xl px-4">
            <div className="mb-5"><BackButton /></div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald-200">PrizeHub Ethiopia</p>
            <h1 className="mt-3 text-4xl font-bold md:text-5xl">About Abbaa Carraa Ethiopia</h1>
            <p className="mt-5 max-w-3xl text-lg leading-8 text-slate-200">A platform bringing approved prize pools, city and market programs, and independently operated shops into one digital experience for participants and businesses across Ethiopia.</p>
          </div>
        </section>
        <section className="mx-auto max-w-6xl px-4 py-12">
          <div className="max-w-3xl">
            <h2 className="text-2xl font-bold text-slate-950">What is Abbaa Carraa?</h2>
            <p className="mt-4 leading-8 text-slate-700">Abbaa Carraa Ethiopia is designed to help participants discover offers, review the terms and payment details, choose available seats or participation options, submit payment evidence where required, and follow draw and prize information. The platform also provides workflows for approved creators, agents, vendors, organizations, and independent shop owners.</p>
          </div>
          <div className="mt-10 grid gap-5 sm:grid-cols-2">
            {programs.map(program => (
              <article key={program.title} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <div className="text-3xl">{program.icon}</div>
                <h3 className="mt-3 text-xl font-bold text-slate-950">{program.title}</h3>
                <p className="mt-2 text-sm leading-7 text-slate-600">{program.description}</p>
                <Link href={program.href} className="mt-4 inline-block text-sm font-semibold text-emerald-700 underline">Explore {program.title}</Link>
              </article>
            ))}
          </div>
          <div className="mt-10 grid gap-6 md:grid-cols-2">
            <article className="rounded-2xl border border-slate-200 bg-white p-6">
              <h2 className="text-xl font-bold text-slate-950">Transparent participation</h2>
              <p className="mt-3 text-sm leading-7 text-slate-600">Each approved listing should explain the operator, contribution amount, prize and cash equivalent where offered, seat limit, winners, draw schedule, fulfillment terms, and all applicable charges before payment.</p>
              <Link href="/trust-safety" className="mt-4 inline-block text-sm font-semibold text-emerald-700 underline">Read Trust & Safety</Link>
            </article>
            <article className="rounded-2xl border border-slate-200 bg-white p-6">
              <h2 className="text-xl font-bold text-slate-950">Independent Shops</h2>
              <p className="mt-3 text-sm leading-7 text-slate-600">Independent Shops are operated by their identified owners. Participants should review owner information and shop-specific rules. The owner remains responsible for the shop's published prize and fulfillment obligations.</p>
              <Link href="/independent-shop-rules" className="mt-4 inline-block text-sm font-semibold text-emerald-700 underline">Read Independent Shop Rules</Link>
            </article>
          </div>
          <div className="mt-10 rounded-2xl border border-slate-200 bg-white p-6">
            <h2 className="text-xl font-bold text-slate-950">Contact and support</h2>
            <p className="mt-2 text-sm leading-7 text-slate-600">For questions about an offer, payment, account, or shop, contact the support team. Use the rules shown on the specific listing as the controlling program details.</p>
            <Link href="/contact" className="mt-4 inline-block rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white">Contact Support</Link>
          </div>
        </section>
      </main>
    </>
  );
}
