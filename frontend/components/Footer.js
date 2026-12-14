import Link from 'next/link';

const linkClass = 'text-sm text-slate-300 transition hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-400';

function FooterLink({ href, children }) {
  return <li><Link href={href} className={linkClass}>{children}</Link></li>;
}

export default function Footer() {
  const currentYear = new Date().getFullYear();

  return (
    <footer className="border-t border-slate-800 bg-slate-950 text-white">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-10 sm:grid-cols-2 lg:grid-cols-5">
          <div className="lg:col-span-1">
            <Link href="/" className="inline-flex items-center gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-2xl shadow-lg">🎁</span>
              <span>
                <span className="block text-lg font-bold tracking-tight">PrizeHub Ethiopia</span>
                <span className="block text-xs text-slate-400">Abbaa Carraa Ethiopia</span>
              </span>
            </Link>
            <p className="mt-4 max-w-xs text-sm leading-6 text-slate-400">
              A nationwide platform for prize pools, community participation, and independent shops.
            </p>
          </div>

          <nav aria-label="Explore">
            <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-white">Explore</h2>
            <ul className="space-y-3">
              <FooterLink href="/listings">Regular Pools</FooterLink>
              <FooterLink href="/community">Community Forum</FooterLink>
              <FooterLink href="/cities">City VIP</FooterLink>
              <FooterLink href="/merkato-vip">Merkato VIP</FooterLink>
              <FooterLink href="/create-shop">Independent Shops</FooterLink>
              <FooterLink href="/winners">Winner History</FooterLink>
            </ul>
          </nav>

          <nav aria-label="Trust and safety">
            <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-white">Trust & Safety</h2>
            <ul className="space-y-3">
              <FooterLink href="/trust-safety">Trust & Safety</FooterLink>
              <FooterLink href="/contact?subject=Report%20a%20Problem#message-form">Report a Problem</FooterLink>
              <FooterLink href="/trust-safety#cash-equivalent">Cash Equivalent Information</FooterLink>
              <FooterLink href="/independent-shop-rules">Independent Shop Rules</FooterLink>
              <FooterLink href="/platform-fees">Platform Fees</FooterLink>
            </ul>
          </nav>

          <nav aria-label="Legal and support">
            <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-white">Legal & Support</h2>
            <ul className="space-y-3">
              <FooterLink href="/terms">Terms & Conditions</FooterLink>
              <FooterLink href="/privacy">Privacy Policy</FooterLink>
              <FooterLink href="/independent-shop-rules#shop-owner-agreement">Shop Owner Agreement</FooterLink>
              <FooterLink href="/faq">Frequently Asked Questions</FooterLink>
              <FooterLink href="/contact">Contact Support</FooterLink>
              <FooterLink href="/about">About Abbaa Carraa</FooterLink>
            </ul>
          </nav>

          <div>
            <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-white">Contact & Payments</h2>
            <div className="space-y-2 text-sm text-slate-300">
              <p>Phone: <a className={linkClass} href="tel:+251930330323">0930330323</a></p>
              <p>Phone: <a className={linkClass} href="tel:+251913277922">0913277922</a></p>
              <p className="break-all">Email: <a className={linkClass} href="mailto:hundessanegassa@gmail.com">hundessanegassa@gmail.com</a></p>
            </div>
            <div className="mt-5 border-t border-slate-800 pt-4">
              <h3 className="text-sm font-semibold text-white">Accepted Payments</h3>
              <ul className="mt-3 space-y-2 text-sm text-slate-300">
                <li className="flex items-center gap-2"><span aria-hidden="true">📱</span> Telebirr</li>
                <li className="flex items-center gap-2"><span aria-hidden="true">🏦</span> Bank Transfer</li>
              </ul>
              <p className="mt-3 text-xs leading-5 text-slate-500">For bank transfers, upload a payment screenshot for administrator verification. Payment is not confirmed until it is verified.</p>
            </div>
          </div>
        </div>

        <div className="mt-10 flex flex-col gap-3 border-t border-slate-800 pt-6 text-center sm:flex-row sm:items-center sm:justify-between sm:text-left">
          <p className="text-xs text-slate-500">© {currentYear} PrizeHub Ethiopia. All rights reserved.</p>
          <p className="text-xs text-slate-500">Serving participants and businesses across Ethiopia.</p>
        </div>
      </div>
    </footer>
  );
}
