import Head from 'next/head';
import Link from 'next/link';

export default function PaymentSuccess() {
  return (
    <>
      <Head><title>Payment Proof Review | Abbaa Carraa Ethiopia</title></Head>
      <main className="min-h-screen bg-slate-50 px-4 py-16">
        <section className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-amber-100 text-2xl">⏳</div>
          <h1 className="text-2xl font-extrabold text-slate-900">Payment verification is required</h1>
          <p className="mt-3 text-slate-600">
            Abbaa Carraa accepts Telebirr and bank transfer with a payment screenshot. A payment is not confirmed by this page or by an automatic gateway callback.
          </p>
          <p className="mt-3 text-sm text-slate-600">
            Your contribution remains pending until an administrator verifies the uploaded screenshot. A transaction reference is not required. Your ticket becomes available after verification.
          </p>
          <div className="mt-7 flex flex-wrap justify-center gap-3">
            <Link href="/dashboard" className="rounded-xl bg-emerald-700 px-5 py-3 font-semibold text-white hover:bg-emerald-800">Go to Dashboard</Link>
            <Link href="/listings" className="rounded-xl border border-slate-300 px-5 py-3 font-semibold text-slate-700 hover:bg-slate-50">Browse Pools</Link>
          </div>
        </section>
      </main>
    </>
  );
}
