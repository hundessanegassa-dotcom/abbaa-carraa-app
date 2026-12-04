import { useEffect } from 'react';
import { useRouter } from 'next/router';
import Head from 'next/head';

const legacyTierMap = {
  silver: 'daily',
  gold: 'daily',
  platinum: 'weekly',
  diamond: 'weekly',
  royal: 'monthly'
};

export default function MerkatoVipRedirect() {
  const router = useRouter();

  useEffect(() => {
    if (!router.isReady) return;
    const requested = String(router.query.type || router.query.tier || '').toLowerCase();
    // If the visitor explicitly selected a legacy tier, preserve its mapped
    // period. Otherwise show the tier chooser; never silently default to Daily.
    if (requested && ['daily', 'weekly', 'monthly'].includes(requested)) {
      router.replace(`/merkato-seat?type=${requested}`);
      return;
    }
    if (requested && legacyTierMap[requested]) {
      router.replace(`/merkato-seat?type=${legacyTierMap[requested]}`);
      return;
    }
    router.replace('/merkato-seat');
  }, [router.isReady, router.query.type, router.query.tier]);

  return (
    <>
      <Head>
        <title>Merkato VIP | Abbaa Carraa</title>
        <meta name="robots" content="noindex" />
      </Head>
      <main className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="text-center p-8">
          <div className="mx-auto mb-4 h-10 w-10 animate-spin rounded-full border-4 border-slate-200 border-t-blue-600" />
          <p className="text-slate-700 font-semibold">Opening Merkato VIP...</p>
        </div>
      </main>
    </>
  );
}
