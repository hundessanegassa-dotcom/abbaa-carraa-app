// pages/_app.js - OPTIMIZED WITH PWA, SEO, PERFORMANCE & TELEGRAM INTEGRATION
import '../styles/globals.css';
import { useState, useEffect } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/router';
import { Toaster } from 'react-hot-toast';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { I18nextProvider } from 'react-i18next';
import i18n from '../lib/i18n';
import useMediaQuery from '../hooks/useMediaQuery';
import SEO from '../components/SEO';
import MovingMarquee from '../components/MovingMarquee';

// Dynamic imports for better performance
const TelegramBotClient = dynamic(() => import('../components/TelegramBotClient'), { ssr: false });
const Navbar = dynamic(() => import('../components/Navbar').catch(() => () => <div className="h-16 bg-gray-100 animate-pulse" />), { 
  ssr: false,
  loading: () => <div className="h-16 bg-gray-100 animate-pulse" /> 
});

const Footer = dynamic(() => import('../components/Footer').catch(() => () => null), { 
  ssr: false,
  loading: () => <div className="h-24 bg-gray-50" />
});

const ChatBot = dynamic(() => import('../components/ChatBot').catch(() => () => null), { ssr: false });
const MobileBottomNav = dynamic(() => import('../components/MobileBottomNav').catch(() => () => null), { ssr: false });
const MobileHeader = dynamic(() => import('../components/MobileHeader').catch(() => () => <div className="h-14 bg-white" />), { ssr: false });

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
      staleTime: 5 * 60 * 1000, // 5 minutes
      cacheTime: 10 * 60 * 1000, // 10 minutes
    },
  },
});

