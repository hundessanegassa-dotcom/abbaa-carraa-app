// pages/shops/[username].js
import { useState, useEffect } from 'react';
import { useRouter } from 'next/router';
import { supabase } from '../../lib/supabase';
import ChapaPayment from '../../components/ChapaPayment';
import Head from 'next/head';
import Link from 'next/link';
import { getShopByUsername, joinShop } from '../../lib/shop';
import toast from 'react-hot-toast';

export default function ShopPage() {
  const router = useRouter();
  const { username } = router.query;
  const [shop, setShop] = useState(null);
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState(null);
  const [isJoined, setIsJoined] = useState(false);
  const [showJoinModal, setShowJoinModal] = useState(false);
  const [showDrawModal, setShowDrawModal] = useState(false);
  const [seats, setSeats] = useState([]);
  const [selectedSeats, setSelectedSeats] = useState([]);
  const [feePaymentReference, setFeePaymentReference] = useState('');
  const [submittingFee, setSubmittingFee] = useState(false);

  useEffect(() => {
    if (username) {
      loadShop();
      getUser();
    }
  }, [username]);

  const getUser = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    setUser(user);
  };

  const loadShop = async () => {
    setLoading(true);
    const result = await getShopByUsername(username);
    if (result.success) {
      setShop(result.data);
      const { data: seatData, error: seatError } = await supabase.from('shop_seats').select('seat_number,status').eq('shop_id', result.data.id).order('seat_number', { ascending: true });
      if (seatError) console.error('Shop seat inventory could not be loaded:', seatError);
      setSeats(seatData || []);
      // Check if user is joined
      if (user) {
        checkJoinStatus(result.data.id);
      }
    } else {
      toast.error('Shop not found');
      router.push('/');
    }
    setLoading(false);
  };

  const checkJoinStatus = async (shopId) => {
    const { data } = await supabase
      .from('shop_participants')
      .select('id')
      .eq('shop_id', shopId)
      .eq('user_id', user.id)
      .maybeSingle();
    setIsJoined(!!data);
  };

  const handleJoinShop = async () => {
    if (!user) {
      localStorage.setItem('redirect_after_login', `/shops/${username}`);
      router.push('/login');
      return;
    }

    const result = await joinShop(shop.id, user.id);
    if (result.success) {
      setIsJoined(true);
      toast.success('Successfully joined the shop!');
    } else {
      toast.error(result.error || 'Failed to join shop');
    }
  };

  const submitShopFeeReference = async () => {
    if (!shop?.id || !feePaymentReference.trim()) return;
    setSubmittingFee(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error('Sign in again to submit payment');
      const response = await fetch('/api/shops/fee-payment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
        body: JSON.stringify({ shopId: shop.id, paymentReference: feePaymentReference.trim() })
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || 'Could not submit payment reference');
      toast.success('Payment reference submitted. Sales remain paused until an admin verifies payment.');
      setFeePaymentReference('');
    } catch (error) {
      toast.error(error.message || 'Payment reference submission failed');
    } finally {
      setSubmittingFee(false);
    }
  };

  const toggleSeat = seatNumber => {
    setSelectedSeats(prev => prev.includes(seatNumber)
      ? prev.filter(number => number !== seatNumber)
      : [...prev, seatNumber].sort((a, b) => a - b));
  };

  const handleBuyTicket = () => {
    if (!user) {
      localStorage.setItem('redirect_after_login', `/shops/${username}`);
      router.push('/login');
      return;
    }
    setShowDrawModal(true);
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-green-600"></div>
      </div>
    );
  }

  if (!shop) return null;

  return (
    <>
      <Head>
        <title>{shop.shop_name} - Abbaa Carraa Shop</title>
      </Head>

      <div className="min-h-screen bg-gray-50 py-8">
        <div className="container mx-auto px-4 max-w-4xl">
          {/* Shop Header */}
          <div className="bg-white rounded-2xl shadow-xl overflow-hidden">
            {shop.banner_url ? (
              <img src={shop.banner_url} alt={shop.shop_name + ' offer banner'} className="w-full aspect-[16/5] object-cover" />
            ) : (
              <div className="bg-gradient-to-r from-green-600 to-teal-600 h-32"></div>
            )}
            <div className="relative px-6 pb-6">
              <div className="flex items-end -mt-16 gap-4">
                <div className="w-24 h-24 rounded-full bg-white border-4 border-white shadow-xl flex items-center justify-center text-4xl overflow-hidden">
                  {shop.shop_image_url ? (
                    <img src={shop.shop_image_url} alt={shop.shop_name} className="w-full h-full object-cover" />
                  ) : (
                    '🏪'
                  )}
                </div>
                <div className="flex-1">
                  <h1 className="text-2xl font-bold text-gray-800">{shop.shop_name}</h1>
                  <p className="text-gray-500">@{shop.shop_username}</p>
                </div>
                <button
                  onClick={isJoined ? undefined : handleJoinShop}
                  disabled={isJoined}
                  className={`px-6 py-2 rounded-full font-semibold transition ${
                    isJoined 
                      ? 'bg-gray-200 text-gray-600 cursor-default' 
                      : 'bg-green-600 hover:bg-green-700 text-white'
                  }`}
                >
                  {isJoined ? 'Joined ✓' : 'Join Shop'}
                </button>
              </div>

              <div className="mt-4 grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="bg-gray-50 rounded-xl p-3 text-center">
                  <p className="text-2xl font-bold text-green-600">{shop.total_participants}</p>
                  <p className="text-xs text-gray-500">Participants</p>
                </div>
                <div className="bg-gray-50 rounded-xl p-3 text-center">
                  <p className="text-2xl font-bold text-yellow-600">{shop.total_winners}</p>
                  <p className="text-xs text-gray-500">Winners</p>
                </div>
                <div className="bg-gray-50 rounded-xl p-3 text-center">
                  <p className="text-2xl font-bold text-purple-600">⭐ {shop.rating || 0}</p>
                  <p className="text-xs text-gray-500">Rating</p>
                </div>
                <div className="bg-gray-50 rounded-xl p-3 text-center">
                  <p className="text-2xl font-bold text-blue-600">{shop.city}</p>
                  <p className="text-xs text-gray-500">Location</p>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                <div className="rounded-lg bg-gray-50 p-3">
                  <p className="text-gray-500">Offer type</p>
                  <p className="font-semibold">{shop.offer_type === 'city_vip' ? 'City VIP' : shop.offer_type === 'merkato_vip' ? 'Merkato VIP' : 'Regular seats'}</p>
                </div>
                <div className="rounded-lg bg-gray-50 p-3">
                  <p className="text-gray-500">Contribution per seat</p>
                  <p className="font-semibold">ETB {Number(shop.contribution_amount || 0).toLocaleString()}</p>
                </div>
                <div className="rounded-lg bg-gray-50 p-3">
                  <p className="text-gray-500">Total seats / winners</p>
                  <p className="font-semibold">{shop.total_seats || 0} seats • {shop.number_of_winners || 1} winner(s)</p>
                </div>
                <div className="rounded-lg bg-gray-50 p-3">
                  <p className="text-gray-500">Cash equivalent</p>
                  <p className="font-semibold">ETB {Number(shop.cash_equivalent_value || shop.prize_value || 0).toLocaleString()}</p>
                  <p className="text-xs text-gray-500">Fulfillment date: {shop.prize_fulfillment_date ? new Date(shop.prize_fulfillment_date).toLocaleDateString() : 'Not published'}</p>
                </div>
              </div>
              {shop.offers_paused && (
                <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
                  <p className="font-bold">New seat sales are paused</p>
                  <p>The shop's platform fee is due. Existing records and support remain accessible.</p>
                  {user?.id === shop.owner_id && (
                    <div className="mt-3 space-y-2">
                      <p className="font-semibold">Fee due: ETB {Number(shop.platform_fee_amount || 0).toLocaleString()}</p>
                      <label className="block text-xs font-medium">Payment reference</label>
                      <input value={feePaymentReference} onChange={e => setFeePaymentReference(e.target.value)} className="w-full rounded-lg border px-3 py-2 text-sm" placeholder="Enter your bank / transfer reference" />
                      <button type="button" onClick={submitShopFeeReference} disabled={submittingFee || feePaymentReference.trim().length < 3} className="rounded-lg bg-amber-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                        {submittingFee ? 'Submitting…' : 'Submit payment reference for verification'}
                      </button>
                      <p className="text-xs">Your payment is not considered complete until Platform Admin verifies it. You can still view records and contact support while sales are paused.</p>
                    </div>
                  )}
                </div>
              )}
              <div className="mt-4 pt-4 border-t">
                <p className="text-sm text-gray-600">{shop.description}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <span className="bg-green-100 text-green-700 text-xs px-2 py-1 rounded-full">
                    🏆 {shop.prize_type} Prize
                  </span>
                  <span className="bg-blue-100 text-blue-700 text-xs px-2 py-1 rounded-full">
                    ETB {shop.prize_value.toLocaleString()}
                  </span>
                  <span className="bg-gray-100 text-gray-600 text-xs px-2 py-1 rounded-full">
                    {shop.category || 'General'}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Complete seat inventory: every numbered seat remains visible */}
          <div className="mt-6 bg-white rounded-2xl shadow p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <h2 className="text-lg font-bold text-gray-900">Offer Seat Inventory</h2>
              <p className="text-sm text-gray-500">{seats.length} total seats</p>
            </div>
            <div className="flex flex-wrap gap-3 text-xs text-gray-600 mb-3">
              <span>🟩 Available</span>
              <span>🟨 Reserved / pending</span>
              <span>⬛ Paid / taken</span>
            </div>
            {seats.length ? (
              <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(38px, 1fr))' }}>
                {seats.map(seat => {
                  const taken = seat.status === 'taken';
                  const pending = seat.status === 'reserved' || seat.status === 'pending_payment';
                  const selected = selectedSeats.includes(seat.seat_number);
                  return (
                    <button type="button" key={seat.seat_number} onClick={() => !taken && !pending && toggleSeat(seat.seat_number)} disabled={taken || pending || shop.offers_paused} title={'Seat ' + seat.seat_number + ': ' + seat.status} className={`rounded-md border px-1 py-2 text-center text-xs font-semibold ${selected ? 'bg-blue-700 text-white border-blue-700' : taken ? 'bg-gray-800 text-white border-gray-800' : pending ? 'bg-amber-100 text-amber-900 border-amber-300' : 'bg-green-50 text-green-800 border-green-200'} disabled:cursor-not-allowed`}>
                      {seat.seat_number}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-sm text-gray-500">Seat inventory will appear here after the shop migration is installed and seats are initialized.</p>
            )}
          </div>

          {/* Actions */}
          <div className="mt-6 grid grid-cols-2 gap-4">
              <button
                onClick={handleBuyTicket}
                disabled={shop.offers_paused}
                className="bg-gradient-to-r from-green-600 to-teal-600 text-white py-4 rounded-xl font-semibold hover:shadow-lg transition disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {shop.offers_paused ? '⏸️ Sales Paused' : '🎟️ Buy Ticket'}
              </button>
              <button
                onClick={() => navigator.share?.({ title: shop.shop_name, url: window.location.href })}
                className="bg-gray-600 text-white py-4 rounded-xl font-semibold hover:shadow-lg transition"
              >
                📤 Share Shop
              </button>
            </div>
          {showDrawModal && (
            <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
              <div className="bg-white rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6">
                <div className="flex justify-between items-center mb-4">
                  <h2 className="text-xl font-bold">Select your seats</h2>
                  <button type="button" onClick={() => setShowDrawModal(false)} className="text-gray-500 text-2xl">×</button>
                </div>
                <p className="text-sm text-gray-600 mb-3">Choose available seat numbers. Reserved and paid seats cannot be selected.</p>
                <div className="flex flex-wrap gap-3 text-xs mb-3"><span>🟩 Available</span><span>🟦 Selected</span><span>🟨 Reserved</span><span>⬛ Paid</span></div>
                <div className="grid gap-2 max-h-64 overflow-y-auto" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(38px, 1fr))' }}>
                  {seats.map(seat => {
                    const taken = seat.status === 'taken';
                    const pending = seat.status === 'reserved' || seat.status === 'pending_payment';
                    const selected = selectedSeats.includes(seat.seat_number);
                    return <button key={seat.seat_number} type="button" disabled={taken || pending || shop.offers_paused} onClick={() => toggleSeat(seat.seat_number)} className={`rounded border py-2 text-xs font-semibold ${selected ? 'bg-blue-700 text-white' : taken ? 'bg-gray-800 text-white' : pending ? 'bg-amber-100 text-amber-900' : 'bg-green-50 text-green-800'}`}>{seat.seat_number}</button>;
                  })}
                </div>
                <div className="mt-4 border-t pt-4">
                  <p className="font-semibold">{selectedSeats.length} seat(s) selected • ETB {(selectedSeats.length * Number(shop.contribution_amount || 0)).toLocaleString()}</p>
                  <div className="mt-3">
                    {selectedSeats.length > 0 && <ChapaPayment shopId={shop.id} amount={selectedSeats.length * Number(shop.contribution_amount || 0)} seatNumbers={selectedSeats} />}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
