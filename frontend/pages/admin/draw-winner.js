// pages/admin/draw-winner.js - COMPLETE UNIFIED DRAW WINNER FOR ALL PROGRAMS
import { useState, useEffect } from 'react';
import { supabase } from '../../lib/supabase';
import { useRouter } from 'next/router';
import Head from 'next/head';
import toast from 'react-hot-toast';
import Link from 'next/link';
import AdminLayout from '../../components/admin/AdminLayout'; // ✅ ADDED

export default function DrawWinner() {
  const router = useRouter();
  
  // State
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [checkingAdmin, setCheckingAdmin] = useState(true);
  const [loading, setLoading] = useState(true);
  const [drawing, setDrawing] = useState(false);
  const [selectedProgram, setSelectedProgram] = useState('merkato');
  const [selectedPool, setSelectedPool] = useState(null);
  const [selectedCity, setSelectedCity] = useState(null);
  const [selectedPoolType, setSelectedPoolType] = useState('daily');
  const [winner, setWinner] = useState(null);
  const [showConfirm, setShowConfirm] = useState(false);
  const [showWinnerDetails, setShowWinnerDetails] = useState(null);
  
  // Data states
  const [merkatoPools, setMerkatoPools] = useState([]);
  const [cityStats, setCityStats] = useState({});
  const [cities, setCities] = useState([]);
  const [regularPools, setRegularPools] = useState([]);
  const [shopOffers, setShopOffers] = useState([]);
  
  // Pool types configuration
  const poolTypes = {
    daily: { name: 'Daily', icon: '⭐', color: 'from-yellow-500 to-orange-600' },
    weekly: { name: 'Weekly', icon: '🏆', color: 'from-purple-500 to-pink-600' },
    monthly: { name: 'Monthly', icon: '👑', color: 'from-green-600 to-teal-700' }
  };

  // Check admin access through a server-side role check.
  useEffect(() => {
    const checkAdmin = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session?.user) { router.push('/login'); return; }
        setUser(session.user);
        const response = await fetch('/api/admin/draws/execute', {
          headers: { Authorization: 'Bearer ' + session.access_token }
        });
        if (!response.ok) { toast.error('Platform Admin access required'); router.push('/'); return; }
        setProfile({ role: 'admin' });
        setIsAdmin(true);
        await loadAllData();
      } catch (error) {
        console.error('Admin check error:', error);
        router.push('/');
      } finally {
        setCheckingAdmin(false);
        setLoading(false);
      }
    };
    checkAdmin();
  }, [router]);

  // Load all data based on selected program
  useEffect(() => {
    if (isAdmin) {
      if (selectedProgram === 'merkato') loadMerkatoPools();
      else if (selectedProgram === 'city') loadCityData();
      else if (selectedProgram === 'shop') loadShopOffers();
      else loadRegularPools();
    }
  }, [selectedProgram, isAdmin]);

  const loadAllData = async () => {
    await Promise.all([
      loadMerkatoPools(),
      loadCityData(),
      loadRegularPools(),
      loadShopOffers()
    ]);
  };

  const loadMerkatoPools = async () => {
    try {
      const response = await fetch('/api/merkato/pools');
      if (!response.ok) throw new Error('Merkato pools unavailable');
      const result = await response.json();
      setMerkatoPools(result.configured || []);
    } catch (error) {
      console.error('Error loading Merkato pools:', error);
      setMerkatoPools([]);
    }
  };

  const loadCityData = async () => {
    try {
      const response = await fetch('/api/cities/config');
      if (!response.ok) throw new Error('City VIP configuration unavailable');
      const result = await response.json();
      const configRows = result.configs || [];
      const cityMap = new Map();
      const stats = {};
      configRows.forEach(config => {
        if (!cityMap.has(config.city_id)) cityMap.set(config.city_id, { city: config.city_id, cityName: config.city_name });
        if (!stats[config.city_id]) stats[config.city_id] = {};
        ['daily','weekly','monthly'].forEach(type => {
          if (config[type + '_pool_enabled']) {
            stats[config.city_id][type] = {
              total_seats: config.total_seats || 0,
              contribution: config[type + '_entry'] || 0,
              prize: config[type + '_prize'] || 0,
              number_of_winners: config[type + '_winner_count'] || 1
            };
          }
        });
      });
      setCities(Array.from(cityMap.values()));
      setCityStats(stats);
    } catch (error) {
      console.error('Error loading city data:', error);
      setCities([]);
      setCityStats({});
    }
  };

  const loadRegularPools = async () => {
    try {
      const { data, error } = await supabase.from('pools').select('*')
        .eq('status', 'active').or('lifecycle_status.is.null,lifecycle_status.eq.active').is('winner_id', null).order('created_at', { ascending: false });
      if (error) throw error;
      setRegularPools(data || []);
    } catch (error) {
      console.error('Error loading regular pools:', error);
      setRegularPools([]);
    }
  };

  const loadShopOffers = async () => {
    try {
      const { data, error } = await supabase.from('shops').select('*')
        .eq('status','active').eq('offers_paused',false).order('created_at',{ascending:false});
      if (error) throw error;
      setShopOffers((data||[]).filter(shop => shop.platform_fee_status !== 'due'));
    } catch (error) {
      console.error('Error loading shop offers for draw:',error);
      setShopOffers([]);
    }
  };

  const executeSecureDraw = async payload => {
    setDrawing(true);
    const toastId = toast.loading('Running secure, audited draw...');
    try {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session?.access_token) throw new Error('Please sign in again');
      const response = await fetch('/api/admin/draws/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
        body: JSON.stringify(payload)
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || 'Draw could not be completed');
      const draw = result.result;
      const first = draw.winners?.[0] || {};
      const winnerView = {
        user_id: first.user_id,
        user_name: first.full_name || first.user_name || 'Winner',
        user_email: first.email || first.user_email || '',
        prize: Number(first.prize_amount || selectedPool?.prize_amount || selectedPool?.target_amount || selectedPool?.prize_value || 0),
        poolName: selectedPool?.name || selectedPool?.prize_name || selectedPool?.shop_name || (selectedProgram === 'city' ? selectedCity : 'PrizeHub Pool'),
        ticketNumber: first.ticket_number || first.seat_number || draw.winning_seat_numbers?.[0] || 'Verified seat'
      };
      setWinner(winnerView);
      setShowWinnerDetails({ winner: winnerView, winners: draw.winners || [], audit: draw, prize: winnerView.prize, poolName: winnerView.poolName, ticketNumber: winnerView.ticketNumber });
      toast.success('Secure draw completed. Review the winner list and audit evidence.', { id: toastId });
      await loadAllData();
    } catch (error) {
      console.error('Secure draw failed:', error);
      toast.error(error.message || 'Draw could not be completed', { id: toastId });
    } finally {
      setDrawing(false);
      setShowConfirm(false);
    }
  };

  const drawMerkatoWinner = async () => {
    if (!selectedPool?.id) { toast.error('Please select a Merkato pool'); return; }
    await executeSecureDraw({ programType: 'merkato', poolId: selectedPool.id });
  };

  const drawCityWinner = async () => {
    if (!selectedCity) { toast.error('Please select a city'); return; }
    const config = cityStats[selectedCity]?.[selectedPoolType];
    if (!config) { toast.error('This city has no active configuration for the selected period'); return; }
    await executeSecureDraw({ programType: 'city', cityId: selectedCity, poolType: selectedPoolType });
  };

  const drawShopWinner = async () => {
    if (!selectedPool?.id) { toast.error('Please select an independent shop offer'); return; }
    await executeSecureDraw({ programType: 'shop', poolId: selectedPool.id });
  };

  const drawRegularWinner = async () => {
    if (!selectedPool?.id) { toast.error('Please select a regular pool'); return; }
    await executeSecureDraw({ programType: 'regular', poolId: selectedPool.id });
  };

  const executeDraw = () => {
    if (selectedProgram === 'merkato') drawMerkatoWinner();
    else if (selectedProgram === 'city') drawCityWinner();
    else if (selectedProgram === 'shop') drawShopWinner();
    else drawRegularWinner();
  };

  const formatNumber = (num) => num?.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");

  const getProgramIcon = (program) => {
    if (program === 'merkato') return '🏪';
    if (program === 'city') return '🏙️';
    return '🏊';
  };

  const getTierIcon = (tier) => {
    if (tier === 'daily') return '⭐';
    if (tier === 'weekly') return '🏆';
    return '👑';
  };

  if (checkingAdmin || loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-purple-600"></div>
      </div>
    );
  }

  if (!isAdmin) return null;

  return (
    <>
      <Head>
        <title>Draw Winner - Admin | Abbaa Carraa</title>
      </Head>
      
      <AdminLayout
        title="Draw Winner"
        subtitle="Select a program, choose a pool, and draw the lucky winner"
        icon="🎲"
        bgGradient="from-purple-600 to-pink-600"
        user={user}
        profile={profile}
        activeTab="draw"
      >
        <div className="bg-white rounded-2xl shadow-xl overflow-hidden">
          <div className="p-6">
            {/* Program Selection */}
            <div className="mb-6">
              <label className="block text-sm font-medium text-gray-700 mb-2">Select Program</label>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <button onClick={() => { setSelectedProgram('merkato'); setSelectedPool(null); setSelectedCity(null); setWinner(null); }} className={`p-3 rounded-xl text-center transition ${selectedProgram === 'merkato' ? 'bg-gradient-to-r from-yellow-500 to-orange-600 text-white shadow-lg' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>
                  <div className="text-2xl">🏪</div><div className="font-semibold text-sm">Merkato VIP</div>
                </button>
                <button onClick={() => { setSelectedProgram('city'); setSelectedPool(null); setSelectedCity(null); setWinner(null); }} className={`p-3 rounded-xl text-center transition ${selectedProgram === 'city' ? 'bg-gradient-to-r from-gray-700 to-gray-900 text-white shadow-lg' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>
                  <div className="text-2xl">🏙️</div><div className="font-semibold text-sm">City VIP</div>
                </button>
                <button onClick={() => { setSelectedProgram('regular'); setSelectedPool(null); setSelectedCity(null); setWinner(null); }} className={`p-3 rounded-xl text-center transition ${selectedProgram === 'regular' ? 'bg-gradient-to-r from-green-600 to-teal-600 text-white shadow-lg' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>
                  <div className="text-2xl">🏊</div><div className="font-semibold text-sm">Regular Pools</div>
                </button>
                <button onClick={() => { setSelectedProgram('shop'); setSelectedPool(null); setSelectedCity(null); setWinner(null); }} className={`p-3 rounded-xl text-center transition ${selectedProgram === 'shop' ? 'bg-gradient-to-r from-blue-600 to-cyan-600 text-white shadow-lg' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>
                  <div className="text-2xl">🛍️</div><div className="font-semibold text-sm">Shop Offers</div>
                </button>
              </div>
            </div>
            
            {/* Merkato VIP Selection */}
            {selectedProgram === 'merkato' && (
              <div className="mb-6">
                <label className="block text-sm font-medium text-gray-700 mb-2">Select Merkato Pool</label>
                <select onChange={(e) => { const pool = merkatoPools.find(p => p.id === e.target.value); setSelectedPool(pool); setWinner(null); }} className="w-full border rounded-lg px-4 py-2 focus:ring-2 focus:ring-purple-500">
                  <option value="">-- Select a pool --</option>
                  {merkatoPools.map(pool => (
                    <option key={pool.id} value={pool.id}>{getTierIcon(pool.tier)} {pool.name} - {formatNumber(pool.prize_amount)} ETB</option>
                  ))}
                </select>
                {merkatoPools.length === 0 && <p className="text-sm text-gray-500 mt-2">No active Merkato pools available.</p>}
              </div>
            )}
            
            {/* City VIP Selection */}
            {selectedProgram === 'city' && (
              <>
                <div className="mb-4">
                  <label className="block text-sm font-medium text-gray-700 mb-2">Select City</label>
                  <select onChange={(e) => setSelectedCity(e.target.value)} className="w-full border rounded-lg px-4 py-2 focus:ring-2 focus:ring-purple-500">
                    <option value="">-- Select a city --</option>
                    {cities.map(city => (<option key={city.city} value={city.city}>🏙️ {city.cityName || city.city}</option>))}
                  </select>
                </div>
                <div className="mb-6">
                  <label className="block text-sm font-medium text-gray-700 mb-2">Select Pool Type</label>
                  <div className="grid grid-cols-3 gap-3">
                    {Object.entries(poolTypes).map(([type, config]) => (
                      <button key={type} onClick={() => setSelectedPoolType(type)} className={`p-3 rounded-xl text-center transition ${selectedPoolType === type ? `bg-gradient-to-r ${config.color} text-white shadow-lg` : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>
                        <div className="text-2xl">{config.icon}</div><div className="font-bold text-sm">{config.name}</div>
                        <div className="text-xs mt-1">{cityStats[selectedCity]?.[type]?.total_seats || 0} configured seats</div>
                        <div className="text-xs font-semibold mt-1">{formatNumber(cityStats[selectedCity]?.[type]?.prize || 0)} ETB</div>
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
            
            {selectedProgram === 'shop' && (
              <div className="mb-6">
                <label className="block text-sm font-medium text-gray-700 mb-2">Select Independent Shop Offer</label>
                <select onChange={e=>{const shop=shopOffers.find(item=>item.id===e.target.value);setSelectedPool(shop);setWinner(null);}} className="w-full border rounded-lg px-4 py-2">
                  <option value="">-- Select a shop offer --</option>
                  {shopOffers.map(shop=><option key={shop.id} value={shop.id}>{shop.shop_name} — {shop.offer_type} — ETB {formatNumber(shop.prize_value||0)}</option>)}
                </select>
                {shopOffers.length===0&&<p className="text-sm text-gray-500 mt-2">No active, unpaused shop offers are ready for a draw.</p>}
                {selectedPool&&selectedProgram==='shop'&&<p className="text-xs text-slate-600 mt-2">Target: ETB {formatNumber((selectedPool.contribution_amount||0)*(selectedPool.total_seats||0))} • Winners: {selectedPool.number_of_winners||1}</p>}
              </div>
            )}

            {/* Regular Pools Selection */}
            {selectedProgram === 'regular' && (
              <div className="mb-6">
                <label className="block text-sm font-medium text-gray-700 mb-2">Select Regular Pool</label>
                <select onChange={(e) => { const pool = regularPools.find(p => p.id === e.target.value); setSelectedPool(pool); setWinner(null); }} className="w-full border rounded-lg px-4 py-2 focus:ring-2 focus:ring-purple-500">
                  <option value="">-- Select a pool --</option>
                  {regularPools.map(pool => (<option key={pool.id} value={pool.id}>🎯 {pool.prize_name} - {formatNumber(pool.target_amount)} ETB</option>))}
                </select>
                {regularPools.length === 0 && <p className="text-sm text-gray-500 mt-2">No active regular pools available.</p>}
              </div>
            )}
            
            {/* Winner Display */}
            {winner && (
              <div className="bg-gradient-to-r from-yellow-50 to-orange-50 rounded-xl p-6 mb-6 border-2 border-yellow-400">
                <div className="text-center">
                  <div className="text-6xl mb-3">🏆</div>
                  <h3 className="text-2xl font-bold text-gray-800">WINNER!</h3>
                  <p className="text-4xl font-bold text-green-600 my-3">{formatNumber(winner.prize)} ETB</p>
                  <div className="bg-white rounded-lg p-4 mt-4 text-left">
                    {(winner.winners || [winner]).map((entry, index) => (
                      <div key={entry.contribution_id || entry.seat_number || index} className="py-2 border-b last:border-b-0">
                        <p className="font-semibold">Winner {entry.winner_number || index + 1}</p>
                        <p className="text-gray-700 text-sm">User ID: {entry.user_id || 'Not returned'}</p>
                        <p className="text-green-700 text-sm font-semibold">Prize: ETB {formatNumber(Number(entry.prize_amount || winner.prize))}</p>
                        <p className="text-gray-500 text-xs">Seat: {entry.seat_number || 'Not returned'}</p>
                      </div>
                    ))}
                  </div>
                  <p className="text-sm text-gray-500 mt-4">{winner.poolName}</p>
                </div>
              </div>
            )}
            
            {/* Draw Button */}
            {(selectedPool || selectedCity) && !winner && (
              <button onClick={() => setShowConfirm(true)} disabled={drawing} className="w-full bg-gradient-to-r from-purple-600 to-pink-600 text-white py-3 rounded-lg font-semibold hover:shadow-lg transition disabled:opacity-50">
                {drawing ? <span className="flex items-center justify-center gap-2"><div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div> Drawing...</span> : '🎲 Draw Winner Now'}
              </button>
            )}
          </div>
        </div>
      </AdminLayout>
      
      {/* Confirm Modal */}
      {showConfirm && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg p-6 max-w-md w-full">
            <h2 className="text-xl font-bold mb-4">Confirm Draw</h2>
            <p className="text-gray-600 mb-4">Are you sure you want to run the draw for <strong>{selectedPool?.name || selectedCity || selectedPool?.prize_name}</strong>?</p>
            <p className="text-sm text-red-500 mb-6">⚠️ This action cannot be undone. A winner will be randomly selected.</p>
            <div className="flex gap-3">
              <button onClick={executeDraw} disabled={drawing} className="flex-1 bg-purple-600 text-white py-2 rounded-lg hover:bg-purple-700">Yes, Draw Winner</button>
              <button onClick={() => setShowConfirm(false)} className="flex-1 bg-gray-300 py-2 rounded-lg hover:bg-gray-400">Cancel</button>
            </div>
          </div>
        </div>
      )}
      
      {/* Winner Details Modal */}
      {showWinnerDetails && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg p-6 max-w-md w-full">
            <div className="text-center mb-4"><div className="text-6xl mb-2">🏆</div><h2 className="text-2xl font-bold text-green-600">Winner Selected!</h2></div>
            <div className="space-y-3 mb-6">
              <div className="border-b pb-2"><p className="text-sm text-gray-500">Pool</p><p className="font-semibold">{showWinnerDetails.poolName}</p></div>
              <div className="border-b pb-2">
                <p className="text-sm text-gray-500">Audited winners</p>
                {(showWinnerDetails.winners || []).map((entry, index) => (
                  <div key={entry.contribution_id || entry.seat_number || index} className="py-2">
                    <p className="font-semibold">Winner {entry.winner_number || index + 1}</p>
                    <p className="text-sm">User ID: {entry.user_id}</p>
                    <p className="text-sm text-green-600">ETB {formatNumber(Number(entry.prize_amount || 0))}</p>
                    <p className="text-xs text-gray-500">Seat {entry.seat_number}</p>
                  </div>
                ))}
              </div>
              {showWinnerDetails.audit?.eligible_set_sha256 && (
                <div className="border-b pb-2"><p className="text-sm text-gray-500">Eligible-set SHA-256</p><p className="text-xs font-mono break-all">{showWinnerDetails.audit.eligible_set_sha256}</p></div>
              )}
            </div>
            {showWinnerDetails.winners?.length > 1 && (
              <div className="mb-5 border-t pt-4">
                <h3 className="font-bold mb-2">All selected winners</h3>
                <div className="space-y-2 max-h-48 overflow-y-auto">
                  {showWinnerDetails.winners.map((item, index) => (
                    <div key={item.id || item.entry_id || index} className="rounded-lg bg-gray-50 p-3 text-sm">
                      <p className="font-semibold">Winner #{item.winner_rank || item.rank || index + 1}: {item.full_name || item.user_name || 'Verified participant'}</p>
                      <p className="text-gray-600">Seat {item.seat_number} • ETB {formatNumber(item.prize_amount || 0)}</p>
                      <p className="text-xs text-gray-500">Cash equivalent: ETB {formatNumber(item.cash_equivalent_value || item.prize_amount || 0)} • Fulfillment: {item.fulfillment_date || 'As published in the pool'}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {showWinnerDetails.audit?.eligible_set_sha256 && (
              <div className="mb-4 rounded-lg bg-gray-50 p-3 text-xs break-all">
                <p className="font-semibold">Draw audit</p>
                <p>Eligible paid seats: {showWinnerDetails.audit.eligible_ticket_count}</p>
                <p>Eligible set hash: {showWinnerDetails.audit.eligible_set_sha256}</p>
                <p>Selection algorithm: {showWinnerDetails.audit.algorithm}</p>
              </div>
            )}
            <button onClick={() => setShowWinnerDetails(null)} className="w-full bg-green-600 text-white py-2 rounded-lg hover:bg-green-700">Close</button>
          </div>
        </div>
      )}
    </>
  );
}
