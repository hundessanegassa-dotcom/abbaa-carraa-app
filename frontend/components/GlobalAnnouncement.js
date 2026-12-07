import { useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import Link from 'next/link';
import { useRouter } from 'next/router';

export default function GlobalAnnouncement({ autoPlay = true, interval = 5000, showDismiss = true, compact = false, className = '' }) {
  const router = useRouter();
  const [announcements, setAnnouncements] = useState([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [dismissedIds, setDismissedIds] = useState([]);
  const timerRef = useRef(null);

  useEffect(() => {
    let active = true;

    async function loadAnnouncements() {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        let userType = 'individual';
        if (user) {
          const { data: profile } = await supabase
            .from('profiles')
            .select('user_type')
            .eq('id', user.id)
            .maybeSingle();
          userType = profile?.user_type || 'individual';
        }

        // Fetch active records first; evaluate expiry in JavaScript to avoid
        // timestamp/filter parsing differences between browser and PostgREST.
        const { data, error } = await supabase
          .from('announcements')
          .select('id, title, message, type, link_url, link_text, target_audience, is_active, expires_at, created_at')
          .eq('is_active', true)
          .order('created_at', { ascending: false });

        if (error) throw error;

        const audienceAliases = {
          individual: ['all', 'individual', 'individuals'],
          agent: ['all', 'agent', 'agents'],
          vendor: ['all', 'vendor', 'vendors'],
          organization: ['all', 'organization', 'organizations']
        };
        const allowed = audienceAliases[userType] || ['all', userType];
        const nowMs = Date.now();
        const visible = (data || []).filter(item => {
          const notExpired = !item.expires_at || new Date(item.expires_at).getTime() > nowMs;
          const audienceMatches = !item.target_audience || allowed.includes(String(item.target_audience).toLowerCase());
          return item.is_active === true && notExpired && audienceMatches;
        });
        if (active) {
          setAnnouncements(visible);
          setCurrentIndex(0);
        }
      } catch (error) {
        console.error('Unable to load homepage announcements:', error);
      }
    }

    try {
      const keys = Object.keys(sessionStorage).filter(key => key.startsWith('announcement_dismissed_'));
      if (active) setDismissedIds(keys.map(key => key.replace('announcement_dismissed_', '')));
    } catch (_) {}
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') loadAnnouncements();
    };
    window.addEventListener('focus', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    loadAnnouncements();

    return () => {
      active = false;
      window.removeEventListener('focus', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [router.asPath]);

  useEffect(() => {
    if (!autoPlay || announcements.length < 2) return;
    timerRef.current = setInterval(() => {
      setCurrentIndex(previous => (previous + 1) % announcements.length);
    }, interval);
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [announcements.length, autoPlay, interval]);

  const visibleAnnouncements = announcements.filter(item => !dismissedIds.includes(item.id));
  if (visibleAnnouncements.length === 0) return null;

  const currentAnnouncement = visibleAnnouncements[currentIndex % visibleAnnouncements.length];
  const styles = {
    warning: 'from-yellow-500 to-orange-500',
    success: 'from-green-500 to-teal-500',
    alert: 'from-red-500 to-pink-500'
  };
  const background = styles[currentAnnouncement.type] || 'from-blue-600 to-purple-600';

  function dismissCurrent() {
    try { sessionStorage.setItem(`announcement_dismissed_${currentAnnouncement.id}`, 'true'); } catch (_) {}
    setDismissedIds(previous => [...previous, currentAnnouncement.id]);
    setCurrentIndex(0);
  }

  return (
    <div className={`relative overflow-hidden bg-gradient-to-r ${background} text-white ${compact ? 'py-1' : 'py-2'} px-4 text-center ${className}`}>
      <div className="container mx-auto flex items-center justify-center gap-2 flex-wrap">
        <span className="text-sm sm:text-base">📢</span>
        <div className="flex-1 min-w-0">
          <p className="text-xs sm:text-sm font-medium">
            <strong>{currentAnnouncement.title}</strong>
            <span className="hidden sm:inline">: {currentAnnouncement.message}</span>
          </p>
          {currentAnnouncement.link_url && (
            <Link href={currentAnnouncement.link_url} className="text-xs underline font-semibold">
              {currentAnnouncement.link_text || 'Learn More'}
            </Link>
          )}
        </div>
        {visibleAnnouncements.length > 1 && (
          <div className="flex items-center gap-2">
            <button aria-label="Previous announcement" onClick={() => setCurrentIndex(i => (i - 1 + visibleAnnouncements.length) % visibleAnnouncements.length)}>‹</button>
            <span className="text-xs">{(currentIndex % visibleAnnouncements.length) + 1}/{visibleAnnouncements.length}</span>
            <button aria-label="Next announcement" onClick={() => setCurrentIndex(i => (i + 1) % visibleAnnouncements.length)}>›</button>
          </div>
        )}
        {showDismiss && (
          <button aria-label="Dismiss announcement" onClick={dismissCurrent} className="text-white/80 hover:text-white text-sm">✕</button>
        )}
      </div>
    </div>
  );
}
