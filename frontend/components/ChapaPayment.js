import { useState } from 'react';
import { supabase } from '../lib/supabase';
import toast from 'react-hot-toast';

export default function ChapaPayment({ amount, poolId, shopId, poolName, seatNumbers = [], onSuccess }) {
  const [loading, setLoading] = useState(false);

  const handlePayment = async () => {
    if (loading) return;
    setLoading(true);
    try {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session?.user) {
        toast.error('Please sign in to continue');
        window.location.href = '/login';
        return;
      }

      const profileResponse = await fetch('/api/profile/payment-details', {
        headers: { Authorization: 'Bearer ' + session.access_token }
      });
      const profile = await profileResponse.json();
      if (!profileResponse.ok) throw new Error(profile.error || 'Could not load your payment details');
      if (!profile?.phone) {
        toast.error('Add your phone number to your profile before paying');
        setLoading(false);
        return;
      }

      const nameParts = String(profile.full_name || 'PrizeHub Participant').trim().split(/\s+/);
      const response = await fetch('/api/chapa/initialize', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + session.access_token
        },
        body: JSON.stringify({
          poolId,
          shopId,
          first_name: nameParts[0] || 'Participant',
          last_name: nameParts.slice(1).join(' '),
          phone_number: profile.phone,
          seatNumbers
        })
      });
      const result = await response.json();
      if (!response.ok || !result.success || !result.checkout_url) {
        throw new Error(result.error || 'Payment could not be initialized');
      }
      // The server derives the actual amount from the published pool configuration.
      window.location.assign(result.checkout_url);
    } catch (error) {
      console.error('Payment initialization failed:', error);
      toast.error(error.message || 'Payment initialization failed');
      setLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-gray-200 bg-gray-50 p-4 text-center">
        <p className="text-sm text-gray-600">Published contribution per seat</p>
        <p className="mt-1 text-3xl font-bold text-green-700">ETB {Number(amount || 0).toLocaleString()}</p>
        <p className="mt-2 text-xs text-gray-500">Final amount is confirmed by the server from the selected pool. Chapa will show the available payment methods at checkout.</p>
      </div>
      <button
        type="button"
        onClick={handlePayment}
        disabled={loading || (!poolId && !shopId)}
        className="w-full rounded-xl bg-gradient-to-r from-green-600 to-teal-600 py-3 font-semibold text-white transition hover:shadow-lg disabled:cursor-not-allowed disabled:opacity-50"
      >
        {loading ? 'Connecting to Chapa…' : 'Continue to secure payment'}
      </button>
      <p className="text-center text-xs text-gray-500">Your participation ticket is issued only after Chapa confirms payment.</p>
    </div>
  );
}
