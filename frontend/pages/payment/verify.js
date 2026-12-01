import Head from 'next/head';
import Link from 'next/link';

export default function PaymentVerify() {
  return (
    <>
      <Head><title>Payment methods | Abbaa Carraa</title></Head>
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
        <div className="max-w-lg w-full bg-white rounded-2xl shadow-lg p-8 text-center">
          <div className="text-5xl mb-4">🏦</div>
          <h1 className="text-2xl font-bold mb-3">Manual payment verification</h1>
          <p className="text-gray-600 mb-5">
            Chapa payments are currently disabled. Abbaa Carraa accepts bank transfer and TeleBirr.
            Complete your payment and upload a screenshot from the relevant program checkout.
            A transaction reference is not required.
          </p>
          <Link href="/dashboard" className="inline-block bg-gray-800 text-white px-6 py-3 rounded-lg font-semibold">
            Return to dashboard
          </Link>
        </div>
      </div>
    </>
  );
}
