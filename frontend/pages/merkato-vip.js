// pages/merkato-vip.js - COMPLETE WITH 5 TIERS & UNIFIED THEATER SEAT SELECTOR
import { useRouter } from 'next/router';
import { useState, useEffect, useRef } from 'react';
import { supabase } from '../lib/supabase';
import Head from 'next/head';
import Link from 'next/link';
import toast from 'react-hot-toast';
import NoSSR from '../components/NoSSR';
import TopCitySelector from '../components/TopCitySelector';
import PoolCard from '../components/PoolCard';
import TicketImage from '../components/TicketImage';
import SeatSelector from '../components/SeatSelector';

// ✅ 5 TIERS FOR MERKATO VIP
export const MERKATO_TIERS = {
  silver: {
    id: 'silver',
    labelEn: 'Silver',
    labelAm: 'ብር',
    icon: '🥈',
    image_url: `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 250" width="100%" height="100%"><defs><linearGradient id="silver-grad" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="%23e2e8f0"/><stop offset="50%" stop-color="%2394a3b8"/><stop offset="100%" stop-color="%23475569"/></linearGradient><linearGradient id="shine" x1="0%" y1="100%" x2="100%" y2="0%"><stop offset="0%" stop-color="%23ffffff" stop-opacity="0"/><stop offset="50%" stop-color="%23ffffff" stop-opacity="0.4"/><stop offset="100%" stop-color="%23ffffff" stop-opacity="0"/></linearGradient></defs><rect width="400" height="250" rx="20" fill="url(%23silver-grad)"/><path d="M 200 40 L 320 80 L 290 200 L 110 200 L 80 80 Z" fill="%23cbd5e1" stroke="%2394a3b8" stroke-width="4" opacity="0.9"/><text x="200" y="145" font-family="system-ui" font-size="24" font-weight="bold" fill="%23475569" text-anchor="middle" letter-spacing="4">SILVER 999</text><rect width="400" height="250" rx="20" fill="url(%23shine)"/></svg>`,
    contribution: 100,
    prize: 100000,
    seats: 1200,
    color: 'from-gray-400 to-gray-500',
    badge: 'Silver',
    tier: 1,
    end_date: '2026-12-31T23:59:59'
  },
  gold: {
    id: 'gold',
    labelEn: 'Gold',
    labelAm: 'ወርቅ',
    icon: '🥇',
    image_url: `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 250" width="100%" height="100%"><defs><linearGradient id="gold-grad" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="%23fef08a"/><stop offset="50%" stop-color="%23eab308"/><stop offset="100%" stop-color="%23854d0e"/></linearGradient><linearGradient id="shine" x1="0%" y1="100%" x2="100%" y2="0%"><stop offset="0%" stop-color="%23ffffff" stop-opacity="0"/><stop offset="50%" stop-color="%23ffffff" stop-opacity="0.5"/><stop offset="100%" stop-color="%23ffffff" stop-opacity="0"/></linearGradient></defs><rect width="400" height="250" rx="20" fill="url(%23gold-grad)"/><path d="M 200 40 L 320 80 L 290 200 L 110 200 L 80 80 Z" fill="%23fef08a" stroke="%23ca8a04" stroke-width="4" opacity="0.9"/><text x="200" y="145" font-family="system-ui" font-size="24" font-weight="bold" fill="%23854d0e" text-anchor="middle" letter-spacing="4">FINE GOLD 99.9</text><rect width="400" height="250" rx="20" fill="url(%23shine)"/></svg>`,
    contribution: 500,
    prize: 500000,
    seats: 1200,
    color: 'from-yellow-400 to-yellow-600',
    badge: 'Gold',
    tier: 2,
    end_date: '2026-12-31T23:59:59'
  },
  platinum: {
    id: 'platinum',
    labelEn: 'Platinum',
    labelAm: 'ፕላቲኒየም',
    icon: '💎',
    image_url: `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 250" width="100%" height="100%"><defs><linearGradient id="plat-grad" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="%23f1f5f9"/><stop offset="50%" stop-color="%23cbd5e1"/><stop offset="100%" stop-color="%2364748b"/></linearGradient><linearGradient id="shine" x1="0%" y1="100%" x2="100%" y2="0%"><stop offset="0%" stop-color="%23ffffff" stop-opacity="0"/><stop offset="50%" stop-color="%23ffffff" stop-opacity="0.6"/><stop offset="100%" stop-color="%23ffffff" stop-opacity="0"/></linearGradient></defs><rect width="400" height="250" rx="20" fill="url(%23plat-grad)"/><circle cx="200" cy="125" r="60" fill="none" stroke="%23cbd5e1" stroke-width="8" opacity="0.4"/><text x="200" y="135" font-family="system-ui" font-size="26" font-weight="bold" fill="%23334155" text-anchor="middle" letter-spacing="6">PLATINUM</text><rect width="400" height="250" rx="20" fill="url(%23shine)"/></svg>`,
    contribution: 1000,
    prize: 2000000,
    seats: 2400,
    color: 'from-gray-300 to-blue-400',
    badge: 'Platinum',
    tier: 3,
    end_date: '2026-12-31T23:59:59'
  },
  diamond: {
    id: 'diamond',
    labelEn: 'Diamond',
    labelAm: 'አልማዝ',
    icon: '💠',
    image_url: `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 250" width="100%" height="100%"><defs><linearGradient id="diam-grad" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="%23ecfeff"/><stop offset="50%" stop-color="%2322d3ee"/><stop offset="100%" stop-color="%230369a1"/></linearGradient><linearGradient id="shine" x1="0%" y1="100%" x2="100%" y2="0%"><stop offset="0%" stop-color="%23ffffff" stop-opacity="0"/><stop offset="50%" stop-color="%23ffffff" stop-opacity="0.6"/><stop offset="100%" stop-color="%23ffffff" stop-opacity="0"/></linearGradient></defs><rect width="400" height="250" rx="20" fill="url(%23diam-grad)"/><polygon points="200,40 280,100 200,210 120,100" fill="%23cffafe" stroke="%2322d3ee" stroke-width="4" opacity="0.8"/><line x1="200" y1="40" x2="200" y2="210" stroke="%2322d3ee" stroke-width="2" opacity="0.5"/><line x1="120" y1="100" x2="280" y2="100" stroke="%2322d3ee" stroke-width="2" opacity="0.5"/><rect width="400" height="250" rx="20" fill="url(%23shine)"/></svg>`,
    contribution: 2500,
    prize: 5000000,
    seats: 2400,
    color: 'from-blue-400 to-cyan-400',
    badge: 'Diamond',
    tier: 4,
    end_date: '2026-12-31T23:59:59'
  },
  royal: {
    id: 'royal',
    labelEn: 'Royal',
    labelAm: 'ንጉሣዊ',
    icon: '👑',
    image_url: `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 250" width="100%" height="100%"><defs><linearGradient id="royal-grad" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="%23fae8ff"/><stop offset="50%" stop-color="%23d946ef"/><stop offset="100%" stop-color="%23701a75"/></linearGradient><linearGradient id="shine" x1="0%" y1="100%" x2="100%" y2="0%"><stop offset="0%" stop-color="%23ffffff" stop-opacity="0"/><stop offset="50%" stop-color="%23ffffff" stop-opacity="0.7"/><stop offset="100%" stop-color="%23ffffff" stop-opacity="0"/></linearGradient></defs><rect width="400" height="250" rx="20" fill="url(%23royal-grad)"/><path d="M 120 180 L 100 100 L 150 140 L 200 80 L 250 140 L 300 100 L 280 180 Z" fill="%23fdf4ff" stroke="%23d946ef" stroke-width="4" opacity="0.8"/><circle cx="100" cy="100" r="6" fill="%23fdbaf8"/><circle cx="200" cy="80" r="8" fill="%23fdbaf8"/><circle cx="300" cy="100" r="6" fill="%23fdbaf8"/><rect width="400" height="250" rx="20" fill="url(%23shine)"/></svg>`,
    contribution: 5000,
    prize: 10000000,
    seats: 2400,
    color: 'from-purple-500 to-pink-500',
    badge: 'Royal',
    tier: 5,
    end_date: '2026-12-31T23:59:59'
  }
};

