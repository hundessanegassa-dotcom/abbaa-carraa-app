// components/PoolCard.js - COMPLETE FIXED with language prop
import Link from 'next/link';
import { useState, useEffect } from 'react';

export default function PoolCard({ pool, featured = false, language = 'am', showSeatInventory = false }) {
  const [imageError, setImageError] = useState(false);
  const [seatInventory, setSeatInventory] = useState([]);
  const [seatsLoading, setSeatsLoading] = useState(false);
  
  useEffect(() => {
    let active = true;
    if (!showSeatInventory || !pool?.id) {
      setSeatsLoading(false);
      return () => { active = false; };
    }
    setSeatsLoading(true);
    const inventoryKind = pool.seat_inventory_kind || 'regular';
    const inventoryId = pool.seat_inventory_id || pool.id;
    fetch('/api/pools/seats?kind=' + encodeURIComponent(inventoryKind) + '&id=' + encodeURIComponent(inventoryId))
      .then(response => response.ok ? response.json() : Promise.reject(new Error('Seat inventory unavailable')))
      .then(result => { if (active) setSeatInventory(result.seats || []); })
      .catch(error => { console.warn('Pool seat inventory unavailable:', error.message); if (active) setSeatInventory([]); })
      .finally(() => { if (active) setSeatsLoading(false); });
    return () => { active = false; };
  }, [showSeatInventory, pool?.id, pool?.seat_inventory_kind, pool?.seat_inventory_id]);

  if (!pool) return null;

  const {
    id,
    title,
    prize_name,
    prize_image,
    image_url,
    banner_url,
    entry_fee,
    contribution_amount,
    target_amount,
    current_amount,
    total_seats,
    required_collection,
    cash_equivalent_value,
    prize_fulfillment_date,
    number_of_winners,
    status,
    end_date
  } = pool;

  // Get the actual entry fee and prize amount
  const entryFee = entry_fee || contribution_amount || 10;
  const prizeAmount = cash_equivalent_value || target_amount || 0;
  const isActive = status === 'active';
  const isCompleted = status === 'completed';

  // Calculate progress
  const collectionTarget = Number(required_collection) > 0 ? Number(required_collection) : Number(target_amount || 0) * 1.2;
  const progress = collectionTarget > 0 ? (Number(current_amount || 0) / collectionTarget) * 100 : 0;
  const seatCount = Number(total_seats) > 0 ? Number(total_seats) : (entryFee > 0 ? Math.ceil(collectionTarget / entryFee) : 0);

  // Format currency - FULL NUMBERS (no K or M)
  const formatCurrency = (amount) => {
    if (!amount) return '0';
    return amount.toLocaleString();
  };

  // Get days left
  const getDaysLeft = () => {
    if (!end_date || isCompleted) return null;
    const days = Math.ceil((new Date(end_date) - new Date()) / (1000 * 60 * 60 * 24));
    return days > 0 ? days : 0;
  };

  const daysLeft = getDaysLeft();

  // Get image source
  const getImageSrc = () => {
    if (imageError) return null;
    return banner_url || prize_image || image_url || null;
  };

  const imageSrc = getImageSrc();

  // Prize emoji
  const getPrizeEmoji = () => {
    const name = (prize_name || title || '').toLowerCase();
    if (name.includes('car') || name.includes('vehicle') || name.includes('🚗')) return '🚗';
    if (name.includes('house') || name.includes('home') || name.includes('property')) return '🏠';
    if (name.includes('cash') || name.includes('money')) return '💰';
    if (name.includes('phone') || name.includes('electronics')) return '📱';
    if (name.includes('machinery') || name.includes('machine')) return '🏭';
    if (name.includes('gold') || name.includes('jewelry')) return '💎';
    if (name.includes('vip') || name.includes('merkato')) return '👑';
    if (name.includes('city')) return '🏙️';
    return '🎁';
  };

  // Get status text based on language
  const getStatusText = () => {
    if (isCompleted) return 'Won';
    if (isActive) return 'Live';
    return 'Ended';
  };

  const getStatusEmoji = () => {
    if (isCompleted) return '✅';
    if (isActive) return '🔴';
    return '⏸️';
  };

  return (
    <Link href={`/pools/${id}`} className="block h-full">
      <div className={`group bg-white rounded-3xl overflow-hidden shadow-sm hover:shadow-xl hover:-translate-y-1 transition-all duration-300 h-full flex flex-col border ${
        featured ? 'border-emerald-400 ring-1 ring-emerald-200' : 'border-slate-200'
      }`}>
        
        {/* Prize Image */}
        <div className="relative w-full aspect-[16/10] bg-gradient-to-br from-gray-100 to-gray-200 overflow-hidden">
          {imageSrc && !imageError ? (
            <img
              src={imageSrc}
              alt={prize_name || title || 'Prize'}
              className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
              loading="lazy"
              onError={() => setImageError(true)}
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-slate-800 via-slate-700 to-emerald-900 text-white">
              <span className="rounded-full border border-white/20 bg-white/10 px-4 py-2 text-xs font-bold uppercase tracking-[0.2em]">Prize</span>
              <span className="mt-3 max-w-[80%] text-center text-sm font-semibold">{prize_name || title || 'Prize details'}</span>
            </div>
          )}
          
        </div>

        {/* Clear information row: badges stay outside the prize photograph */}
        <div className="flex flex-wrap items-center gap-2 px-3 pt-3">
          <span className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-bold text-white ${
            isCompleted ? 'bg-green-600' : isActive ? 'bg-red-600' : 'bg-gray-600'
          }`}>
            {getStatusEmoji()} {getStatusText()}
          </span>
          {featured && (
            <span className="inline-flex items-center rounded-full bg-yellow-100 text-yellow-800 px-3 py-1 text-xs font-bold">
              ⭐ {'Featured'}
            </span>
          )}

          {daysLeft !== null && daysLeft > 0 && isActive && (
            <span className="inline-flex items-center rounded-full bg-gray-100 text-gray-700 px-3 py-1 text-xs font-medium">
              ⏰ {daysLeft} {'days left'}
            </span>
          )}
        </div>

        {/* Content */}
        <div className="p-5 flex flex-col flex-grow">
          {/* Prize Name */}
          <h3 className="text-base font-bold text-gray-800 line-clamp-1 mb-1">
            {prize_name || title || ('Prize')}
          </h3>
          
          {/* Description */}
          {pool.description && (
            <p className="text-xs text-gray-500 line-clamp-1 mb-3">
              {pool.description}
            </p>
          )}

          {/* MAIN INFO: Pay → Win - Bilingual */}
          <div className="bg-gradient-to-r from-emerald-50 to-teal-50 rounded-2xl p-4 mb-4 border border-emerald-100">
            <div className="flex items-center justify-between">
              <div className="text-center flex-1">
                <div className="text-[10px] text-gray-500 font-medium">🎫 {'Pay'}</div>
                <div className="text-lg sm:text-xl font-extrabold text-emerald-700">
                  ETB {formatCurrency(entryFee)}
                </div>
              </div>
              
              <div className="text-2xl text-green-500 px-2">→</div>
              
              <div className="text-center flex-1">
                <div className="text-[10px] text-gray-500 font-medium">🏆 {'Win'}</div>
                <div className="text-lg sm:text-xl font-extrabold text-amber-700">
                  ETB {formatCurrency(prizeAmount)}
                </div>
              </div>
            </div>
          </div>

          {/* Progress Bar */}
          {isActive && (
            <div className="mb-3">
              <div className="flex justify-between text-[10px] text-gray-500 mb-1">
                <span>{'Progress'}</span>
                <span>{Math.min(Math.round(progress), 100)}%</span>
              </div>
              <div className="w-full bg-gray-200 rounded-full h-1.5 overflow-hidden">
                <div 
                  className="h-full bg-gradient-to-r from-green-500 to-teal-500 rounded-full transition-all duration-500"
                  style={{ width: `${Math.min(progress, 100)}%` }}
                />
              </div>
            </div>
          )}

          {/* Stats - Bilingual */}
          {isActive && (
            <div className="grid grid-cols-2 gap-2 text-[10px] text-gray-500 mb-3">
              <div className="flex items-center gap-1">
                <span>👥</span>
                <span>{current_amount ? Math.floor(current_amount / entryFee) : 0} {'joined'}</span>
              </div>
              <div className="flex items-center gap-1">
                <span>🎯</span>
                <span>{seatCount.toLocaleString()} {'total seats'}</span>
              </div>
            </div>
          )}

          {isActive && showSeatInventory && (
            <div className="mb-3 rounded-lg border border-gray-200 p-2">
              <div className="flex justify-between text-[10px] text-gray-500 mb-1">
                <span>{'Seat status'}</span>
                <span>{seatInventory.length ? seatInventory.length.toLocaleString() : seatCount.toLocaleString()} / {seatCount.toLocaleString()}</span>
              </div>
              <div className="max-h-16 overflow-y-auto rounded-lg bg-gray-50 p-2 text-[10px] leading-5 font-mono break-words">
                {seatsLoading ? 'Loading seat numbers…' : seatInventory.length
                  ? seatInventory.map(seat => `${seat.seat_number}${seat.status === 'taken' ? '●' : seat.status === 'reserved' || seat.status === 'pending_payment' ? '◐' : '○'}`).join(' · ')
                  : ('Seat inventory is not initialized yet')}
              </div>
              <p className="text-[9px] text-gray-400 mt-1">○ Available · ◐ Reserved · ● Paid</p>
            </div>
          )}

          {/* Action Button - Bilingual */}
          <div className="mt-auto">
            {isCompleted ? (
              <div className="w-full bg-gradient-to-r from-blue-500 to-indigo-500 text-white text-center py-2.5 rounded-xl font-semibold text-sm">
                🏆 {'Winner Announced'}
              </div>
            ) : isActive ? (
              <span className="flex w-full items-center justify-between rounded-xl bg-gradient-to-r from-emerald-700 to-teal-700 px-4 py-3 text-sm font-bold text-white shadow-sm transition group-hover:from-emerald-800 group-hover:to-teal-800">
                <span>Join pool</span><span>ETB {formatCurrency(entryFee)} →</span>
              </span>
            ) : (
              <div className="w-full bg-gray-400 text-white text-center py-2.5 rounded-xl font-semibold text-sm">
                ⏳ {'Coming Soon'}
              </div>
            )}
          </div>

          {/* Footer - Bilingual */}
          {isActive && (
            <p className="text-center text-[8px] text-gray-400 mt-2">
              💰 {'Cash equivalent guaranteed'}
              {cash_equivalent_value ? ` • ETB ${formatCurrency(Number(cash_equivalent_value))}` : ''}
              {prize_fulfillment_date ? ` • ${new Date(prize_fulfillment_date).toLocaleDateString()}` : ''}
              {number_of_winners ? ` • ${number_of_winners} winner(s)` : ''}
            </p>
          )}
        </div>
      </div>
    </Link>
  );
}
