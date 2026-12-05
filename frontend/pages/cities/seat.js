// pages/cities/seat.js - COMPLETE WITH UNIFIED SEAT SELECTOR
import { useState, useEffect } from 'react';
import { useRouter } from 'next/router';
import { supabase } from '../../lib/supabase';
import Head from 'next/head';
import Link from 'next/link';
import toast from 'react-hot-toast';
import SeatSelector from '../../components/SeatSelector';

export default function CitySeat() {
  const router = useRouter();
  const { city, type } = router.query;
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selectedType, setSelectedType] = useState('');
  const [seatInventoryReady, setSeatInventoryReady] = useState(false);
  const [cityConfig, setCityConfig] = useState(null);
  const [poolInfo, setPoolInfo] = useState(null);
  const [selectedSeats, setSelectedSeats] = useState([]);
  const [showSeatSelector, setShowSeatSelector] = useState(false);
  const [showPayment, setShowPayment] = useState(false);
  const [participantId, setParticipantId] = useState(null);
  const [reservedAmount, setReservedAmount] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState('telebirr');
  const [showTicket, setShowTicket] = useState(false);
  const [participantData, setParticipantData] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [language, setLanguage] = useState('en');

  // VIP Pools configuration
  const vipPools = {
    daily: {
      name: "Daily",
      nameAm: "ዕለታዊ",
      entryFee: Number(cityConfig?.daily_entry) || 500,
      prize: Number(cityConfig?.daily_prize) || 1000000,
      totalSeats: Number(cityConfig?.daily_total_seats) || 2449,
      color: "from-blue-500 to-blue-700",
      icon: "⭐"
    },
    weekly: {
      name: "Weekly",
      nameAm: "ሳምንታዊ",
      entryFee: Number(cityConfig?.weekly_entry) || 2500,
      prize: Number(cityConfig?.weekly_prize) || 10000000,
      totalSeats: Number(cityConfig?.weekly_total_seats) || 4898,
      color: "from-green-500 to-green-700",
      icon: "🏆"
    },
    monthly: {
      name: "Monthly",
      nameAm: "ወርሃዊ",
      entryFee: Number(cityConfig?.monthly_entry) || 5000,
      prize: Number(cityConfig?.monthly_prize) || 40000000,
      totalSeats: Number(cityConfig?.monthly_total_seats) || 9796,
      color: "from-orange-500 to-orange-700",
      icon: "👑"
    }
  };

  const getCityDisplayName = () => {
    if (!city) return 'City';
    return decodeURIComponent(city).replace(/-/g, ' ');
  };

  useEffect(() => {
    if (!router.isReady || !city) return;
    let cancelled = false;
    fetch('/api/cities/config', { cache: 'no-store' })
      .then(response => {
        if (!response.ok) throw new Error('Could not load City VIP settings');
        return response.json();
      })
      .then(result => {
        const config = (result.configs || []).find(item => String(item.city_id).toLowerCase() === String(city).toLowerCase());
        if (!cancelled && config) setCityConfig(config);
      })
      .catch(error => console.warn('Using default City VIP settings:', error.message));
    return () => { cancelled = true; };
  }, [router.isReady, city]);

  useEffect(() => {
    localStorage.setItem('appLanguage', 'en');
    setLanguage('en');
    if (router.isReady && city) checkUser();
  }, [router.isReady, city]);

  useEffect(() => {
    if (!router.isReady) return;
    const requestedType = typeof type === 'string' ? type.toLowerCase() : '';
    setSelectedType(['daily', 'weekly', 'monthly'].includes(requestedType) ? requestedType : '');
  }, [router.isReady, type]);

  useEffect(() => {
    setShowSeatSelector(false);
    setSeatInventoryReady(false);
    if (!selectedType || !vipPools[selectedType]) {
      setPoolInfo(null);
      return;
    }
    setPoolInfo({ ...vipPools[selectedType] });
    if (type !== selectedType && city) {
      router.replace('/cities/seat?city=' + encodeURIComponent(city) + '&type=' + selectedType, undefined, { shallow: true });
    }
  }, [selectedType, city, cityConfig]);

  useEffect(() => {
    if (!user?.id || !city || !selectedType) return;
    let cancelled = false;
    const ensureInventory = async () => {
      try {
        const { data: { session }, error: sessionError } = await supabase.auth.getSession();
        if (sessionError || !session?.access_token) throw new Error('Please sign in again');
        const response = await fetch('/api/pools/ensure-city-seats', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + session.access_token
          },
          body: JSON.stringify({ cityId: String(city).toLowerCase(), poolType: selectedType })
        });
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.error || 'City seat inventory is unavailable');
        if (!cancelled) {
          setPoolInfo(current => current ? {
            ...current,
            totalSeats: Number(result.total_seats) || current.totalSeats,
            periodStart: result.period_start,
            seatPoolId: result.seat_pool_id,
            entryFee: Number(result.entry_fee) || current.entryFee,
            prize: Number(result.prize) || current.prize
          } : current);
          setSeatInventoryReady(true);
        }
      } catch (error) {
        console.error('City seat inventory load failed:', error);
        if (!cancelled) toast.error(error.message || 'Could not load City VIP seats');
      }
    };
    ensureInventory();
    return () => { cancelled = true; };
  }, [user?.id, city, selectedType]);

    const checkUser = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      setUser(user || null);
      setLoading(false);
    } catch (error) {
      console.error('City VIP account check failed:', error);
      setUser(null);
      setLoading(false);
    }
  };

  const handleContinueToSeats = () => {
    if (!selectedType || !poolInfo) {
      toast.error('Please choose a City VIP tier first');
      return;
    }
    if (!user) {
      const returnUrl = '/cities/seat?city=' + encodeURIComponent(city) + '&type=' + encodeURIComponent(selectedType);
      localStorage.setItem('abbaa_redirect_after_login', returnUrl);
      sessionStorage.setItem('redirectAfterLogin', returnUrl);
      localStorage.setItem('pendingRole', 'individual');
      sessionStorage.setItem('pendingRole', 'individual');
      router.push('/login?redirect=' + encodeURIComponent(returnUrl));
      return;
    }
    if (!seatInventoryReady) {
      toast.error("Please wait while this tier's seats are loading");
      return;
    }
    setShowSeatSelector(true);
  };

  const handleSeatsSelected = async ({ seats }) => {
    setLoading(true);
    try {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session?.access_token) throw new Error('Please sign in again');
      const response = await fetch('/api/pools/reserve-city-seats', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + session.access_token
        },
        body: JSON.stringify({ cityId: String(city).toLowerCase(), poolType: selectedType, periodStart: poolInfo?.periodStart, seatNumbers: seats })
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
      console.error('City seat reservation failed:', error);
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
      const fileName = `${user.id}/${Date.now()}_city_${city}_${selectedType}.jpg`;
      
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
          programType: 'city',
          participantId,
          paymentMethod: paymentMethod === 'cbe' ? 'bank_transfer' : 'telebirr',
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

  if (!city) return null;

  if (!selectedType || !poolInfo) {
    return (
      <>
        <Head><title>{getCityDisplayName()} VIP - Choose Tier | Abbaa Carraa</title></Head>
        <main className="min-h-screen bg-slate-50 px-4 py-10">
          <div className="mx-auto max-w-5xl">
            <div className="mb-8 text-center">
              <div className="mb-3 text-5xl">🏙️</div>
              <h1 className="text-3xl font-extrabold text-slate-900">{getCityDisplayName()} VIP</h1>
              <p className="mt-2 text-slate-600">Choose your Daily, Weekly, or Monthly tier before selecting seats.</p>
            </div>
            <div className="grid gap-5 md:grid-cols-3">
              {Object.entries(vipPools).map(([key, pool]) => (
                <button key={key} type="button" onClick={() => setSelectedType(key)}
                  className="rounded-2xl border-2 border-slate-200 bg-white p-6 text-left shadow-sm transition hover:-translate-y-1 hover:border-emerald-500 hover:shadow-lg focus:outline-none focus:ring-2 focus:ring-emerald-500">
                  <div className="text-4xl">{pool.icon}</div>
                  <h2 className="mt-3 text-xl font-bold text-slate-900">{pool.name}</h2>
                  <p className="mt-2 text-2xl font-extrabold text-emerald-700">ETB {pool.entryFee.toLocaleString()}</p>
                  <p className="mt-1 text-sm text-slate-500">Prize: ETB {pool.prize.toLocaleString()}</p>
                  <span className="mt-5 inline-flex rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white">Choose this tier</span>
                </button>
              ))}
            </div>
            <div className="mt-8 text-center"><Link href="/cities" className="text-blue-700 underline">Back to City VIP</Link></div>
          </div>
        </main>
      </>
    );
  }

  const totalAmount = reservedAmount || selectedSeats.length * poolInfo.entryFee;

  return (
    <>
      <Head><title>{getCityDisplayName()} VIP - Select Seat | Abbaa Carraa</title></Head>
      <div className="min-h-screen bg-gray-50 py-6 pb-32">
        <div className="container mx-auto px-4 max-w-6xl">
          
          <button onClick={() => router.back()} className="text-gray-500 hover:text-gray-700 mb-5 text-sm">
            ← {language === 'am' ? 'ተመለስ' : 'Back'}
          </button>
          
          <div className="bg-white rounded-2xl border p-5 mb-6 text-center">
            <div className="text-4xl mb-2">🏙️</div>
            <h1 className="text-2xl font-bold">{getCityDisplayName()} VIP</h1>
            <p className="text-gray-500 text-sm mt-1">
              {language === 'am' ? 'እስከ 40 ሚሊዮን ብር ለማሸነፍ መቀመጫዎን ይምረጡ' : 'Select your seat to win up to 40 Million ETB'}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
            <button onClick={() => setSelectedType('daily')} className={`p-5 rounded-2xl border-2 text-left transition-all ${selectedType === 'daily' ? 'border-blue-500 bg-blue-50 shadow-md' : 'border-gray-200 bg-white hover:border-blue-300'}`}>
              <div className="text-lg font-bold">⭐ {language === 'am' ? 'ዕለታዊ' : 'Daily'}</div>
              <div className={`text-2xl font-bold ${selectedType === 'daily' ? 'text-blue-600' : 'text-blue-500'}`}>ETB 500</div>
              <div className="text-xs text-gray-500 mt-1">{language === 'am' ? '1,000,000 ብር ያሸንፉ' : 'Win 1,000,000 ETB'}</div>
            </button>
            <button onClick={() => setSelectedType('weekly')} className={`p-5 rounded-2xl border-2 text-left transition-all ${selectedType === 'weekly' ? 'border-green-500 bg-green-50 shadow-md' : 'border-gray-200 bg-white hover:border-green-300'}`}>
              <div className="text-lg font-bold">🏆 {language === 'am' ? 'ሳምንታዊ' : 'Weekly'}</div>
              <div className={`text-2xl font-bold ${selectedType === 'weekly' ? 'text-green-600' : 'text-green-500'}`}>ETB 2,500</div>
              <div className="text-xs text-gray-500 mt-1">{language === 'am' ? '10,000,000 ብር ያሸንፉ' : 'Win 10,000,000 ETB'}</div>
            </button>
            <button onClick={() => setSelectedType('monthly')} className={`p-5 rounded-2xl border-2 text-left transition-all ${selectedType === 'monthly' ? 'border-orange-500 bg-orange-50 shadow-md' : 'border-gray-200 bg-white hover:border-orange-300'}`}>
              <div className="text-lg font-bold">👑 {language === 'am' ? 'ወርሃዊ' : 'Monthly'}</div>
              <div className={`text-2xl font-bold ${selectedType === 'monthly' ? 'text-orange-600' : 'text-orange-500'}`}>ETB 5,000</div>
              <div className="text-xs text-gray-500 mt-1">{language === 'am' ? '40,000,000 ብር ያሸንፉ' : 'Win 40,000,000 ETB'}</div>
            </button>
          </div>

          <div className="bg-white rounded-xl border p-4 mb-6 flex justify-between">
            <div>
              <div className="text-xs text-gray-500">{language === 'am' ? 'የተመረጠ ፑል' : 'Selected Pool'}</div>
              <div className="font-bold text-lg">{language === 'am' ? vipPools[selectedType].nameAm : vipPools[selectedType].name}</div>
            </div>
            <div className="text-right">
              <div className="text-xs text-gray-500">{language === 'am' ? 'ጠቅላላ መቀመጫዎች' : 'Total Seats'}</div>
              <div className="font-bold text-xl">{poolInfo.totalSeats.toLocaleString()}</div>
            </div>
          </div>

          <div className="mb-6 rounded-2xl border-2 border-emerald-300 bg-emerald-50 p-5 shadow-sm">
            <p className="text-xs font-bold uppercase tracking-wider text-emerald-800">Your selected tier</p>
            <div className="mt-1 text-2xl font-extrabold text-slate-900">{poolInfo.name}</div>
            <p className="mt-1 text-sm text-slate-700">Entry fee: ETB {Number(poolInfo.entryFee).toLocaleString()} · Prize: ETB {Number(poolInfo.prize).toLocaleString()}</p>
            <button type="button" onClick={handleContinueToSeats} disabled={Boolean(user) && !seatInventoryReady}
              className="mt-4 w-full rounded-xl bg-emerald-600 px-5 py-3 font-bold text-white transition hover:bg-emerald-700 disabled:cursor-wait disabled:opacity-60">
              {!user ? 'Sign in to continue to seat selection' : seatInventoryReady ? 'Continue with ' + poolInfo.name + ' →' : "Loading this tier's seat inventory…"}
            </button>
            <p className="mt-2 text-xs text-slate-600">You will select seats only after confirming this tier. Your selected tier remains visible during seat selection and payment.</p>
          </div>

          {/* Unified Seat Selector */}
          {showSeatSelector && (
            <SeatSelector
              isOpen={showSeatSelector}
              onClose={() => setShowSeatSelector(false)}
              tierId={selectedType}
              poolId={poolInfo?.seatPoolId}
              city={city}
              entryFee={poolInfo.entryFee}
              totalSeats={poolInfo.totalSeats}
              programType="city"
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
                    {language === 'am' ? 'ክፍያ ያጠናቅቁ' : 'Complete Payment'}
                  </h2>
                  <button onClick={() => { setShowPayment(false); setParticipantId(null); }} className="text-2xl">×</button>
                </div>
                <div className="p-6">
                  <div className="bg-gray-50 rounded-xl p-4 mb-4 text-center">
                    <p>{language === 'am' ? 'ከተማ:' : 'City:'} {getCityDisplayName()}</p>
                    <p>{language === 'am' ? 'መቀመጫዎች:' : 'Seats:'} {selectedSeats.join(', ')}</p>
                    <p className="text-2xl font-bold text-emerald-600">ETB {totalAmount.toLocaleString()}</p>
                  </div>
                  <div className="bg-blue-50 rounded-xl p-4 mb-4">
                    <p className="font-semibold mb-2">{language === 'am' ? 'የክፍያ ዘዴዎች' : 'Payment Methods'}</p>
                    <p className="font-semibold">📱 TeleBirr: 0913277922</p>
                    <p className="font-semibold mt-2">🏦 CBE Bank: 1000601091686</p>
                    <p className="text-sm">{language === 'am' ? 'የሂሳብ ባለቤት:' : 'Account Name:'} NEGASSA HUNDESSA DUGA</p>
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
                          <p className="text-emerald-600">✓ {language === 'am' ? 'ማስረጃ ተመርጧል' : 'Screenshot selected'}</p>
                        </div>
                      ) : (
                        <div>
                          <svg className="w-12 h-12 mx-auto text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                          </svg>
                          <p className="text-gray-500 mt-2">
                            {language === 'am' ? 'የክፍያ ማስረጃ ለመጫን ጠቅ ያድርጉ' : 'Upload payment screenshot'}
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
                      ? (language === 'am' ? 'በሂደት ላይ...' : 'Processing...')
                      : (language === 'am' ? 'ክፍያ አስገባ እና ቲኬት አግኝ' : 'Submit Payment & Get Ticket')}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Ticket Display */}
          {showTicket && participantData && (
            <div className="bg-white rounded-2xl border p-6 max-w-2xl mx-auto">
              <h2 className="text-2xl font-bold text-center mb-4">
                🎫 {language === 'am' ? 'የእርስዎ ቲኬት' : 'Your Ticket'}
              </h2>
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-center">
                <p className="font-semibold text-amber-900">Payment proof submitted — awaiting admin verification</p>
                <p className="text-sm text-amber-800 mt-1">Your official downloadable PNG ticket will be available only after payment verification.</p>
              </div>
              <div className="text-center mt-4">
                <p className="text-sm text-yellow-600">
                  ⏳ {language === 'am' ? 'ይህ ያልተረጋገጠ ቲኬት ነው. ክፍያዎ ከተረጋገጠ በኋላ መቀመጫዎችዎ ይረጋገጣሉ.' : 'This is an UNVERIFIED ticket. Your seats will be confirmed after payment verification.'}
                </p>
                <button
                  onClick={handleCloseTicket}
                  className="mt-4 bg-gray-600 hover:bg-gray-700 text-white px-6 py-2 rounded-lg font-semibold transition"
                >
                  {language === 'am' ? 'ወደ ዳሽቦርድ ሂድ' : 'Go to Dashboard'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
