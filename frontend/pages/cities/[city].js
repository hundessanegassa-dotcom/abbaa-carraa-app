import { useEffect } from 'react';
import { useRouter } from 'next/router';
import Head from 'next/head';

export default function CityVipRedirect() {
  const router = useRouter();

  useEffect(() => {
    if (!router.isReady || !router.query.city) return;
    const cityId = String(router.query.city).toLowerCase();
    router.replace(`/cities/seat?city=${encodeURIComponent(cityId)}&type=daily`);
  }, [router.isReady, router.query.city]);

  return (
    <>
      <Head>
        <title>City VIP | Abbaa Carraa</title>
        <meta name="robots" content="noindex" />
      </Head>
      <main className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="text-center p-8">
          <div className="mx-auto mb-4 h-10 w-10 animate-spin rounded-full border-4 border-slate-200 border-t-blue-600" />
          <p className="text-slate-700 font-semibold">Opening City VIP pools...</p>
        </div>
      </main>
    </>
  );
}