// Helper function to get draw schedule text
function getDrawScheduleText(tierId, language) {
  const schedules = {
    silver: { en: 'Daily Draw', am: 'ዕለታዊ እጣ' },
    gold: { en: 'Daily Draw', am: 'ዕለታዊ እጣ' },
    platinum: { en: 'Weekly Draw', am: 'ሳምንታዊ እጣ' },
    diamond: { en: 'Weekly Draw', am: 'ሳምንታዊ እጣ' },
    royal: { en: 'Monthly Draw', am: 'ወርሃዊ እጣ' }
  };
  return schedules[tierId]?.[language] || schedules.silver[language];
}

export default function MerkatoVIP() {
  const router = useRouter();
  useEffect(() => {
    if (!router.isReady) return;
    const requestedType = ['daily', 'weekly', 'monthly'].includes(String(router.query.type))
      ? String(router.query.type)
      : 'daily';
    router.replace(`/merkato-seat?type=${requestedType}`);
  }, [router.isReady, router.query.type]);
  const isMounted = useRef(true);
  useEffect(() => () => { isMounted.current = false; }, []);
  const [language, setLanguage] = useState('am');
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(false);
  const [showTiers, setShowTiers] = useState(true);
  const [showSeats, setShowSeats] = useState(false);
  const [showPayment, setShowPayment] = useState(false);
  const [showTicket, setShowTicket] = useState(false);
  const [selectedTierId, setSelectedTierId] = useState(null);
  const [selectedTier, setSelectedTier] = useState(null);
  const [participantId, setParticipantId] = useState(null);
  const [participantData, setParticipantData] = useState(null);
  const [selectedSeats, setSelectedSeats] = useState([]);
  const [selectedFile, setSelectedFile] = useState(null);
  const [paymentMethod, setPaymentMethod] = useState('telebirr');
  const [paymentReference, setPaymentReference] = useState('');
  const [previewUrl, setPreviewUrl] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [checkingUser, setCheckingUser] = useState(true);
  const [is3D, setIs3D] = useState(false);
  const [ticketVerified, setTicketVerified] = useState(false);
  const [checkingVerification, setCheckingVerification] = useState(false);
  const [paymentSubmitted, setPaymentSubmitted] = useState(false);

  // Load language preference
  useEffect(() => {
    const savedLang = localStorage.getItem('appLanguage');
    if (savedLang === 'am' || savedLang === 'en') {
      setLanguage(savedLang);
    }
    checkUser();
  }, []);

  // Check ticket verification status periodically
  useEffect(() => {
    if (participantId && paymentSubmitted) {
      checkVerificationStatus();
      
      const interval = setInterval(checkVerificationStatus, 30000);
      return () => clearInterval(interval);
    }
  }, [participantId, paymentSubmitted]);

  const toggleLanguage = () => {
    const newLang = language === 'am' ? 'en' : 'am';
    setLanguage(newLang);
    localStorage.setItem('appLanguage', newLang);
  };

  const [dbPools, setDbPools] = useState([]);

  useEffect(() => {
    fetchDbPools();
  }, []);

  const fetchDbPools = async () => {
    try {
      const response = await fetch('/api/merkato/pools');
      if (!response.ok) throw new Error('Could not load Merkato VIP pools');
      const result = await response.json();
      const legacy = (result.legacy || []).map(pool => ({
        ...pool,
        title_en: pool.prize_name,
        title_am: pool.prize_name,
        entry_fee: pool.entry_fee || pool.contribution_amount,
        banner_url: pool.banner_url,
        category: 'merkato_vip',
        seat_inventory_kind: 'regular',
        seat_inventory_id: pool.id
      }));
      const configured = (result.configured || []).map(pool => ({
        ...pool,
        prize_name: pool.name,
        title_en: pool.name,
        title_am: pool.name,
        entry_fee: pool.contribution_amount,
        target_amount: pool.prize_amount,
        current_amount: pool.total_collected || 0,
        banner_url: pool.banner_url,
        category: 'merkato_vip',
        seat_inventory_kind: 'merkato',
        seat_inventory_id: 'merkato_' + pool.tier,
        tier: pool.tier,
        number_of_winners: pool.winner_count || 1
      }));
      setDbPools([...configured, ...legacy]);
    } catch (e) {
      console.error('Merkato pool loading failed:', e);
    }
  };

  const checkUser = async () => {
    setCheckingUser(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      setUser(user);
      
      const { tier } = router.query;
      if (user && tier && MERKATO_TIERS[tier]) {
        setSelectedTierId(tier);
        setSelectedTier(MERKATO_TIERS[tier]);
        setShowTiers(false);
        setShowSeats(true);
        router.replace('/merkato-vip', undefined, { shallow: true });
      }
    } catch (error) {
      console.error('Error checking user:', error);
    } finally {
      setCheckingUser(false);
    }
  };

  const checkVerificationStatus = async () => {
    if (!participantId || !user?.id || checkingVerification) return;
    setCheckingVerification(true);
    try {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session?.access_token) throw new Error('Please sign in again');
      const response = await fetch(`/api/payments/manual/submit?programType=merkato&participantId=${encodeURIComponent(participantId)}`, {
        headers: { Authorization: 'Bearer ' + session.access_token }
      });
      const result = await response.json();
      if (!response.ok || !result.participant) throw new Error(result.error || 'Could not refresh payment status');
      if (result.participant && isMounted.current) setParticipantData(result.participant);
      if (result.participant?.payment_status === 'verified' && isMounted.current && !ticketVerified) {
        setTicketVerified(true);
        toast.success(language === 'am'
          ? '✅ ቲኬትዎ ተረጋግጧል! የተረጋገጠ ቲኬትዎን ያውርዱ'
          : 'Your payment is verified. Your PNG ticket is ready');
      }
    } catch (error) {
      console.error('Error checking verification:', error);
    } finally {
      if (isMounted.current) setCheckingVerification(false);
    }
  };

  const handleTierSelect = (tierId) => {
    if (!user) {
      const redirectUrl = `/merkato-vip?tier=${tierId}`;
      localStorage.setItem('abbaa_redirect_after_login', redirectUrl);
      sessionStorage.setItem('redirectAfterLogin', redirectUrl);
      toast.loading(language === 'am' ? 'እባክዎ ወደ ስርዓት ይግቡ...' : 'Please login...');
      router.push('/login');
      return;
    }
    setSelectedTierId(tierId);
    setSelectedTier(MERKATO_TIERS[tierId]);
    setShowTiers(false);
    setShowSeats(true);
  };

  const handleSeatsSelected = async ({ seats, totalAmount, seatCount, tier }) => {
    const tierConfig = MERKATO_TIERS[tier];
    setLoading(true);
    
    try {
      const ticketNumber = `MK-${tier.toUpperCase()}-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
      
      const { data: participant, error } = await supabase
        .from('merkato_vip_participants')
        .insert({
          user_id: user.id,
          user_email: user.email,
          user_name: user.user_metadata?.full_name || user.email?.split('@')[0] || 'User',
          tier: tier,
          pool_type: tier,
          seat_numbers: seats,
          contribution_amount: totalAmount,
          prize_amount: tierConfig?.prize || selectedTier?.prize || 1000000,
          payment_status: 'pending',
          ticket_number: ticketNumber,
          status: 'active',
          created_at: new Date().toISOString()
        })
        .select()
        .single();
      
      if (error) throw error;
      
      setParticipantId(participant.id);
      setSelectedSeats(seats);
      setShowSeats(false);
      setShowPayment(true);
      
      toast.success(language === 'am' ? 'መቀመጫዎች ተይዘዋል! እባክዎ ክፍያ ይፈጽሙ' : 'Seats reserved! Please complete payment.');
      
    } catch (error) {
      console.error('Error:', error);
      toast.error(language === 'am' ? 'መቀመጫዎችን ማስያዝ አልተቻለም' : 'Failed to reserve seats');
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
      toast.error(language === 'am' ? 'እባክዎ የክፍያ ማስረጃ ይስቀሉ' : 'Please upload payment screenshot');
      return;
    }
    
    setIsSubmitting(true);
    const loadingToast = toast.loading(language === 'am' ? 'የክፍያ ማስረጃ በላይናላይ ላይ እየተሰቀለ ነው...' : 'Uploading payment screenshot...');
    
    try {
      const compressedFile = await compressImage(selectedFile);
      const fileName = `merkato-payments/${participantId}/${Date.now()}.jpg`;
      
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
          paymentMethod: paymentMethod === 'cbe' ? 'bank_transfer' : 'telebirr',
          reference: paymentReference.trim(),
          proofPath: fileName
        })
      });
      const result = await response.json();
      if (!response.ok || !result.success || !result.participant) {
        throw new Error(result.error || 'Payment proof could not be submitted');
      }
      setParticipantData(result.participant);
      setPaymentSubmitted(true);
      setShowPayment(false);
      setShowTicket(true);
      
      toast.success(language === 'am' ? 'ክፍያ ተልኳል! ያልተረጋገጠ ቲኬትዎ ዝግጁ ነው' : 'Payment submitted! Your unverified ticket is ready', { id: loadingToast });
      
    } catch (error) {
      console.error('Payment error:', error);
      toast.error(error.message || language === 'am' ? 'ክፍያ መላክ አልተቻለም' : 'Failed to submit payment', { id: loadingToast });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCloseSeats = () => {
    setShowSeats(false);
    setShowTiers(true);
  };

  const handleClosePayment = () => {
    setShowPayment(false);
    setShowSeats(true);
  };

  const handleCloseTicket = () => {
    setShowTicket(false);
    router.push('/dashboard');
  };

  // Convert tier to pool format for PoolProductCard - WITH REAL IMAGES
  const convertTierToPool = (tierId, tier) => {
    return {
      id: tierId,
      prize_name: `${tier.icon} ${language === 'am' ? tier.labelAm : tier.labelEn} - Merkato VIP`,
      title: `${tier.icon} ${language === 'am' ? tier.labelAm : tier.labelEn}`,
      entry_fee: tier.contribution,
      target_amount: tier.prize,
      current_amount: 0,
      status: 'active',
      image_url: tier.image_url,
      end_date: tier.end_date || '2026-12-31T23:59:59',
      is_featured: tier.tier >= 4,
      description: `${getDrawScheduleText(tierId, language)} - ${language === 'am' ? 'እስከ' : 'Up to'} ETB ${tier.prize.toLocaleString()}`
    };
  };

  const renderTierSelection = () => {
    if (dbPools.length > 0) {
      return (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 max-w-7xl mx-auto">
          {dbPools.map((pool) => {
            const poolData = {
              id: pool.id,
              title_en: pool.prize_name,
              title_am: pool.prize_name,
              prize_name: pool.prize_name,
              entry_fee: pool.entry_fee,
              target_amount: pool.target_amount,
              current_amount: pool.current_amount || 0,
              image_url: pool.image_url || 'https://images.unsplash.com/photo-1533473359331-0135ef1b58bf?auto=format&fit=crop&q=80&w=800',
              banner_url: pool.banner_url,
              seat_inventory_kind: pool.seat_inventory_kind,
              seat_inventory_id: pool.seat_inventory_id,
              category: 'merkato_vip'
            };
            return (
              <div
                key={pool.id}
                onClick={() => {
                  setSelectedTierId(pool.tier || pool.id);
                  setSelectedTier({
                    id: pool.tier || pool.id,
                    labelEn: pool.prize_name,
                    labelAm: pool.prize_name,
                    contribution: pool.entry_fee,
                    prize: pool.target_amount,
                    seats: pool.total_seats || 2400,
                    banner_url: pool.banner_url
                  });
                  setShowTiers(false);
                  setShowSeats(true);
                }}
                className="cursor-pointer"
              >
                <PoolCard
                  pool={poolData}
                  featured={true}
                  language={language}
                />
              </div>
            );
          })}
        </div>
      );
    }

    const tierIds = ['silver', 'gold', 'platinum', 'diamond', 'royal'];
    
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-6 max-w-7xl mx-auto">
        {tierIds.map((tierId) => {
          const tier = MERKATO_TIERS[tierId];
          if (!tier) return null;
          
          const poolData = convertTierToPool(tierId, tier);
          
          return (
            <div 
              key={tierId} 
              onClick={() => handleTierSelect(tierId)}
              className="cursor-pointer"
            >
             <PoolCard 
  pool={poolData}
  featured={tier.tier >= 4}
  language={language}
/>
            </div>
          );
        })}
      </div>
    );
  };

  if (checkingUser) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-green-600 mx-auto"></div>
          <p className="mt-4 text-gray-500">Loading...</p>
        </div>
      </div>
    );
  }

  return (
    <NoSSR>
      <>
        <Head>
          <title>Merkato VIP - Win up to 5M ETB | Abbaa Carraa</title>
        </Head>

        <nav className="sticky top-0 z-50 bg-gray-900 shadow-lg border-b border-gray-700">
          <div className="max-w-7xl mx-auto px-4">
            <div className="flex items-center justify-between h-16">
              <Link href="/" className="flex items-center gap-2">
                <span className="text-2xl">🎫</span>
                <span className="font-bold text-white text-lg">Abbaa Carraa</span>
              </Link>
              <div className="flex items-center gap-3">
                <button onClick={toggleLanguage} className="bg-gray-700 text-white px-3 py-1 rounded-lg text-xs">
                  {language === 'am' ? '🇬🇧 English' : '🇪🇹 አማርኛ'}
                </button>
                <TopCitySelector />
              </div>
            </div>
          </div>
        </nav>

        <div className="min-h-screen bg-gray-100">
          <div className="bg-gradient-to-r from-gray-800 via-gray-900 to-gray-800 text-white py-12 text-center mx-4 mt-4 rounded-2xl shadow-2xl">
            <div className="text-6xl mb-3">🏪</div>
            <h1 className="text-4xl md:text-5xl font-bold">Merkato VIP</h1>
            <div className="text-emerald-300 font-bold text-xl mt-3">
              {language === 'am' 
                ? '✨ ዛሬ የመርካቶ ተሳታፊ ሚሊየነር እናድርገው! ✨'
                : '✨ Let\'s make a Merkato participant a millionaire today! ✨'}
            </div>
            <p className="text-gray-300 mt-3 text-lg">
              {language === 'am' 
                ? 'እስከ 5 ሚሊዮን ብር ለማሸነፍ መቀመጫዎን ይምረጡ' 
                : 'Select your seat to win up to 5 Million ETB'}
            </p>
          </div>

          {showTiers && (
            <div className="container mx-auto px-4 py-8">
              <h2 className="text-2xl font-bold text-center mb-4">
                {language === 'am' ? 'የእርስዎን ደረጃ ይምረጡ' : 'Select Your Tier'}
              </h2>
              <p className="text-center text-gray-500 mb-8">
                {language === 'am' 
                  ? 'በጀትዎ እና በሚፈልጉት ሽልማት ላይ በመመስረት ይምረጡ' 
                  : 'Choose based on your budget and desired prize'}
              </p>
              {renderTierSelection()}
            </div>
          )}

          {/* Unified Theater Seat Selector */}
          {showSeats && selectedTier && (
            <SeatSelector
              isOpen={showSeats}
              onClose={handleCloseSeats}
              onCancel={handleCloseSeats}
              programType="merkato"
              tierId={selectedTierId}
              entryFee={selectedTier.contribution}
              totalSeats={selectedTier.seats}
              maxSeats={5}
              language={language}
              onSeatsSelected={handleSeatsSelected}
              poolInfo={{ prize: selectedTier.prize }}
            />
          )}

          {showPayment && (
            <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
              <div className="bg-white rounded-2xl max-w-md w-full max-h-[90vh] overflow-y-auto">
                <div className="sticky top-0 bg-white border-b p-5 flex justify-between items-center">
                  <h2 className="text-xl font-bold">{language === 'am' ? 'ክፍያ ያጠናቅቁ' : 'Complete Payment'}</h2>
                  <button onClick={handleClosePayment} className="text-gray-500 hover:text-gray-700 text-2xl">×</button>
                </div>
                <div className="p-6">
                  <div className="bg-gray-50 rounded-lg p-4 mb-4 text-center">
                    <p className="text-sm text-gray-600">{language === 'am' ? 'የተመረጡ መቀመጫዎች' : 'Selected Seats'}</p>
                    <p className="font-bold">{selectedSeats.join(', ')}</p>
                    <p className="text-xl font-bold text-green-600 mt-2">
                      ETB {(selectedSeats.length * selectedTier.contribution).toLocaleString()}
                    </p>
                    <p className="text-xs text-gray-400">
                      {selectedSeats.length} {language === 'am' ? 'መቀመጫ ×' : 'seats ×'} ETB {selectedTier.contribution.toLocaleString()}
                    </p>
                  </div>
                  
                  <p className="text-sm text-gray-600 mb-2">{language === 'am' ? 'ክፍያ ወደዚህ ይላኩ:' : 'Send payment to:'}</p>
                  <div className="bg-blue-50 rounded-lg p-3 mb-4">
                    <p className="font-semibold">📱 TeleBirr: 0913277922</p>
                    <p className="font-semibold mt-2">🏦 CBE Bank: 1000601091686</p>
                    <p className="text-sm text-gray-600 mt-2">{language === 'am' ? 'የሂሳብ ባለቤት:' : 'Account:'} Negassa Hundessa</p>
                  </div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Payment method</label>
                  <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} className="w-full border rounded-lg px-3 py-2 mb-3">
                    <option value="telebirr">TeleBirr</option>
                    <option value="cbe">CBE Bank Transfer</option>
                  </select>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Transaction reference</label>
                  <input value={paymentReference} onChange={(e) => setPaymentReference(e.target.value)} maxLength={120} placeholder="Enter transaction ID if available" className="w-full border rounded-lg px-3 py-2 mb-3" />
                  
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
                          <p className="text-green-600 text-sm">✓ {language === 'am' ? 'ማስረጃ ተመርጧል' : 'Screenshot selected'}</p>
                        </div>
                      ) : (
                        <div>
                          <svg className="w-12 h-12 mx-auto text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                          </svg>
                          <p className="text-gray-500 mt-2">{language === 'am' ? 'የክፍያ ማስረጃ ለመጫን ጠቅ ያድርጉ' : 'Click to upload payment screenshot'}</p>
                          <p className="text-xs text-gray-400">JPEG, PNG (Max 5MB)</p>
                        </div>
                      )}
                    </label>
                  </div>
                  
                  <button 
                    onClick={handlePaymentSubmit} 
                    disabled={isSubmitting || !selectedFile} 
                    className="w-full bg-green-600 hover:bg-green-700 text-white py-3 rounded-lg font-semibold transition disabled:opacity-50"
                  >
                    {isSubmitting ? 
                      (language === 'am' ? 'በሂደት ላይ...' : 'Processing...') : 
                      (language === 'am' ? 'ክፍያ አስገባ እና ቲኬት አግኝ' : 'Submit Payment & Get Ticket')}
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
                    <TicketImage
                      participant={participantData}
                      pool={{
                        prize_name: selectedTier ? 
                          `${selectedTier.icon} ${language === 'am' ? selectedTier.labelAm : selectedTier.labelEn}` : 
                          'Merkato VIP',
                        target_amount: selectedTier?.prize || 0,
                        prize: selectedTier?.prize || 0
                      }}
                      isVerified={ticketVerified || participantData.payment_status === 'verified'}
                      seatNumbers={selectedSeats}
                      ticketNumber={participantData.ticket_number}
                      amount={participantData.contribution_amount}
                      createdAt={participantData.created_at}
                      poolType="merkato"
                      show3D={is3D}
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
                    
  
                  ) : (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-center">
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
      </>
    </NoSSR>
  );
}
