import { useRouter } from 'next/router';

export default function BackButton({ fallbackHref = '/' }) {
  const router = useRouter();

  const handleClick = () => {
    const sameSiteReferrer = typeof document !== 'undefined' && document.referrer.startsWith(window.location.origin);
    if (sameSiteReferrer && window.history.length > 1) {
      router.back();
      return;
    }
    router.replace(fallbackHref);
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-label="Go back"
      className="text-gray-600 hover:text-gray-900 transition-colors inline-flex items-center gap-2 text-sm font-semibold bg-white px-4 py-2.5 rounded-xl shadow-sm hover:shadow-md border border-gray-200"
    >
      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
      </svg>
      <span>Back</span>
    </button>
  );
}
