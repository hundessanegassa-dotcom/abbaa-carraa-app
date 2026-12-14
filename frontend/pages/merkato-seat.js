// pages/merkato-seat.js - COMPLETE WITH UNIFIED SEAT SELECTOR
import { useState, useEffect } from 'react';
import { useRouter } from 'next/router';
import { supabase } from '../lib/supabase';
import Head from 'next/head';
import Link from 'next/link';
import toast from 'react-hot-toast';
import SeatSelector from '../components/SeatSelector';
import PoolQRCode from '../components/PoolQRCode';
import LiveChat from '../components/LiveChat';

export default function MerkatoSeat() {
  const router = useRouter();
  const { type } = router.query;
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selectedType, setSelectedType] = useState('');
  const [poolInfo, setPoolInfo] = useState(null);
  const [selectedSeats, setSelectedSeats] = useState([]);
  const [showSeatSelector, setShowSeatSelector] = useState(false);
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

  // Visual metadata only. All amounts, seat counts, and prize values come from active Super Admin configuration.
  const vipPools = {
    daily: { name: "Daily Millionaire", color: "from-blue-600 to-blue-800", icon: "⭐", drawDate: "Daily draw" },
    weekly: { name: "Weekly Mega Winner", color: "from-green-600 to-green-800", icon: "🏆", drawDate: "Weekly draw" },
    monthly: { name: "Monthly Legend", color: "from-orange-600 to-orange-800", icon: "👑", drawDate: "Monthly draw" }
  };
  const [tierConfigs, setTierConfigs] = useState({});
  const [tierConfigsLoading, setTierConfigsLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetch('/api/merkato/pools', { cache: 'no-store' })
      .then(response => response.ok ? response.json() : Promise.reject(new Error('Merkato tier configuration unavailable')))
      .then(result => {
        const next = {};
        (result.configured || []).forEach(item => {
          if (item?.tier && ['daily', 'weekly', 'monthly'].includes(item.tier)) next[item.tier] = item;
        });
        if (active) setTierConfigs(next);
      })
      .catch(error => console.warn('Could not load active Merkato tier details:', error.message))
      .finally(() => { if (active) setTierConfigsLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    localStorage.setItem('appLanguage', 'en');
      setLanguage('en');
    checkUser();
  }, []);

  // The URL may remember a tier, but visitors must explicitly choose it on this page.
  useEffect(() => {
    if (!selectedType || !vipPools[selectedType]) {
      setPoolInfo(null);
      setShowSeatSelector(false);
      return;
    }
    // Do not show stale hard-coded prices while the active admin-configured tier loads.
    setPoolInfo(null);
    if (type !== selectedType) {
      const poolId = String(router.query.poolId || '');
      router.replace('/merkato-seat?type=' + encodeURIComponent(selectedType) + (poolId ? '&poolId=' + encodeURIComponent(poolId) : ''), undefined, { shallow: true });
    }
  }, [selectedType]);

  useEffect(() => {
    if (!user?.id || !selectedType) return;
    let cancelled = false;
    setLoading(true);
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
          body: JSON.stringify({ poolType: selectedType, poolId: router.query.poolId || undefined })
        });
        const result = await response.json();
        if (!response.ok || !result.success || !result.pool) {
          throw new Error(result.error || 'Merkato VIP seat inventory is unavailable');
        }
        if (!cancelled) {
          setPoolInfo({
            ...vipPools[selectedType],
            name: result.pool.name,
            poolId: result.pool.id,
            seatPoolId: result.pool.seat_pool_id,
            entryFee: Number(result.pool.entry_fee),
            prize: Number(result.pool.prize),
            totalSeats: Number(result.pool.total_seats),
            winnerCount: Number(result.pool.winner_count) || 1
          });
          setShowSeatSelector(true);
        }
      } catch (error) {
        console.error('Merkato seat inventory load failed:', error);
        if (!cancelled) toast.error(error.message || 'Could not load Merkato VIP seats');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    ensureInventory();
    return () => { cancelled = true; };
  }, [user?.id, selectedType, router.query.poolId]);

    const checkUser = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        setUser(null);
        setLoading(false);
        return;
      }
      setUser(user);
      setLoading(false);
    } catch (error) {
      router.push('/login');
    }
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
      toast.dismiss(loadingToast);
      await router.replace('/dashboard?paymentSubmitted=1');
      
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
            {router.query.type && tierConfigs[String(router.query.type)] && (
              <div className="mb-5 rounded-xl border border-amber-300 bg-amber-50 p-4 text-center">
                <p className="font-semibold">You scanned a QR for {tierConfigs[String(router.query.type)].name}.</p>
                <p className="text-sm text-slate-600 mt-1">Review this tier, then choose it to continue. Seat reservation still requires sign-in.</p>
                <button type="button" onClick={() => setSelectedType(String(router.query.type))} className="mt-3 rounded-lg bg-amber-600 px-5 py-2.5 text-white font-semibold">View this Merkato VIP pool</button>
              </div>
            )}
            <div className="grid gap-5 md:grid-cols-3">
              {Object.entries(vipPools).map(([key, pool]) => {
                const config = tierConfigs[key];
                const entryFee = Number(config?.contribution_amount || 0);
                const prize = Number(config?.prize_amount || 0);
                const seats = Number(config?.total_seats || 0);
                const winners = Number(config?.winner_count || 1);
                const available = !!config && seats > 0 && entryFee > 0 && prize > 0;
                return (
                  <button key={key} type="button" disabled={tierConfigsLoading || !available} onClick={() => setSelectedType(key)}
                    className="group rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 text-left shadow-sm transition hover:-translate-y-1 hover:border-amber-400 hover:shadow-xl focus:outline-none focus:ring-2 focus:ring-amber-500 disabled:cursor-not-allowed disabled:opacity-60">
                    <div className="flex items-start justify-between gap-3">
                      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-3xl">{pool.icon}</span>
                      <span className="rounded-full bg-emerald-50 px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-emerald-700">{available ? 'Active tier' : tierConfigsLoading ? 'Loading' : 'Not configured'}</span>
                    </div>
                    <h2 className="mt-4 text-xl font-extrabold text-slate-900">{config?.name || pool.name}</h2>
                    <div className="mt-4 grid grid-cols-3 gap-2">
                      <div className="rounded-xl bg-slate-50 p-3">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Entry</p>
                        <p className="mt-1 text-sm font-extrabold text-emerald-700">ETB {entryFee.toLocaleString()}</p>
                      </div>
                      <div className="rounded-xl bg-slate-50 p-3">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Seats</p>
                        <p className="mt-1 text-sm font-extrabold text-slate-900">{seats.toLocaleString()}</p>
                      </div>
                      <div className="rounded-xl bg-slate-50 p-3">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Winners</p>
                        <p className="mt-1 text-sm font-extrabold text-slate-900">{winners}</p>
                      </div>
                    </div>
                    <div className="mt-3 rounded-xl bg-amber-50 px-4 py-3">
                      <p className="text-[10px] font-bold uppercase tracking-wide text-amber-800">Winner prize</p>
                      <p className="mt-1 text-xl font-black text-amber-900">ETB {prize.toLocaleString()}</p>
                    </div>
                    <span className="mt-4 inline-flex rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white group-hover:bg-amber-600">{available ? 'Choose this tier' : 'Unavailable'}</span>
                  </button>
                );
              })}
            </div>
            {selectedType && tierConfigs[selectedType] && (
              <div className="mt-5 rounded-xl border bg-white p-5 text-center">
                <p className="font-semibold">{tierConfigs[selectedType].name} · ETB {Number(tierConfigs[selectedType].contribution_amount || 0).toLocaleString()} entry</p>
                <p className="text-sm text-slate-600 mt-1">{Number(tierConfigs[selectedType].total_seats || 0).toLocaleString()} seats · {Number(tierConfigs[selectedType].winner_count || 1)} winner(s) · Prize ETB {Number(tierConfigs[selectedType].prize_amount || 0).toLocaleString()}</p>
                {!user && <button type="button" onClick={() => {
                  const poolId = tierConfigs[selectedType]?.id;
                  const currentUrl = '/merkato-seat?type=' + encodeURIComponent(selectedType) + (poolId ? '&poolId=' + encodeURIComponent(poolId) : '');
                  localStorage.setItem('abbaa_redirect_after_login', currentUrl);
                  sessionStorage.setItem('redirectAfterLogin', currentUrl);
                  router.push('/login');
                }} className="mt-3 rounded-lg bg-amber-600 px-5 py-2.5 text-white font-semibold">Sign in to reserve seats</button>}
              </div>
            )}
            {selectedType && tierConfigs[selectedType]?.id && (
              <PoolQRCode
                poolId={tierConfigs[selectedType].id}
                poolName={(tierConfigs[selectedType].name || vipPools[selectedType].name) + ' · Merkato VIP'}
                description={'Explore this Merkato VIP pool and check its current participation details.'}
                listedAt={tierConfigs[selectedType].created_at}
                url={'/merkato-seat?type=' + encodeURIComponent(selectedType) + '&poolId=' + encodeURIComponent(tierConfigs[selectedType].id)}
              />
            )}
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

          {/* Configured tier summary and quick tier switching */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
            {Object.entries(vipPools).map(([key, pool]) => {
              const config = tierConfigs[key];
              const selected = selectedType === key;
              const amount = Number(config?.contribution_amount || 0);
              const seats = Number(config?.total_seats || 0);
              const prize = Number(config?.cash_equivalent_value || config?.prize_amount || 0);
              const winners = Number(config?.winner_count || 1);
              return (
                <button key={key} type="button" disabled={!config || tierConfigsLoading} onClick={() => setSelectedType(key)}
                  className={'group relative overflow-hidden rounded-2xl border p-5 text-left transition-all duration-200 focus:outline-none focus:ring-4 focus:ring-emerald-100 ' + (selected ? 'border-emerald-500 bg-gradient-to-br from-emerald-50 to-white shadow-lg ring-1 ring-emerald-200' : 'border-2 border-emerald-400 bg-white hover:-translate-y-0.5 hover:border-emerald-600 hover:shadow-md') + (!config ? ' opacity-60 cursor-not-allowed' : '')}>
                  <div className="absolute right-0 top-0 h-24 w-24 rounded-bl-full bg-amber-100/60 transition group-hover:bg-amber-200/60" />
                  <div className="relative flex items-center justify-between gap-2">
                    <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-950 text-2xl text-white shadow-sm">{pool.icon}</span>
                    <span className={'rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wider ' + (config ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-500')}>{config ? 'Available' : 'Unavailable'}</span>
                  </div>
                  <div className="relative mt-4 text-lg font-extrabold tracking-tight text-slate-950">{config?.name || pool.name}</div>
                  <div className="relative mt-1 text-xs text-slate-500">{pool.drawDate} · {winners} winner{winners === 1 ? '' : 's'}</div>
                  <div className="relative mt-4 grid grid-cols-2 gap-3">
                    <div className="rounded-xl border border-emerald-100 bg-emerald-50 p-3">
                      <div className="text-[10px] font-bold uppercase tracking-wide text-emerald-800">Entry fee</div>
                      <div className="mt-1 text-base font-extrabold text-emerald-900">ETB {amount.toLocaleString()}</div>
                      <div className="text-[10px] text-emerald-700">per seat</div>
                    </div>
                    <div className="rounded-xl border border-amber-100 bg-amber-50 p-3">
                      <div className="text-[10px] font-bold uppercase tracking-wide text-amber-800">Prize per winner</div>
                      <div className="mt-1 text-base font-extrabold text-amber-900">ETB {winners > 0 ? Math.round(prize / winners).toLocaleString() : prize.toLocaleString()}</div>
                      <div className="text-[10px] text-amber-700">ETB {prize.toLocaleString()} total prize</div>
                    </div>
                  </div>
                  <div className="relative mt-3 flex items-center justify-between border-t border-slate-100 pt-3 text-xs">
                    <span className="font-semibold text-slate-600">Total seats</span>
                    <span className="font-extrabold tabular-nums text-slate-900">{seats.toLocaleString()}</span>
                  </div>
                  <div className="relative mt-3 flex items-center justify-between text-xs font-bold text-amber-800">
                    <span>{selected ? 'Selected tier' : 'Choose this tier'}</span><span aria-hidden="true">→</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Pool Info */}
          <div className="bg-white rounded-xl shadow-md p-4 mb-6 flex justify-between items-center border border-gray-200">
            <div>
              <div className="text-xs text-gray-500 uppercase tracking-wider">
                {'Selected Pool'}
              </div>
              <div className="font-bold text-lg">
                {poolInfo.name}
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
                {Number(poolInfo.totalSeats || 0).toLocaleString()}
              </div>
            </div>
          </div>

          <PoolQRCode
            poolId={poolInfo?.poolId}
            poolName={poolInfo.name + ' · Merkato VIP'}
            url={'/merkato-seat?type=' + encodeURIComponent(selectedType) + '&poolId=' + encodeURIComponent(poolInfo?.poolId || '')}
          />

          {/* Unified Seat Selector */}
          {showSeatSelector && (
            <SeatSelector
              isOpen={showSeatSelector}
              onClose={() => setShowSeatSelector(false)}
              tierId={selectedType}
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
                      : ('Submit Payment Proof')}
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
      {selectedType && poolInfo?.poolId && <LiveChat poolId={poolInfo.poolId} poolName={(poolInfo.name || 'Pool') + ' · Merkato VIP'} />}
    </>
  );
}
