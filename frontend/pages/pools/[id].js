// pages/pools/[id].js - COMPLETE WITH UNIFIED SEAT SELECTOR
import { useRouter } from 'next/router';
import { useEffect, useState, useRef } from 'react';
import { supabase } from '../../lib/supabase';
import Head from 'next/head';
import Link from 'next/link';
import toast from 'react-hot-toast';
import TicketImage from '../../components/TicketImage';
import SeatSelector from '../../components/SeatSelector';

export default function PoolDetails() {
  const router = useRouter();
  const { id } = router.query;
  const isMounted = useRef(true);
  const [pool, setPool] = useState(null);
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState(null);
  const [showSeatSelector, setShowSeatSelector] = useState(false);
  const [showPayment, setShowPayment] = useState(false);
  const [showTicket, setShowTicket] = useState(false);
  const [selectedSeats, setSelectedSeats] = useState([]);
  const [participantId, setParticipantId] = useState(null);
  const [reservedAmount, setReservedAmount] = useState(0);
  const [participantData, setParticipantData] = useState(null);
  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState('telebirr');
  const [availableSeatsCount, setAvailableSeatsCount] = useState(0);
  const [language, setLanguage] = useState('en');
  
  // Ticket verification states
  const [ticketVerified, setTicketVerified] = useState(false);
  const [checkingVerification, setCheckingVerification] = useState(false);
  const [paymentSubmitted, setPaymentSubmitted] = useState(false);
  const autoSeatStarted = useRef(false);

  // Load language preference
  useEffect(() => {
    localStorage.setItem('appLanguage', 'en');
    setLanguage('en');
  }, []);

  // Use saved financial snapshots. Legacy pools without a required_collection
  // snapshot show their configured seat capacity, never a guessed 20% uplift.
  const winnerPrize = Number(pool?.target_amount || 0);
  const entryFee = Number(pool?.entry_fee || pool?.ticket_price || 0);
  const savedRequiredCollection = Number(pool?.required_collection || 0);
  const totalSeats = Number(pool?.total_seats || (savedRequiredCollection > 0 && entryFee > 0 ? Math.ceil(savedRequiredCollection / entryFee) : 0));
  const configuredSeatCapacity = totalSeats * entryFee;
  const hasRequiredCollectionSnapshot = savedRequiredCollection > 0;
  const totalCollection = hasRequiredCollectionSnapshot ? savedRequiredCollection : configuredSeatCapacity;
  const savedCommissionRate = Number(pool?.admin_commission_rate || 0);
  const savedCommissionAmount = Number(pool?.gross_commission_amount || 0);
  const savedCharityAmount = Number(pool?.charity_amount || 0);
  const currentAmount = Number(pool?.current_amount || 0);
  const progress = totalCollection > 0 ? (currentAmount / totalCollection) * 100 : 0;

  useEffect(() => {
    if (id) {
      fetchPool();
      getCurrentUser();
    }
  }, [id]);

  useEffect(() => {
    if (!id && !loading && router.isReady) {
      toast.error('No pool selected');
      router.push('/listings');
    }
  }, [id, loading, router.isReady]);

  useEffect(() => {
    return () => {
      isMounted.current = false;
    };
  }, []);

  // Check ticket verification status periodically
  useEffect(() => {
    if (participantId && paymentSubmitted) {
      checkVerificationStatus();
      const interval = setInterval(checkVerificationStatus, 30000);
      return () => clearInterval(interval);
    }
  }, [participantId, paymentSubmitted]);

  async function getCurrentUser() {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (isMounted.current) setUser(user);
    } catch (error) {
      console.error('Error getting user:', error);
    }
  }

  async function fetchPool() {
    if (!id) {
      setLoading(false);
      return;
    }

    try {
      const { data: poolData, error: poolError } = await supabase
        .from('pools')
        .select('*')
        .eq('id', id)
        .maybeSingle();

      if (poolError) throw poolError;
      if (!poolData) {
        if (isMounted.current) {
          setPool(null);
          setAvailableSeatsCount(0);
        }
        return;
      }

      const configuredSeats = Number(
        poolData.total_seats || (
          Number(poolData.required_collection || 0) > 0 && Number(poolData.entry_fee || poolData.ticket_price || 0) > 0
            ? Math.ceil(Number(poolData.required_collection) / Number(poolData.entry_fee || poolData.ticket_price))
            : 0
        )
      );

      if (isMounted.current) {
        setPool(poolData);
        setAvailableSeatsCount(configuredSeats);
      }

      // Seat inventory may not have been initialized yet. In that case,
      // retain the configured capacity; the authenticated reserve endpoint
      // initializes and validates the inventory before any seat is reserved.
      const { data: seats, error: seatsError } = await supabase
        .from('pool_seat_inventory')
        .select('seat_number,status')
        .eq('pool_id', poolData.id);

      if (!seatsError && Array.isArray(seats) && seats.length > 0 && isMounted.current) {
        const taken = seats.filter(seat => ['taken', 'reserved', 'pending_verification'].includes(seat.status)).length;
        setAvailableSeatsCount(Math.max(0, configuredSeats - taken));
      }
    } catch (error) {
      console.error('Error loading pool:', error);
      if (isMounted.current) {
        setPool(null);
        setAvailableSeatsCount(0);
        toast.error('We could not load this pool. Please refresh and try again.');
      }
    } finally {
      if (isMounted.current) setLoading(false);
    }
  }

  const checkVerificationStatus = async () => {
    if (!participantId || !user?.id || checkingVerification) return;
    setCheckingVerification(true);
    try {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session?.access_token) throw new Error('Please sign in again');
      const response = await fetch(`/api/payments/manual/submit?programType=regular&participantId=${encodeURIComponent(participantId)}`, {
        headers: { Authorization: 'Bearer ' + session.access_token }
      });
      const result = await response.json();
      if (!response.ok || !result.participant) throw new Error(result.error || 'Could not refresh payment status');
      const participant = result.participant;
      if (isMounted.current) setParticipantData(participant);
      if (participant.payment_status === 'verified' && isMounted.current) {
        setTicketVerified(true);
        toast.success(language === 'am'
          ? 'ቲኬትዎ ተረጋግጧል! የተረጋገጠ ቲኬትዎን ያውርዱ'
          : 'Your payment is verified. Your PNG ticket is ready');
      }
    } catch (error) {
      console.error('Error checking verification:', error);
    } finally {
      if (isMounted.current) setCheckingVerification(false);
    }
  };

  const handleJoinNow = async () => {
    if (!user) {
      const redirectUrl = `/pools/${id}?selectSeat=1`;
      localStorage.setItem('abbaa_redirect_after_login', redirectUrl);
      localStorage.setItem('pendingRole', 'individual');
      sessionStorage.setItem('redirectAfterLogin', redirectUrl);
      sessionStorage.setItem('pendingRole', 'individual');
      toast.loading('Please login to join this pool...');
      router.push(`/login?redirect=${encodeURIComponent(redirectUrl)}`);
      return;
    }
    try {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session?.access_token) throw new Error('Please sign in again');
      const response = await fetch('/api/pools/ensure-regular-seats', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + session.access_token
        },
        body: JSON.stringify({ poolId: pool.id })
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || 'Pool seat inventory is unavailable');
      setShowSeatSelector(true);
    } catch (error) {
      console.error('Pool seat inventory load failed:', error);
      toast.error(error.message || 'Could not load pool seats');
    }
  };

  // Resume the seat-selection step after a user returns from login.
  useEffect(() => {
    if (!router.isReady || !id || !pool || !user || router.query.selectSeat !== '1' || autoSeatStarted.current) return;
    autoSeatStarted.current = true;
    router.replace(`/pools/${id}`, undefined, { shallow: true });
    (async () => {
      try {
        const { data: { session }, error: sessionError } = await supabase.auth.getSession();
        if (sessionError || !session?.access_token) throw new Error('Please sign in again');
        const response = await fetch('/api/pools/ensure-regular-seats', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
          body: JSON.stringify({ poolId: pool.id })
        });
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.error || 'Pool seat inventory is unavailable');
        if (isMounted.current) setShowSeatSelector(true);
      } catch (error) {
        console.error('Automatic seat selection after login failed:', error);
        if (isMounted.current) toast.error(error.message || 'Could not load pool seats');
      }
    })();
  }, [router.isReady, router.query.selectSeat, id, pool, user]);

  const handleSeatsSelected = async ({ seats }) => {
    if (!Array.isArray(seats) || seats.length < 1) {
      toast.error('Please select at least one seat');
      return;
    }
    setLoading(true);
    try {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session?.access_token) throw new Error('Please sign in again');
      const response = await fetch('/api/pools/reserve-seats', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + session.access_token
        },
        body: JSON.stringify({ poolId: pool.id, seatNumbers: seats })
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || 'Could not reserve selected seats');
      setParticipantId(result.participant_id);
      setReservedAmount(Number(result.amount));
      setSelectedSeats(result.seat_numbers || seats);
      setShowSeatSelector(false);
      setShowPayment(true);
      setPaymentMethod('telebirr');
      toast.success('Seats reserved. Please transfer the exact amount and upload your proof.');
    } catch (error) {
      console.error('Seat reservation failed:', error);
      toast.error(error.message || 'Failed to reserve seats');
    } finally {
      setLoading(false);
    }
  };

  const compressImage = (file) => new Promise((resolve) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target.result;
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width, height = img.height;
        const maxSize = 1024;
        if (width > height) {
          if (width > maxSize) {
            height = (height * maxSize) / width;
            width = maxSize;
          }
        } else {
          if (height > maxSize) {
            width = (width * maxSize) / height;
            height = maxSize;
          }
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob((blob) => {
          resolve(new File([blob], file.name.replace(/\.[^/.]+$/, '.jpg'), { type: 'image/jpeg' }));
        }, 'image/jpeg', 0.7);
      };
    };
  });

  const handlePaymentSubmit = async () => {
    if (!selectedFile) { 
      toast.error('Please upload payment screenshot'); 
      return; 
    }
    
    setIsSubmitting(true);
    const loadingToast = toast.loading('Uploading payment screenshot...');
    
    try {
      const compressedFile = await compressImage(selectedFile);
      const fileName = `${user.id}/${Date.now()}_regular_${pool.id}.jpg`;
      
      const { error: uploadError } = await supabase.storage
        .from('payment-proofs')
        .upload(fileName, compressedFile, {
          cacheControl: '3600',
          upsert: false,
          contentType: 'image/jpeg'
        });
      
      if (uploadError) throw new Error(`Upload failed: ${uploadError.message}`);
      
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session?.access_token) throw new Error('Please sign in again');
      const response = await fetch('/api/payments/manual/submit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + session.access_token
        },
        body: JSON.stringify({
          programType: 'regular',
          participantId,
          paymentMethod: paymentMethod === 'cbe' ? 'bank_transfer' : 'telebirr',
          proofPath: fileName
        })
      });
      const result = await response.json();
      if (!response.ok || !result.success || !result.participant) {
        throw new Error(result.error || 'Payment proof could not be submitted');
      }
      const updatedParticipant = result.participant;
      setParticipantData(updatedParticipant);
      setShowPayment(false);
      setShowTicket(true);

      setPaymentSubmitted(true);
      setShowPayment(false);
      setShowTicket(true);
      
      toast.success('Payment submitted. Your official ticket will be available after verification', { id: loadingToast });
      
    } catch (error) {
      console.error('Payment submission error:', error);
      toast.error(error.message || 'Failed to submit payment. Please try again.', { id: loadingToast });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCloseTicket = () => {
    setShowTicket(false);
    router.push('/dashboard');
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-green-600 mx-auto"></div>
          <p className="mt-4 text-gray-500">Loading pool details...</p>
        </div>
      </div>
    );
  }

  if (!pool) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center max-w-md bg-white rounded-2xl shadow-xl p-8">
          <div className="text-6xl mb-4">🔍</div>
          <h1 className="text-2xl font-bold text-gray-800">Pool Not Found</h1>
          <p className="text-gray-500 mt-2">The pool you're looking for may have been removed or doesn't exist.</p>
          <Link href="/listings" className="inline-block mt-6 bg-green-600 hover:bg-green-700 text-white px-6 py-2 rounded-lg font-semibold transition">
            Browse All Pools →
          </Link>
        </div>
      </div>
    );
  }

  return (
    <>
      <Head><title>{pool.prize_name} - Abbaa Carraa</title></Head>
      <div className="min-h-screen bg-gray-50 py-8 pb-32">
        <div className="container mx-auto px-4 max-w-7xl">
          <button onClick={() => router.back()} className="text-gray-600 hover:text-gray-800 mb-4 inline-flex items-center gap-1">← Back to listings</button>
          
          <div className="bg-white rounded-2xl shadow-xl overflow-hidden mb-6">
            <div className="w-full h-64 md:h-80 bg-gray-200 relative">
              {pool.image_url ? (
                <img src={pool.image_url} alt={pool.prize_name} className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-gray-700 to-gray-900 flex items-center justify-center">
                  <span className="text-6xl">🎁</span>
                </div>
              )}
              {pool.status === 'active' && <span className="absolute top-4 left-4 bg-green-600 text-white px-3 py-1 rounded-full text-sm">🔴 Active</span>}
              {pool.is_featured && <span className="absolute top-4 right-4 bg-yellow-500 text-white px-3 py-1 rounded-full text-sm">⭐ Featured</span>}
            </div>

            <div className="p-6">
              <div className="flex justify-between items-start flex-wrap gap-4 mb-4">
                <div>
                  <h1 className="text-2xl md:text-3xl font-bold text-gray-800">{pool.prize_name}</h1>
                  <p className="text-gray-500 mt-1">{pool.description || 'Join this amazing pool for a chance to win big!'}</p>
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
                <div className="bg-green-50 rounded-xl p-3 text-center"><p className="text-gray-500 text-xs">🏆 Winner Gets</p><p className="text-lg font-bold text-green-600">ETB {winnerPrize.toLocaleString()}</p></div>
                <div className="bg-blue-50 rounded-xl p-3 text-center"><p className="text-gray-500 text-xs">🎫 Entry Fee</p><p className="text-lg font-bold text-blue-600">ETB {entryFee.toLocaleString()}</p></div>
                <div className="bg-purple-50 rounded-xl p-3 text-center"><p className="text-gray-500 text-xs">💺 Total Seats</p><p className="text-lg font-bold text-purple-600">{totalSeats.toLocaleString()}</p></div>
                <div className="bg-orange-50 rounded-xl p-3 text-center"><p className="text-gray-500 text-xs">📊 Available Seats</p><p className="text-lg font-bold text-orange-600">{Math.max(0, availableSeatsCount).toLocaleString()}</p></div>
              </div>

              <div className="mb-6">
                <div className="flex justify-between text-sm text-gray-600 mb-1"><span>Pool Progress</span><span>{Math.min(Math.round(progress), 100)}%</span></div>
                <div className="w-full bg-gray-200 rounded-full h-3"><div className="bg-green-600 h-3 rounded-full transition-all duration-300" style={{ width: `${Math.min(progress, 100)}%` }} /></div>
                <div className="flex justify-between text-xs text-gray-400 mt-1"><span>ETB {currentAmount.toLocaleString()} raised</span><span>Target: ETB {totalCollection.toLocaleString()}</span></div>
              </div>

              <div className="bg-gradient-to-r from-gray-50 to-gray-100 rounded-lg p-4 mb-6">
                <div className="flex justify-between items-center mb-2"><span className="text-gray-600 text-sm">💰 {hasRequiredCollectionSnapshot ? 'Required collection (saved pool terms):' : 'Configured seat capacity (legacy pool):'}</span><span className="font-bold text-gray-800">{totalCollection > 0 ? `ETB ${totalCollection.toLocaleString()}` : 'Not recorded'}</span></div>
                <div className="flex justify-between items-center mb-2"><span className="text-gray-600 text-sm">👑 Pool commission {savedCommissionRate > 0 ? `(saved rate: ${savedCommissionRate}% of prize)` : '(snapshot not recorded)'}:</span><span className="font-bold text-orange-600">{savedCommissionAmount > 0 ? `ETB ${savedCommissionAmount.toLocaleString()}` : 'Amount not recorded'}</span></div>
                <div className="flex justify-between items-center mb-2"><span className="text-gray-600 text-sm">💚 Separate charity allocation:</span><span className="font-bold text-emerald-700">{savedCharityAmount > 0 ? `ETB ${savedCharityAmount.toLocaleString()}` : 'Not recorded for this pool'}</span></div>
                <div className="flex justify-between items-center"><span className="text-gray-600 text-sm">🎯 Winner receives:</span><span className="font-bold text-green-600">ETB {winnerPrize.toLocaleString()}</span></div>
                {!hasRequiredCollectionSnapshot && <p className="mt-3 text-xs text-amber-700">This older pool has no saved required-collection or charity amount. The figure above is only its configured seat capacity; no missing financial terms have been reconstructed.</p>}
              </div>

              {pool.status === 'active' && !showSeatSelector && !showPayment && !showTicket && (
                <button onClick={handleJoinNow} disabled={availableSeatsCount === 0} className="w-full bg-green-600 hover:bg-green-700 text-white py-4 rounded-xl font-semibold text-lg transition disabled:opacity-50">
                  {availableSeatsCount === 0 ? 'No Seats Available' : `🎯 Select Seat & Join Pool (ETB ${entryFee.toLocaleString()} per seat)`}
                </button>
              )}
            </div>
          </div>

          {/* Unified Seat Selector */}
          {showSeatSelector && (
            <SeatSelector
              isOpen={showSeatSelector}
              onClose={() => setShowSeatSelector(false)}
              poolId={pool.id}
              entryFee={entryFee}
              totalSeats={totalSeats}
              programType="regular"
              language={language}
              onSeatsSelected={handleSeatsSelected}
              onCancel={() => setShowSeatSelector(false)}
            />
          )}

          {/* Payment Modal */}
          {showPayment && (
            <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
              <div className="bg-white rounded-2xl shadow-xl max-w-md w-full max-h-[90vh] overflow-y-auto">
                <div className="sticky top-0 bg-white border-b p-5 flex justify-between items-center">
                  <h2 className="text-xl font-bold">Complete Payment</h2>
                  <button onClick={() => { setShowPayment(false); setParticipantId(null); }} className="text-gray-500 hover:text-gray-700 text-2xl">×</button>
                </div>
                <div className="p-6">
                  <div className="bg-gray-50 rounded-lg p-4 mb-4 text-center">
                    <p className="text-sm text-gray-600">Pool: {pool.prize_name}</p>
                    <p className="text-sm text-gray-600">Seats: {selectedSeats.join(', ')}</p>
                    <p className="text-xl font-bold text-green-600 mt-2">ETB {reservedAmount.toLocaleString()}</p>
                  </div>
                  
                  <p className="text-sm text-gray-600 mb-2">Please send payment to:</p>
                  <div className="bg-blue-50 rounded-lg p-3 mb-4">
                    <p className="font-semibold">📱 TeleBirr: 0913277922</p>
                    <p className="font-semibold mt-2">🏦 CBE Bank: 1000601091686</p>
                    <p className="text-sm text-gray-600 mt-2">Account Name: NEGASSA HUNDESSA DUGA</p>
                  </div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Payment method</label>
                  <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} className="w-full border rounded-lg px-3 py-2 mb-3">
                    <option value="telebirr">TeleBirr</option>
                    <option value="cbe">CBE Bank Transfer</option>
                  </select>
                  <div className="border-2 border-dashed rounded-lg p-4 text-center mb-4 hover:border-green-500 transition">
                    <input 
                      type="file" 
                      accept="image/*" 
                      className="hidden" 
                      id="paymentFile" 
                      onChange={(e) => {
                        const file = e.target.files[0];
                        if (file) { 
                          setSelectedFile(file); 
                          setPreviewUrl(URL.createObjectURL(file)); 
                        }
                      }} 
                    />
                    <label htmlFor="paymentFile" className="cursor-pointer block">
                      {previewUrl ? (
                        <div>
                          <img src={previewUrl} className="max-h-32 mx-auto mb-2 rounded" />
                          <p className="text-green-600 text-sm">✓ Payment screenshot selected</p>
                        </div>
                      ) : (
                        <div>
                          <svg className="w-12 h-12 mx-auto text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                          </svg>
                          <p className="text-gray-500 mt-2">Click to upload payment screenshot</p>
                          <p className="text-xs text-gray-400">JPEG, PNG (Max 5MB) - Auto-compressed</p>
                        </div>
                      )}
                    </label>
                  </div>
                  
                  <button 
                    onClick={handlePaymentSubmit} 
                    disabled={isSubmitting || !selectedFile} 
                    className="w-full bg-green-600 text-white py-3 rounded-lg font-semibold hover:bg-green-700 transition disabled:opacity-50"
                  >
                    {isSubmitting ? 'Processing...' : 'Submit Payment & Get Ticket'}
                  </button>
                </div>
              </div>
            </div>
          )}
          
          {/* Ticket Display */}
          {showTicket && participantData && (
            <div className="fixed inset-0 bg-black/75 flex items-center justify-center z-50 p-4 overflow-y-auto">
              <div className="bg-white rounded-2xl max-w-2xl w-full my-8">
                <div className="sticky top-0 bg-white border-b p-5 flex justify-between items-center rounded-t-2xl">
                  <div className="flex items-center gap-3">
                    <h2 className="text-xl font-bold">
                      {language === 'am' ? '🎫 የእርስዎ ቲኬት' : '🎫 Your Ticket'}
                    </h2>
                    {ticketVerified && (
                      <span className="bg-green-100 text-green-700 text-xs px-2 py-1 rounded-full">
                        ✅ {language === 'am' ? 'የተረጋገጠ' : 'Verified'}
                      </span>
                    )}
                  </div>
                  <button onClick={handleCloseTicket} className="text-gray-500 hover:text-gray-700 text-2xl">×</button>
                </div>
                <div className="p-6">
                  {ticketVerified ? (
                  <div>
                    <TicketImage
                    participant={participantData}
                    pool={{
                      prize_name: pool.prize_name,
                      target_amount: pool.target_amount,
                      prize: pool.target_amount
                    }}
                    isVerified={ticketVerified || participantData.payment_status === 'verified'}
                    seatNumbers={participantData.seat_numbers || selectedSeats}
                    ticketNumber={participantData.ticket_number}
                    amount={participantData.contribution_amount}
                    createdAt={participantData.created_at}
                    poolType="regular"
                    show3D={false}
                    language={language}
                    onDownload={() => {
                      toast.success(
                        language === 'am' 
                          ? '📥 ቲኬት እየተወረደ ነው...' 
                          : '📥 Downloading ticket...'
                      );
                    }}
                    onClose={handleCloseTicket}
                    />
                  
                  </div>
                  ) : (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-center">
                      <div className="text-3xl mb-2">⏳</div>
                      <p className="font-semibold text-amber-900">Payment proof submitted — awaiting admin verification</p>
                      <p className="text-sm text-amber-800 mt-1">Your official downloadable PNG ticket will become available only after payment is verified.</p>
                    </div>
                  )}
                  
                  {!ticketVerified && paymentSubmitted && (
                    <div className="mt-4 bg-yellow-50 border border-yellow-200 rounded-lg p-4 text-center">
                      <p className="text-sm text-yellow-800">
                        ⏳ {language === 'am' 
                          ? 'ቲኬትዎ እየተረጋገጠ ነው. እባክዎ ይጠብቁ. አስተዳዳሪው ክፍያዎን ካረጋገጠ በኋላ የተረጋገጠ ቲኬት ያገኛሉ.' 
                          : 'Your ticket is being verified. Please wait. You will receive a verified ticket once the admin confirms your payment.'}
                      </p>
                      <div className="mt-2 flex items-center justify-center gap-2">
                        <div className="animate-spin rounded-full h-3 w-3 border-b-2 border-yellow-600"></div>
                        <span className="text-xs text-yellow-600">
                          {language === 'am' ? 'በመጠበቅ ላይ...' : 'Waiting...'}
                        </span>
                      </div>
                    </div>
                  )}
                  
                  {ticketVerified && (
                    <div className="mt-4 bg-green-50 border border-green-200 rounded-lg p-4 text-center">
                      <p className="text-sm text-green-800">
                        ✅ {language === 'am' 
                          ? 'ቲኬትዎ ተረጋግጧል! የተረጋገጠ ቲኬትዎን ማውረድ ይችላሉ.' 
                          : 'Your ticket is verified! You can download your verified ticket.'}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
