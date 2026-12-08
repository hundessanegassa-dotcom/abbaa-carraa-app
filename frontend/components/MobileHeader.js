import { useState } from 'react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import MobileMenuSheet from './MobileMenuSheet';

export default function MobileHeader({ title, showBackButton = true, fallbackHref = '/dashboard' }) {
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);

  const handleBack = () => {
    const sameSiteReferrer = typeof document !== 'undefined' && document.referrer.startsWith(window.location.origin);
    if (sameSiteReferrer && window.history.length > 1) {
      router.back();
      return;
    }
    router.replace(fallbackHref);
  };

  return (
    <>
      <header className="sticky top-0 z-40 bg-white border-b border-gray-200 px-3 py-2 flex items-center justify-between gap-2 shadow-sm">
        <div className="flex min-w-0 items-center gap-2">
          {showBackButton ? (
            <button type="button" onClick={handleBack} className="h-10 w-10 flex-shrink-0 flex items-center justify-center rounded-full hover:bg-gray-100 active:bg-gray-200" aria-label="Go back">
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
              </svg>
            </button>
          ) : <span className="w-10 flex-shrink-0" />}
          <Link href="/" className="flex min-w-0 items-center gap-1">
            <span className="text-2xl">🎁</span>
            <span className="font-bold text-base text-green-700 truncate">PrizeHub Ethiopia</span>
          </Link>
        </div>
        <div className="min-w-0 flex-1 text-center text-sm font-semibold text-gray-800 truncate px-1">{title}</div>
        <button type="button" onClick={() => setMenuOpen(true)} aria-label="Open main menu" aria-expanded={menuOpen} className="h-10 w-10 flex-shrink-0 flex items-center justify-center rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50">
          <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>
      </header>
      <MobileMenuSheet isOpen={menuOpen} onClose={() => setMenuOpen(false)} />
    </>
  );
}