function MyApp({ Component, pageProps }) {
  const [routerLoading, setRouterLoading] = useState(false);
  const [isTelegram, setIsTelegram] = useState(false);
  const [telegramUser, setTelegramUser] = useState(null);
  const router = useRouter();
  const isMobile = useMediaQuery('(max-width: 768px)');

  useEffect(() => {
    localStorage.setItem('appLanguage', 'en');
    localStorage.setItem('language', 'en');
    i18n.changeLanguage('en');
  }, []);

  // ✅ Telegram WebApp Auto-Login
  useEffect(() => {
    if (typeof window !== 'undefined' && window.Telegram?.WebApp) {
      const webApp = window.Telegram.WebApp;
      const user = webApp.initDataUnsafe?.user;
      
      if (user) {
        setIsTelegram(true);
        setTelegramUser(user);
        sessionStorage.setItem('telegram_user', JSON.stringify(user));
        sessionStorage.setItem('telegram_init_data', webApp.initData);
        sessionStorage.setItem('telegram_user_id', user.id);
        
        // ✅ Auto-login via API
        fetch('/api/auth/telegram', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            initData: webApp.initData,
            user: user
          })
        })
          .then(res => res.json())
          .then(data => {
            if (data.success) {
              sessionStorage.setItem('telegram_session_token', data.sessionToken);
              console.log('✅ Telegram user authenticated');
            }
          })
          .catch(err => console.error('Telegram auth error:', err));
      }
    }
  }, []);

  // Register Service Worker for PWA
  // Register the safe, static-assets-only service worker in production.
  // It must never cache authenticated API, payment, or user-specific responses.
  useEffect(() => {
    if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') {
      navigator.serviceWorker.register('/sw.js').catch(err => {
        console.warn('Service worker registration failed:', err);
      });
    }
  }, []);

  useEffect(() => {
    const handleStart = (url) => {
      setRouterLoading(true);
      // Preserve the requested page when an auth guard redirects to login.
      try {
        const currentPath = router.asPath || window.location.pathname;
        const targetPath = new URL(url, window.location.origin).pathname;
        const currentRoute = new URL(currentPath, window.location.origin).pathname;
        if (targetPath === '/login' && !['/login', '/register', '/auth/callback'].includes(currentRoute)) {
          localStorage.setItem('abbaa_redirect_after_login', currentPath);
          sessionStorage.setItem('redirectAfterLogin', currentPath);
        }
      } catch (error) {
        console.warn('Could not preserve requested page for login:', error);
      }
    };
    const handleComplete = () => setRouterLoading(false);
    const handleError = () => setRouterLoading(false);

    router.events.on('routeChangeStart', handleStart);
    router.events.on('routeChangeComplete', handleComplete);
    router.events.on('routeChangeError', handleError);

    return () => {
      router.events.off('routeChangeStart', handleStart);
      router.events.off('routeChangeComplete', handleComplete);
      router.events.off('routeChangeError', handleError);
    };
  }, [router]);


  const getPageTitle = () => {
    const path = router.pathname;
    const titles = {
      '/': 'Home',
      '/listings': 'Browse Pools',
      '/winners': 'Winners',
      '/dashboard': 'Dashboard',
      '/agent/dashboard': 'Agent Dashboard',
      '/vendor/dashboard': 'Vendor Dashboard',
      '/organization/dashboard': 'Organization Dashboard',
      '/admin/dashboard': 'Admin Panel',
      '/profile': 'Profile',
      '/settings': 'Settings',
      '/how-it-works': 'How It Works',
      '/faq': 'FAQ',
      '/about': 'About',
      '/contact': 'Contact',
      '/create-pool': 'Create Pool',
      '/register': 'Register',
      '/login': 'Login',
      '/auth/callback': 'Authenticating',
      '/merkato-vip': 'Merkato VIP',
      '/merkato-seat': 'Select Seats - Merkato VIP',
      '/cities': 'City VIP Programs',
      '/cities/seat': 'Select Seats - City VIP',
      '/payment/merkato': 'Payment - Merkato VIP',
    };
    return titles[path] || 'PrizeHub Ethiopia';
  };


  const title = getPageTitle();
  const isAuthPage = router.pathname === '/register' || router.pathname === '/login' || router.pathname === '/auth/callback';
  // The Individual Dashboard already renders its own complete navigation shell.
  // Avoid stacking the global sticky navbar/marquee over its interactive controls.
  const usesOwnDashboardShell = router.pathname === '/dashboard';
  const pagesWithOwnBackButton = [
    '/about', '/winners', '/faq', '/privacy', '/platform-fees', '/terms', '/contact',
    '/create-pool', '/notifications', '/dashboard', '/agent/dashboard',
    '/organization/dashboard', '/admin/dashboard', '/vendor/apply', '/vendor/pools',
    '/vendor/register', '/vendor/settings', '/vendor/analytics', '/vendor/listings/create',
    '/vendor/deliveries', '/vendor/dashboard', '/settings', '/payment/merkato',
    '/cities/seat', '/pools/[id]', '/cities/payment', '/create-shop', '/merkato-seat', '/merkato-vip', '/creator/apply', '/creator/pending', '/creator/dashboard', '/shop/dashboard'
  ];
  const pageHasOwnBackButton = pagesWithOwnBackButton.includes(router.pathname);

  return (
    <QueryClientProvider client={queryClient}>
      <I18nextProvider i18n={i18n}>
        <TelegramBotClient>
          <>
            {routerLoading && (
              <div
                role="progressbar"
                aria-label="Loading page"
                className="fixed left-0 right-0 top-0 z-[10000] h-1 overflow-hidden bg-green-100"
              >
                <div className="h-full w-1/3 animate-pulse rounded-r-full bg-green-600" />
              </div>
            )}
            <SEO title={title === 'Home' ? undefined : title} />
            
            {isTelegram && (
              <div className="bg-blue-600 text-white px-4 py-1.5 text-center text-xs flex items-center justify-center gap-2 shadow-md">
                <span>📱</span>
                <span>Connected via Telegram</span>
                {telegramUser && (
                  <span className="bg-blue-700 px-2 py-0.5 rounded-full text-[10px]">
                    @{telegramUser.username || telegramUser.id}
                  </span>
                )}
              </div>
            )}
            
            <div className="min-h-screen flex flex-col bg-gray-50">
              {!isAuthPage && router.pathname !== '/' && !usesOwnDashboardShell && <MovingMarquee />}
              {!isAuthPage && router.pathname !== '/' && !usesOwnDashboardShell && (
                <>
                  {isMobile ? <MobileHeader title={title} showBackButton={!pageHasOwnBackButton && router.pathname !== '/'} /> : <Navbar />}
                </>
              )}
              <main className={`flex-grow ${isMobile && !isAuthPage ? 'pb-20' : ''}`}>
                <Component {...pageProps} />
              </main>
              {!isAuthPage && (
                <>
                  <Footer />
                  <ChatBot />
                  {isMobile && <MobileBottomNav />}
                </>
              )}
              <Toaster 
                position="top-right" 
                toastOptions={{ 
                  duration: 4000,
                  style: {
                    background: '#363636',
                    color: '#fff',
                    borderRadius: '12px',
                  },
                  success: {
                    duration: 3000,
                    iconTheme: {
                      primary: '#10b981',
                      secondary: '#fff',
                    },
                    style: {
                      background: '#10b981',
                    },
                  },
                  error: {
                    duration: 4000,
                    iconTheme: {
                      primary: '#ef4444',
                      secondary: '#fff',
                    },
                    style: {
                      background: '#ef4444',
                    },
                  },
                }} 
              />
            </div>
          </>
        </TelegramBotClient>
      </I18nextProvider>
    </QueryClientProvider>
  );
}

export default MyApp;
