import Link from 'next/link';
import { useEffect, useState } from 'react';

const AD_SLIDES = [
  { id: 1, image: '/images/ads/regular-pools-photo.webp', title: 'Prizes That Bring Big Dreams Closer', desc: 'Explore approved regular pools, review the published prize and contribution, and follow the verified payment process.', promo: 'Regular Pools', href: '/listings', cta: 'Explore Regular Pools', tone: 'emerald' },
  { id: 2, image: '/images/ads/merkato-vip-photo.webp', title: 'Discover Merkato VIP', desc: 'Choose your Daily, Weekly, or Monthly tier first. Then review the pool details before selecting your seats.', promo: 'Merkato VIP', href: '/merkato-seat', cta: 'Choose a Merkato Tier', tone: 'amber' },
  { id: 3, image: '/images/ads/city-vip-photo.webp', title: 'City VIP Across Ethiopia', desc: 'Explore city-based participation and the available prize tiers in participating Ethiopian cities.', promo: 'City VIP', href: '/cities', cta: 'Explore City VIP', tone: 'blue' },
  { id: 4, image: '/images/ads/partner-program-photo.webp', title: 'Grow With the Partner Program', desc: 'Apply as an Agent, Vendor, or Organization. Roles, responsibilities, and commissions follow approved agreements.', promo: 'Partner Program', href: '/become-agent', cta: 'Become a Partner', tone: 'violet' },
  { id: 5, image: '/images/ads/independent-shops-photo.webp', title: 'Open Your Independent Shop', desc: 'Create your shop, accept the shop-owner agreement, and submit your offers for Super Admin approval.', promo: 'Independent Shops', href: '/create-shop', cta: 'Create Your Shop', tone: 'rose' },
  { id: 6, image: '/images/ads/account-access-photo.webp', title: 'Simple, Secure Account Access', desc: 'Sign in using the supported Google or Telegram options and choose the workspace you need.', promo: 'Account Access', href: '/login', cta: 'Sign In or Register', tone: 'sky' },
  { id: 7, image: '/images/ads/payments-photo.webp', title: 'Payments With Proof Verification', desc: 'Pay using Telebirr or bank transfer and upload a screenshot. Contributions count only after administrator verification.', promo: 'Payment Verification', href: '/listings', cta: 'View Available Pools', tone: 'teal' },
  { id: 8, image: '/images/ads/organizations-photo.webp', title: 'Pools for Organizations', desc: 'Approved organizations can coordinate participation for their members under the agreed program rules.', promo: 'Organizations', href: '/become-organization', cta: 'Apply as an Organizer', tone: 'orange' },
  { id: 9, image: '/images/ads/trust-safety-photo.webp', title: 'Clear Rules and Participant Protection', desc: 'Review prize details, payment status, draw rules, and support channels before participating.', promo: 'Trust & Safety', href: '/trust-safety', cta: 'Read Trust & Safety', tone: 'red' },
  { id: 10, image: '/images/ads/tickets-photo.webp', title: 'Your Seats and Tickets in One Place', desc: 'Review your selected seats, verified contributions, and downloadable tickets from your account.', promo: 'Digital Tickets', href: '/tickets', cta: 'View My Tickets', tone: 'cyan' }
];

const TONES = {
  emerald: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  amber: 'border-amber-200 bg-amber-50 text-amber-800',
  blue: 'border-blue-200 bg-blue-50 text-blue-800',
  violet: 'border-violet-200 bg-violet-50 text-violet-800',
  rose: 'border-rose-200 bg-rose-50 text-rose-800',
  sky: 'border-sky-200 bg-sky-50 text-sky-800',
  teal: 'border-teal-200 bg-teal-50 text-teal-800',
  orange: 'border-orange-200 bg-orange-50 text-orange-800',
  red: 'border-red-200 bg-red-50 text-red-800',
  cyan: 'border-cyan-200 bg-cyan-50 text-cyan-800'
};

export default function AdvertisingBanner() {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return undefined;
    const interval = setInterval(() => setCurrentIndex(index => (index + 1) % AD_SLIDES.length), 6500);
    return () => clearInterval(interval);
  }, [paused]);

  const slide = AD_SLIDES[currentIndex];

  return (
    <section className="mx-auto my-8 w-full max-w-7xl px-3 sm:my-10 sm:px-4" aria-label="Explore Abbaa Carraa programs">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-slate-500">Explore the platform</p>
          <h2 className="mt-1 text-lg font-extrabold text-slate-900">Opportunities across Ethiopia</h2>
        </div>
        <span className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-slate-600">10 featured highlights</span>
      </div>
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lg sm:rounded-3xl" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
        <div className="grid grid-cols-1 items-stretch md:grid-cols-[minmax(0,0.78fr)_minmax(0,1.22fr)]">
          <div className="relative flex min-h-0 items-center justify-center overflow-hidden bg-white p-2 sm:p-4 md:min-h-[390px]">
            <img
              src={slide.image}
              alt={slide.promo + ' photographic advertisement'}
              loading={currentIndex === 0 ? 'eager' : 'lazy'}
              decoding="async"
              width="720"
              height="990"
              sizes="(max-width: 767px) 100vw, 40vw"
              className="block h-auto max-h-[440px] w-auto max-w-full rounded-xl object-contain md:max-h-[480px]"
            />
            <span className="absolute bottom-5 left-5 rounded-full border border-white/70 bg-slate-950/80 px-3 py-1.5 text-xs font-bold text-white shadow backdrop-blur">{slide.promo}</span>
          </div>
          <div className="flex min-w-0 flex-col justify-between p-5 sm:p-8 md:p-9">
            <div>
              <div className={`inline-flex rounded-full border px-3 py-1 text-[11px] font-bold uppercase tracking-wider ${TONES[slide.tone]}`}>{slide.promo}</div>
              <h3 className="mt-4 text-2xl font-extrabold tracking-tight text-slate-950 sm:text-3xl">{slide.title}</h3>
              <p className="mt-3 max-w-xl text-sm leading-6 text-slate-600 sm:text-base">{slide.desc}</p>
            </div>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <Link href={slide.href} className="inline-flex items-center justify-center rounded-xl bg-emerald-700 px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-800">{slide.cta} <span aria-hidden="true" className="ml-2">→</span></Link>
              <Link href="/contact" className="inline-flex items-center justify-center rounded-xl border border-slate-300 px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50">Contact Support</Link>
            </div>
          </div>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-center gap-2" aria-label="Choose featured highlight">
        {AD_SLIDES.map((item, index) => (
          <button key={item.id} type="button" onClick={() => setCurrentIndex(index)} aria-label={`Show ${item.promo}`} aria-current={currentIndex === index ? 'true' : undefined} className={`h-2.5 rounded-full transition-all ${currentIndex === index ? 'w-8 bg-emerald-700' : 'w-2.5 bg-slate-300 hover:bg-slate-400'}`} />
        ))}
      </div>
    </section>
  );
}
