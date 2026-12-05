// pages/merkato-seat.js - COMPLETE WITH UNIFIED SEAT SELECTOR
import { useState, useEffect } from 'react';
import { useRouter } from 'next/router';
import { supabase } from '../lib/supabase';
import Head from 'next/head';
import Link from 'next/link';
import toast from 'react-hot-toast';
import SeatSelector from '../components/SeatSelector';

export default function MerkatoSeat() {
  const router = useRouter();
  const { type } = router.query;
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selectedType, setSelectedType] = useState('');
  const [poolInfo, setPoolInfo] = useState(null);
  const [selectedSeats, setSelectedSeats] = useState([]);
  const [showSeatSelector, setShowSeatSelector] = useState(false);
  const [seatInventoryReady, setSeatInventoryReady] = useState(false);
  const [showPayment, setShowPayment] = useState(false);
  const [participantId, setParticipantId] = useState(null);
  const [reservedAmount, setReservedAmount] = useState(0);
  const [showTicket, setShowTicket] = useState(false);
  const [participantData, setParticipantData] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState('telebirr');
  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [language, setLanguage] = useState('en');

  // VIP Pools configuration
  const vipPools = {
    daily: {
      name: "Daily Millionaire",
      entryFee: 500,
      totalSeats: 490,
      totalSeats: 2400,
      color: "from-blue-600 to-blue-800",
      icon: "⭐",
      drawDate: "Every Day at 8:00 PM"
    },
    weekly: {
      name: "Weekly Mega Winner",
      entryFee: 2500,
      totalSeats: 4800,
      totalSeats: 4800,
      color: "from-green-600 to-green-800",
      icon: "🏆",
      drawDate: "Every Sunday at 6:00 PM"
    },
    monthly: {
      name: "Monthly Legend",
      entryFee: 5000,
      prize: 40000000,
      totalSeats: 9600,
      color: "from-orange-600 to-orange-800",
      icon: "👑",
      drawDate: "Last Day of Month at 8:00 PM"
    }
  };

  useEffect(() => {
    localStorage.setItem('appLanguage', 'en');
      setLanguage('en');
    checkUser();
  }, []);

  useEffect(() => {
    if (!router.isReady) return;
    const requestedType = typeof type === 'string' ? type.toLowerCase() : '';
    if (['daily', 'weekly', 'monthly'].includes(requestedType)) {
      setSelectedType(requestedType);
    }
  }, [router.isReady, type]);

  useEffect(() => {
    setShowSeatSelector(false);
    setSeatInventoryReady(false);
    if (!selectedType || !vipPools[selectedType]) {
      setPoolInfo(null);
      return;
    }
    setPoolInfo({ ...vipPools[selectedType], poolId: null, seatPoolId: null });
    if (type !== selectedType) {
      router.replace(`/merkato-seat?type=${selectedType}`, undefined, { shallow: true });
    }
  }, [selectedType]);

  useEffect(() => {
    if (!user?.id || !selectedType) return;
    let cancelled = false;
    const ensureInventory = async () => {
      try {
        const { data: { session }, error: sessionError } = await supabase.auth.getSession();
        if (sessionError || !session?.access_token) throw new Error('Please sign in again');
        const response = await fetch('/api/pools/ensure-merkato-seats', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + session.access_token
          },
          body: JSON.stringify({ poolType: selectedType })
        });
        const result = await response.json();
        if (!response.ok || !result.success || !result.pool) {
          throw new Error(result.error || 'Merkato VIP seat inventory is unavailable');
        }
        if (!cancelled) {
          setPoolInfo(current => ({
            ...(current || {}),
            name: result.pool.name,
            poolId: result.pool.id,
            seatPoolId: result.pool.seat_pool_id,
            entryFee: Number(result.pool.entry_fee),
            prize: Number(result.pool.prize),
            totalSeats: Number(result.pool.total_seats),
            winnerCount: Number(result.pool.winner_count) || 1
          }));
          setSeatInventoryReady(true);
        }
      } catch (error) {
        console.error('Merkato seat inventory load failed:', error);
        if (!cancelled) toast.error(error.message || 'Could not load Merkato VIP seats');
      }
    };
    ensureInventory();
    return () => { cancelled = true; };
  }, [user?.id, selectedType]);

    const checkUser = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        // Allow visitors to compare tiers before requiring account sign-in.
        setUser(null);
        setLoading(false);
        return;
      }
      setUser(user);
      setLoading(false);
    } catch (error) {
      console.error('Merkato account check failed:', error);
      setUser(null);
      setLoading(false);
    }
  };

  const handleContinueToSeats = () => {
    if (!selectedType || !poolInfo) {
      toast.error('Please choose a Merkato VIP tier first');
      return;
    }
    if (!user) {
      const returnUrl = `/merkato-seat?type=${selectedType}`;
      localStorage.setItem('abbaa_redirect_after_login', returnUrl);
      sessionStorage.setItem('redirectAfterLogin', returnUrl);
      localStorage.setItem('pendingRole', 'individual');
      sessionStorage.setItem('pendingRole', 'individual');
      router.push(`/login?redirect=${encodeURIComponent(returnUrl)}`);
      return;
    }
    if (!seatInventoryReady) {
      toast.error('Please wait while this tier\'s seats are loading');
      return;
    }
    setShowSeatSelector(true);
  };

  const handleSeatsSelected = async ({ seats }) => {
    setLoading(true);
    try {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session?.access_token) throw new Error('Please sign in again');
      const response = await fetch('/api/pools/reserve-merkato-seats', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + session.access_token
        },
        body: JSON.stringify({ poolType: selectedType, poolId: poolInfo?.poolId, seatNumbers: seats })
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || 'Could not reserve selected seats');
      setParticipantId(result.participant_id);
      setReservedAmount(Number(result.amount));
      setSelectedSeats(result.seat_numbers || seats);
      setShowSeatSelector(false);
      setShowPayment(true);
      toast.success('Seats reserved. Please transfer the exact amount and upload your payment proof.');
    } catch (error) {
      console.error('Merkato seat reservation failed:', error);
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
    
    setUploading(true);
    const loadingToast = toast.loading('Uploading payment screenshot...');
    
    try {
      const compressedFile = await compressImage(selectedFile);
      const fileName = `${user.id}/${Date.now()}_merkato_${selectedType}.jpg`;
      
      const { error: uploadError } = await supabase.storage
        .from('payment-proofs')
        .upload(fileName, compressedFile);
      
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
          programType: 'merkato',
          participantId,
          paymentMethod: ['cbe', 'bank_transfer'].includes(paymentMethod) ? 'bank_transfer' : 'telebirr',
          proofPath: fileName
        })
      });
      const result = await response.json();
      if (!response.ok || !result.success || !result.participant) {
        throw new Error(result.error || 'Payment proof could not be submitted');
      }
      setParticipantData(result.participant);
      setShowPayment(false);
      setShowTicket(true);
      
      toast.success('Payment submitted! Your ticket will be issued after payment verification', { id: loadingToast });
      
    } catch (error) {
      console.error('Payment error:', error);
      toast.error(error.message || 'Failed to submit payment', { id: loadingToast });
    } finally {
      setUploading(false);
    }
  };

  const handleCloseTicket = () => {
    setShowTicket(false);
    router.push('/dashboard');
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-emerald-600"></div>
      </div>
    );
  }

  if (!poolInfo) {
    return (
      <>
        <Head><title>Choose Merkato VIP Tier | Abbaa Carraa</title></Head>
        <main className="min-h-screen bg-slate-50 px-4 py-10">
          <div className="mx-auto max-w-5xl">
            <div className="mb-8 text-center">
              <div className="mb-3 text-5xl">🏪</div>
              <h1 className="text-3xl font-extrabold text-slate-900">Choose Your Merkato VIP Tier</h1>
              <p className="mt-2 text-slate-600">Select Daily, Weekly, or Monthly before proceeding to seat selection.</p>
            </div>
            <div className="grid gap-5 md:grid-cols-3">
              {Object.entries(vipPools).map(([key, pool]) => (
                <button key={key} type="button" onClick={() => setSelectedType(key)}
                  className="rounded-2xl border-2 border-slate-200 bg-white p-6 text-left shadow-sm transition hover:-translate-y-1 hover:border-amber-500 hover:shadow-lg focus:outline-none focus:ring-2 focus:ring-amber-500">
                  <div className="text-4xl">{pool.icon}</div>
                  <h2 className="mt-3 text-xl font-bold text-slate-900">{pool.name}</h2>
                  <p className="mt-2 text-2xl font-extrabold text-amber-700">ETB {pool.entryFee.toLocaleString()}</p>
                  <p className="mt-1 text-sm text-slate-500">{pool.drawDate}</p>
                  <span className="mt-5 inline-flex rounded-lg bg-amber-600 px-4 py-2 font-semibold text-white">Choose this tier</span>
                </button>
              ))}
            </div>
            <div className="mt-8 text-center"><Link href="/" className="text-blue-700 underline">Back to Home</Link></div>
          </div>
        </main>
      </>
    );
  }

  const totalAmount = reservedAmount || selectedSeats.length * poolInfo.entryFee;

  return (
    <>
      <Head>
        <title>Merkato VIP - Select Your Seat | Abbaa Carraa</title>
      </Head>

      <div className="min-h-screen bg-gray-50 py-6 pb-32">
        <div className="container mx-auto px-4 max-w-7xl">
          {/* Header */}
          <div className="bg-gradient-to-r from-yellow-500 via-orange-500 to-red-600 rounded-2xl p-6 mb-6 text-center text-white shadow-xl">
            <div className="text-6xl mb-3">🏪</div>
            <h1 className="text-3xl font-bold">Merkato VIP</h1>
            <p className="text-xl font-bold mt-2 animate-pulse">
              {'✨ Let\'s make a Merkato participant a millionaire today! ✨'}
            </p>
            <p className="text-sm opacity-90 mt-1">
              {'Select your seat to win up to 40 Million ETB'}
            </p>
          </div>

          {/* 3 Type Buttons */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
            {Object.entries(vipPools).map(([key, pool]) => (
              <button
                key={key}
                onClick={() => setSelectedType(key)}
                className={`p-5 rounded-2xl border-2 text-left transition-all transform hover:scale-105 ${
                  selectedType === key
                    ? `bg-gradient-to-r ${pool.color} text-white shadow-lg border-transparent`
                    : 'bg-white border-gray-200 hover:border-gray-300'
                }`}
              >
                <div className="text-3xl mb-1">{pool.icon}</div>
                <div className="text-lg font-bold">{language === 'am' ? pool.nameAm : pool.name}</div>
                <div className={`text-2xl font-bold ${selectedType === key ? 'text-white' : 'text-gray-700'}`}>
                  ETB {pool.entryFee.toLocaleString()}
                </div>
              </button>
            ))}
          </div>

          {/* Pool Info */}
          <div className="bg-white rounded-xl shadow-md p-4 mb-6 flex justify-between items-center border border-gray-200">
            <div>
              <div className="text-xs text-gray-500 uppercase tracking-wider">
                {'Selected Pool'}
              </div>
              <div className="font-bold text-lg">
                {language === 'am' ? poolInfo.nameAm : poolInfo.name}
              </div>
              <div className="text-xs text-gray-400 mt-1">
                📅 {poolInfo.drawDate}
              </div>
            </div>
            <div className="text-right">
              <div className="text-xs text-gray-500 uppercase tracking-wider">
                {'Total Seats'}
              </div>
              <div className="font-bold text-2xl text-gray-800">
                {poolInfo.totalSeats.toLocaleString()}
              </div>
            </div>
          </div>

          <div className="mb-6 rounded-2xl border-2 border-amber-300 bg-amber-50 p-5 shadow-sm">
            <p className="text-xs font-bold uppercase tracking-wider text-amber-800">Your selected tier</p>
            <div className="mt-1 text-2xl font-extrabold text-slate-900">{poolInfo.name}</div>
            <p className="mt-1 text-sm text-slate-700">Entry fee: ETB {Number(poolInfo.entryFee).toLocaleString()} · Prize: ETB {Number(poolInfo.prize).toLocaleString()}</p>
            <button type="button" onClick={handleContinueToSeats} disabled={Boolean(user) && !seatInventoryReady}
              className="mt-4 w-full rounded-xl bg-amber-600 px-5 py-3 font-bold text-white transition hover:bg-amber-700 disabled:cursor-wait disabled:opacity-60">
              {!user ? 'Sign in to continue to seat selection' : seatInventoryReady ? `Continue with ${poolInfo.name} →` : 'Loading this tier\'s seat inventory…'}
            </button>
            <p className="mt-2 text-xs text-slate-600">You will select seats only after confirming this tier. Your selected tier remains visible during seat selection and payment.</p>
          </div>

          {/* Unified Seat Selector */}
          {showSeatSelector && (
            <SeatSelector
              isOpen={showSeatSelector}
              onClose={() => setShowSeatSelector(false)}
              tierId={selectedType}
              poolInfo={poolInfo}
              poolId={poolInfo?.seatPoolId}
              entryFee={poolInfo.entryFee}
              totalSeats={poolInfo.totalSeats}
              programType="merkato"
              language={language}
              onSeatsSelected={handleSeatsSelected}
              onCancel={() => setShowSeatSelector(false)}
            />
          )}

          {/* Payment Modal */}
          {showPayment && (
            <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
              <div className="bg-white rounded-2xl max-w-md w-full max-h-[90vh] overflow-y-auto">
                <div className="sticky top-0 bg-white border-b p-5 flex justify-between">
                  <h2 className="text-xl font-bold">
                    {'Complete Payment'}
                  </h2>
                  <button onClick={() => { setShowPayment(false); setParticipantId(null); }} className="text-2xl">×</button>
                </div>
                <div className="p-6">
                  <div className="bg-gray-50 rounded-xl p-4 mb-4 text-center">
                    <p>{'Seats:'} {selectedSeats.join(', ')}</p>
                    <p className="text-2xl font-bold text-emerald-600">ETB {totalAmount.toLocaleString()}</p>
                  </div>
                  <div className="bg-blue-50 rounded-xl p-4 mb-4">
                    <p className="font-semibold mb-2">{'Payment Methods'}</p>
                    <p className="font-semibold">📱 TeleBirr: 0913277922</p>
                    <p className="font-semibold mt-2">🏦 CBE Bank: 1000601091686</p>
                    <p className="text-sm">{'Account Name:'} NEGASSA HUNDESSA DUGA</p>
                  </div>
                  <label className="block text-sm font-medium mb-1">Payment method</label>
                  <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} className="w-full border rounded-lg px-3 py-2 mb-3">
                    <option value="telebirr">TeleBirr</option>
                    <option value="cbe">CBE Bank Transfer</option>
                  </select>
                  <div className="border-2 border-dashed rounded-xl p-4 text-center mb-4">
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
                          <p className="text-emerald-600">✓ {'Screenshot selected'}</p>
                        </div>
                      ) : (
                        <div>
                          <svg className="w-12 h-12 mx-auto text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                          </svg>
                          <p className="text-gray-500 mt-2">
                            {'Upload payment screenshot'}
                          </p>
                        </div>
                      )}
                    </label>
                  </div>
                  <button
                    onClick={handlePaymentSubmit}
                    disabled={uploading}
                    className="w-full bg-emerald-600 text-white py-3 rounded-xl font-semibold"
                  >
                    {uploading
                      ? ('Processing...')
                      : ('Submit Payment & Get Ticket')}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Ticket Display */}
          {showTicket && participantData && (
            <div className="bg-white rounded-2xl shadow-xl border p-6 max-w-2xl mx-auto">
              <h2 className="text-2xl font-bold text-center mb-4">
                🎫 {'Your Ticket'}
              </h2>
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-center">
                <p className="font-semibold text-amber-900">Payment proof submitted — awaiting admin verification</p>
                <p className="text-sm text-amber-800 mt-1">Your official downloadable PNG ticket will be available only after payment verification.</p>
              </div>
              <div className="text-center mt-4">
                <p className="text-sm text-yellow-600">
                  ⏳ {'This is an UNVERIFIED ticket. Your seats will be confirmed after payment verification.'}
                </p>
                <button
                  onClick={handleCloseTicket}
                  className="mt-4 bg-gray-600 hover:bg-gray-700 text-white px-6 py-2 rounded-lg font-semibold transition"
                >
                  {'Go to Dashboard'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
