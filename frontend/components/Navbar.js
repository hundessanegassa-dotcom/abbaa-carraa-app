// components/Navbar.js - UPDATED with Creator Dashboard link
import { useState, useEffect } from 'react';
import Link from 'next/link';
import { supabase } from '../lib/supabase';
import { useRouter } from 'next/router';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import NotificationCenter from './NotificationCenter';
import TopCitySelector from './TopCitySelector';
import { checkAdminStatus } from '../lib/adminCheck';

// Check if running on client side
const isClient = typeof window !== 'undefined';

export default function Navbar() {
  const { t } = useTranslation();
  const router = useRouter();
  const [user, setUser] = useState(null);
  const [userRole, setUserRole] = useState(null);
  const [userType, setUserType] = useState(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [hasAgentApplication, setHasAgentApplication] = useState(false);
  const [hasVendorApplication, setHasVendorApplication] = useState(false);
  const [hasOrgApplication, setHasOrgApplication] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isCreator, setIsCreator] = useState(false);
  const [language, setLanguage] = useState('en');


  useEffect(() => {
    if (isClient) {
      localStorage.setItem('appLanguage', 'en');
      setLanguage('en');
      getUser();
      window.addEventListener('scroll', handleScroll);
      return () => window.removeEventListener('scroll', handleScroll);
    }
  }, []);

  const handleScroll = () => {
    setScrolled(window.scrollY > 20);
  };

  async function getUser() {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      setUser(user);
      
      if (user) {
        const { data: profile } = await supabase
          .from('profiles')
          .select('role, user_type')
          .eq('id', user.id)
          .maybeSingle();
        setUserRole(profile?.role || null);
        setUserType(profile?.user_type || null);
        
        // Resolve privileged workspace access through the server-authorized workspace API.
        // The browser's direct SELECT on the admins table may be restricted by RLS.
        let adminStatus = false;
        try {
          const { data: { session } } = await supabase.auth.getSession();
          if (session?.access_token) {
            const response = await fetch('/api/workspaces', {
              headers: { Authorization: 'Bearer ' + session.access_token },
              cache: 'no-store'
            });
            if (response.ok) {
              const workspaceData = await response.json();
              adminStatus = workspaceData.roles?.some(item => item.role === 'admin' && item.href === '/admin/dashboard') === true;
            }
          }
        } catch (workspaceError) {
          console.warn('Could not resolve administrator workspace:', workspaceError);
        }
        if (!adminStatus) {
          const fallback = await checkAdminStatus();
          adminStatus = fallback.isAdmin === true;
        }
        setIsAdmin(adminStatus);
        
        // Check if user is a creator
        try {
          const [creatorResult, shopResult] = await Promise.all([
            supabase.from('pool_creators').select('id, verification_status').eq('user_id', user.id).maybeSingle(),
            supabase.from('shops').select('id,status').eq('owner_id', user.id).eq('status', 'active').limit(1)
          ]);
          setIsCreator(
            (!creatorResult.error && !!creatorResult.data) ||
            (!shopResult.error && Array.isArray(shopResult.data) && shopResult.data.length > 0)
          );
        } catch (creatorErr) {
          console.log('Creator or shop eligibility could not be loaded:', creatorErr.message);
          setIsCreator(false);
        }
        
        // ✅ FIXED: Wrap each query in try/catch to prevent 406 errors
        // Check Agent Application
        try {
          const { data: agentCheck, error: agentError } = await supabase
            .from('agents')
            .select('id, is_approved')
            .eq('user_id', user.id)
            .maybeSingle();
          
          // Only set if no error (table exists and query succeeded)
          if (!agentError && agentCheck) {
            setHasAgentApplication(!!agentCheck);
          } else {
            setHasAgentApplication(false);
          }
        } catch (agentErr) {
          console.log('Agent table may not exist yet:', agentErr.message);
          setHasAgentApplication(false);
        }
        
        // Check Vendor Application
        try {
          const { data: vendorCheck, error: vendorError } = await supabase
            .from('vendors')
            .select('id, verified')
            .eq('user_id', user.id)
            .maybeSingle();
          
          if (!vendorError && vendorCheck) {
            setHasVendorApplication(!!vendorCheck);
          } else {
            setHasVendorApplication(false);
          }
        } catch (vendorErr) {
          console.log('Vendor table may not exist yet:', vendorErr.message);
          setHasVendorApplication(false);
        }
        
        // Check Organization Application
        try {
          const { data: orgCheck, error: orgError } = await supabase
            .from('organizations')
            .select('id, verified')
            .eq('user_id', user.id)
            .maybeSingle();
          
          if (!orgError && orgCheck) {
            setHasOrgApplication(!!orgCheck);
          } else {
            setHasOrgApplication(false);
          }
        } catch (orgErr) {
          console.log('Organization table may not exist yet:', orgErr.message);
          setHasOrgApplication(false);
        }
      }
    } catch (error) {
      console.error('Error fetching user:', error);
      setUser(null);
    } finally {
      setIsLoading(false);
    }
  }

  const handleLogout = async () => {
    try {
      setIsLoading(true);
      setUserMenuOpen(false);
      setMobileMenuOpen(false);
      // Let Supabase revoke the active session before touching local state.
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      if (typeof window !== 'undefined') {
        ['pendingRole', 'redirectAfterLogin', 'abbaa_redirect_after_login', 'abbaa_vip_pending', 'abbaa_preferred_workspace'].forEach(key => {
          localStorage.removeItem(key);
          sessionStorage.removeItem(key);
        });
      }
      setUser(null);
      setUserRole(null);
      setUserType(null);
      setIsAdmin(false);
      setIsCreator(false);
      setHasAgentApplication(false);
      setHasVendorApplication(false);
      setHasOrgApplication(false);
      toast.success('Logged out successfully!');
      await router.replace('/login');
    } catch (error) {
      console.error('Logout error:', error);
      toast.error(error.message || 'Failed to logout');
      setIsLoading(false);
    }
  };

  const getNormalizedUserType = () => {
    const rawType = String(userType || 'individual').toLowerCase();
    const roleMap = {
      individual: 'individual',
      'ግለሰብ': 'individual',
      creator: 'shop',
      shop: 'shop',
      'መደብር': 'shop',
      agent: 'agent',
      'ወኪል': 'agent',
      vendor: 'vendor',
      'ነጋዴ': 'vendor',
      organization: 'organization',
      'ድርጅት': 'organization',
      admin: 'admin'
    };
    return roleMap[rawType] || 'individual';
  };

  const getDashboardLink = () => {
    if (isAdmin) return '/admin/dashboard';
    const preferredRole = typeof window !== 'undefined' ? localStorage.getItem('abbaa_preferred_workspace') : null;
    const preferredLinks = { individual: '/dashboard', agent: '/agent/dashboard', vendor: '/vendor/dashboard', organization: '/organization/dashboard', shop: '/shop/dashboard' };
    if (preferredRole && preferredLinks[preferredRole]) return preferredLinks[preferredRole];
    const accountType = getNormalizedUserType();
    if (isCreator || accountType === 'shop') return '/creator/dashboard';
    if (accountType === 'agent') return '/agent/dashboard';
    if (accountType === 'vendor') return '/vendor/dashboard';
    if (accountType === 'organization') return '/organization/dashboard';
    if (userRole === 'admin' || accountType === 'admin') return '/admin/dashboard';
    return '/dashboard';
  };

  const getUserTypeLabel = () => {
    if (isAdmin) return 'Administrator';
    const accountType = getNormalizedUserType();
    if (isCreator || accountType === 'shop') return 'Shop';
    const labels = {
      individual: 'Individual',
      agent: 'Agent',
      vendor: 'Vendor',
      organization: 'Organization',
      admin: 'Administrator'
    };
    return labels[accountType] || 'Individual';
  };

  const getCreateAction = () => {
    if (!user) return null;
    const accountType = getNormalizedUserType();
    if (isCreator || accountType === 'shop') return { text: 'Create Pool', link: '/creator/create-pool', icon: '📦' };
    if (accountType === 'agent') return { text: 'Create Pool', link: '/create-pool', icon: '📦' };
    if (accountType === 'vendor') return { text: 'List Product', link: '/vendor/listings/create', icon: '🏪' };
    if (accountType === 'organization') return { text: 'Create Private Pool', link: '/create-pool?type=private', icon: '🏊' };
    if (userRole === 'admin' || accountType === 'admin') return { text: 'Create Pool', link: '/create-pool', icon: '👑' };
    return null;
  };

  const getBecomeLinks = () => {
    const links = [];
    if (!user) return links;
    const isIndividual = getNormalizedUserType() === 'individual';
    
    // Show "Become Creator" if not already a creator
    if (isIndividual && !isCreator) {
      links.push({ text: 'Become Pool Creator', link: '/creator/apply', color: 'text-green-600' });
    }
    if (isIndividual && !hasAgentApplication) {
      links.push({ text: '🤝 Become Agent', link: '/login?role=agent', color: 'text-yellow-600' });
    }
    if (isIndividual && !hasVendorApplication) {
      links.push({ text: '🏪 Become Vendor', link: '/login?role=vendor', color: 'text-purple-600' });
    }
    if (isIndividual && !hasOrgApplication) {
      links.push({ text: '🏢 Become Organization', link: '/login?role=organization', color: 'text-cyan-600' });
    }
    return links;
  };

  const createAction = getCreateAction();
  const becomeLinks = getBecomeLinks();

  // Don't render navbar on login page or register page
  if (router.pathname === '/login' || router.pathname === '/register') {
    return null;
  }

  if (isLoading) {
    return <div className="bg-white shadow-md h-14 sm:h-16"></div>;
  }

  return (
    <>
      <div className="bg-gradient-to-r from-green-600 to-teal-600 text-white text-center py-1.5 sm:py-2 text-[10px] sm:text-sm">
        <div className="container mx-auto px-2 sm:px-4">
          <span>Transparent fees • Verified payments • Participant support</span>
        </div>
      </div>

      <nav className={`sticky top-0 z-50 transition-all duration-300 ${scrolled ? 'bg-white/95 backdrop-blur-md shadow-lg' : 'bg-white shadow-md'}`}>
        <div className="container mx-auto px-2 sm:px-4">
          <div className="flex justify-between items-center h-14 sm:h-16">
            {/* Logo */}
            <Link href="/" className="flex items-center gap-1.5 sm:gap-2 group">
              <div className="w-7 h-7 sm:w-10 sm:h-10 bg-gradient-to-r from-green-500 to-teal-500 rounded-lg sm:rounded-xl flex items-center justify-center shadow-lg group-hover:scale-110 transition">
                <span className="text-white text-base sm:text-xl">🎁</span>
              </div>
              <div>
                <span className="font-bold text-sm sm:text-xl bg-gradient-to-r from-green-600 to-teal-600 bg-clip-text text-transparent">
                  PrizeHub Ethiopia
                </span>
                <span className="text-[8px] sm:text-[10px] text-gray-400 block -mt-0.5 sm:-mt-1">abbaa carraa ethiopia shop</span>
              </div>
            </Link>
            
            {/* Desktop Navigation */}
            <div className="hidden md:flex items-center space-x-1">
              <Link href="/" className="px-2 lg:px-3 py-2 text-sm text-gray-700 hover:text-green-600 hover:bg-green-50 rounded-lg transition"> 🏠 {t('common.home') || 'Home'} </Link>
              <Link href="/listings" className="px-2 lg:px-3 py-2 text-sm text-gray-700 hover:text-green-600 hover:bg-green-50 rounded-lg transition"> 🎁 Browse Prizes </Link>
              
              {/* VIP Program Links */}
              <Link href="/merkato-seat" className="px-2 lg:px-3 py-2 text-sm text-gray-700 hover:text-yellow-600 hover:bg-yellow-50 rounded-lg transition flex items-center gap-1">
                🏪 Merkato VIP
              </Link>
              <Link href="/cities" className="px-2 lg:px-3 py-2 text-sm text-gray-700 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition flex items-center gap-1">
                🏙️ City VIP
              </Link>
              
              <Link href="/winners" className="px-2 lg:px-3 py-2 text-sm text-gray-700 hover:text-green-600 hover:bg-green-50 rounded-lg transition"> 🏆 Winners </Link>
              <Link href="/community" className="px-2 lg:px-3 py-2 text-sm font-semibold text-teal-800 hover:bg-teal-50 rounded-lg transition"> 💬 Community Forum </Link>
              {user && (isCreator || ['shop','agent','vendor','organization'].includes(getNormalizedUserType())) && <Link href="/creator/telegram-bot" className="px-2 lg:px-3 py-2 text-sm text-gray-700 hover:text-teal-700 hover:bg-teal-50 rounded-lg transition"> 🤖 Creator Bot </Link>}
              <Link href="/tickets" className="px-2 lg:px-3 py-2 text-sm text-gray-700 hover:text-green-600 hover:bg-green-50 rounded-lg transition flex items-center gap-1 font-semibold"> 🎫 Tickets </Link>
              <Link href="/how-it-works" className="px-2 lg:px-3 py-2 text-sm text-gray-700 hover:text-green-600 hover:bg-green-50 rounded-lg transition"> 🎯 How It Works </Link>
              
              {/* Creator Shop Link */}
              {isCreator && (
                <Link href="/creator/dashboard" className="px-2 lg:px-3 py-2 text-sm text-green-700 hover:bg-green-50 rounded-lg transition flex items-center gap-1">
                  🏪 {'My Shop'}
                </Link>
              )}
              
              {/* Admin Panel Link */}
              {isAdmin && (
                <Link href="/admin/dashboard" className="ml-2 bg-red-600 text-white px-4 py-1.5 rounded-full text-sm font-semibold hover:bg-red-700 transition flex items-center gap-1">
                  👑 Admin
                </Link>
              )}
              
              {user && createAction && (
                <Link href={createAction.link} className="ml-2 bg-gradient-to-r from-green-500 to-teal-500 text-white px-4 py-1.5 rounded-full text-sm font-semibold hover:shadow-lg transition transform hover:scale-105 flex items-center gap-1">
                  <span>+</span> {createAction.text}
                </Link>
              )}
            </div>
            
            {/* Right side icons */}
            <div className="flex items-center gap-1 sm:gap-2">
              <TopCitySelector />
              
              {/* NotificationCenter with userId prop */}
              {user && (
                <NotificationCenter 
                  userId={user.id}
                  maxDisplay={25}
                  showSounds={true}
                  autoHide={true}
                  autoHideDuration={5000}
                />
              )}
              
              {user ? (
                <div className="relative">
                  <button type="button" aria-expanded={userMenuOpen} onClick={() => setUserMenuOpen(open => !open)} className="flex items-center gap-1 sm:gap-2 bg-gray-100 px-2 sm:px-3 py-1.5 sm:py-2 rounded-full hover:bg-gray-200 transition">
                    <div className="w-6 h-6 sm:w-8 sm:h-8 bg-gradient-to-r from-green-500 to-teal-500 rounded-full flex items-center justify-center text-white text-xs sm:text-sm font-bold">
                      {user.email?.[0]?.toUpperCase() || 'U'}
                    </div>
                    <span className="hidden lg:inline text-xs sm:text-sm font-medium text-gray-700 max-w-[80px] truncate capitalize">
                      {getUserTypeLabel()}
                    </span>
                    <svg className="w-3 h-3 sm:w-4 sm:h-4 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                    </svg>
                  </button>
                  
                  <div onClick={() => setUserMenuOpen(false)} className={"absolute right-0 mt-2 w-56 bg-white rounded-2xl shadow-xl border transition-all duration-200 z-[70] " + (userMenuOpen ? "opacity-100 visible pointer-events-auto" : "opacity-0 invisible pointer-events-none")}>
                    <div className="p-2">
                      <div className="px-3 py-2 border-b mb-1">
                        <p className="text-sm font-semibold text-gray-800 capitalize">
                          {getUserTypeLabel()}
                        </p>
                        <p className="text-xs text-gray-500">{user.email}</p>
                      </div>
                      
                      {/* Admin quick links */}
                      {isAdmin && (
                        <>
                          <Link href="/admin/dashboard" className="flex items-center gap-2 px-3 py-2 text-sm text-red-600 hover:bg-red-50 rounded-lg transition">
                            <span>👑</span> Admin Dashboard
                          </Link>
                          <Link href="/admin/bank-transfers" className="flex items-center gap-2 px-3 py-2 text-sm text-red-600 hover:bg-red-50 rounded-lg transition">
                            <span>🏦</span> Verify Payments
                          </Link>
                          <Link href="/admin/users" className="flex items-center gap-2 px-3 py-2 text-sm text-red-600 hover:bg-red-50 rounded-lg transition">
                            <span>👥</span> Manage Users
                          </Link>
                          <div className="border-t my-1"></div>
                        </>
                      )}
                      
                      <Link href="/community" className="flex items-center gap-2 px-3 py-2 text-sm font-semibold text-teal-700 hover:bg-teal-50 rounded-lg transition">
                        <span>💬</span> Community Forum
                      </Link>
                      <Link href={getDashboardLink()} className="flex items-center gap-2 px-3 py-2 text-sm text-gray-700 hover:bg-green-50 rounded-lg transition">
                        <span>📊</span> Dashboard
                      </Link>
                      <Link href="/workspace?choose=1" className="flex items-center gap-2 px-3 py-2 text-sm text-emerald-700 hover:bg-emerald-50 rounded-lg transition">
                        <span>⇄</span> Switch workspace
                      </Link>
                      
                      {/* Creator Shop Link */}
                      {isCreator && (
                        <Link href="/creator/dashboard" className="flex items-center gap-2 px-3 py-2 text-sm text-green-700 hover:bg-green-50 rounded-lg transition">
                          <span>🏪</span> {'My Shop'}
                        </Link>
                      )}
                      
                      {user && (isCreator || ['shop','agent','vendor','organization'].includes(getNormalizedUserType())) && (
                        <Link href="/creator/telegram-bot" className="flex items-center gap-2 px-3 py-2 text-sm text-teal-700 hover:bg-teal-50 rounded-lg transition">
                          <span>🤖</span> Creator Telegram Bot
                        </Link>
                      )}

                      {/* VIP Dashboard Links */}
                      <Link href="/merkato-seat" className="flex items-center gap-2 px-3 py-2 text-sm text-yellow-700 hover:bg-yellow-50 rounded-lg transition">
                        <span>🏪</span> Merkato VIP
                      </Link>
                      <Link href="/cities" className="flex items-center gap-2 px-3 py-2 text-sm text-blue-700 hover:bg-blue-50 rounded-lg transition">
                        <span>🏙️</span> City VIP
                      </Link>
                      
                      <Link href="/profile" className="flex items-center gap-2 px-3 py-2 text-sm text-gray-700 hover:bg-green-50 rounded-lg transition">
                        <span>👤</span> Profile
                      </Link>
                      <Link href="/settings" className="flex items-center gap-2 px-3 py-2 text-sm text-gray-700 hover:bg-green-50 rounded-lg transition">
                        <span>⚙️</span> Settings
                      </Link>
                      <Link href="/notifications" className="flex items-center gap-2 px-3 py-2 text-sm text-gray-700 hover:bg-green-50 rounded-lg transition">
                        <span>🔔</span> Notifications
                      </Link>
                      
                      {becomeLinks.length > 0 && (
                        <>
                          <div className="border-t my-1"></div>
                          {becomeLinks.map((link, idx) => (
                            <Link key={idx} href={link.link} className={`flex items-center gap-2 px-3 py-2 text-sm ${link.color} hover:bg-gray-50 rounded-lg transition`}>
                              <span>{link.text.split(' ')[0]}</span> {link.text}
                            </Link>
                          ))}
                        </>
                      )}
                      
                      {createAction && (
                        <Link href={createAction.link} className="flex items-center gap-2 px-3 py-2 text-sm text-green-600 hover:bg-green-50 rounded-lg transition mt-1 border-t pt-2">
                          <span>➕</span> {createAction.text}
                        </Link>
                      )}
                      
                      <div className="border-t my-1"></div>
                      <button onClick={handleLogout} className="flex items-center gap-2 w-full px-3 py-2 text-sm text-red-600 hover:bg-red-50 rounded-lg transition">
                        <span>🚪</span> {t('common.logout') || 'Logout'}
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex gap-1 sm:gap-2">
                  <Link href="/login" className="text-xs sm:text-sm text-gray-600 hover:text-green-600 transition px-2 py-1"> Login </Link>
                  <Link href="/register" className="bg-gradient-to-r from-green-500 to-teal-500 text-white px-3 sm:px-4 py-1 sm:py-1.5 rounded-full text-xs sm:text-sm font-semibold hover:shadow-lg transition"> Register </Link>
                </div>
              )}
            </div>

            {/* Mobile menu button */}
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="md:hidden p-1.5 rounded-lg text-gray-600 hover:bg-gray-100 transition"
            >
              <svg className="w-5 h-5 sm:w-6 sm:h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                {mobileMenuOpen ? (
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                ) : (
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
                )}
              </svg>
            </button>
          </div>

          {/* Mobile Navigation Menu */}
          {mobileMenuOpen && (
            <div className="md:hidden relative z-[60] pb-3 space-y-1 animate-fadeIn max-h-[75vh] overflow-y-auto">
              <Link href="/" className="block py-2 px-3 text-sm text-gray-700 hover:bg-green-50 rounded-lg" onClick={() => setMobileMenuOpen(false)}> 🏠 Home </Link>
              <Link href="/listings" className="block py-2 px-3 text-sm text-gray-700 hover:bg-green-50 rounded-lg" onClick={() => setMobileMenuOpen(false)}> 🎁 Browse Prizes </Link>
              
              {/* VIP Mobile Links */}
              <Link href="/merkato-seat" className="block py-2 px-3 text-sm text-yellow-700 bg-yellow-50 hover:bg-yellow-100 rounded-lg" onClick={() => setMobileMenuOpen(false)}>
                🏪 Merkato VIP
              </Link>
              <Link href="/cities" className="block py-2 px-3 text-sm text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg" onClick={() => setMobileMenuOpen(false)}>
                🏙️ City VIP
              </Link>
              
              {/* Creator Shop Mobile Link */}
              {isCreator && (
                <Link href="/creator/dashboard" className="block py-2 px-3 text-sm text-green-700 bg-green-50 hover:bg-green-100 rounded-lg" onClick={() => setMobileMenuOpen(false)}>
                  🏪 {'My Shop'}
                </Link>
              )}
              
              <Link href="/winners" className="block py-2 px-3 text-sm text-gray-700 hover:bg-green-50 rounded-lg" onClick={() => setMobileMenuOpen(false)}> 🏆 Winners </Link>
              <Link href="/community" className="block py-2 px-3 text-sm text-gray-700 hover:bg-teal-50 rounded-lg" onClick={() => setMobileMenuOpen(false)}> 💬 Community Forum </Link>
              {user && (isCreator || ['shop','agent','vendor','organization'].includes(getNormalizedUserType())) && <Link href="/creator/telegram-bot" className="block py-2 px-3 text-sm text-gray-700 hover:bg-teal-50 rounded-lg" onClick={() => setMobileMenuOpen(false)}> 🤖 Creator Telegram Bot </Link>}
              <Link href="/tickets" className="block py-2 px-3 text-sm text-gray-700 hover:bg-green-50 rounded-lg font-semibold" onClick={() => setMobileMenuOpen(false)}> 🎫 Tickets </Link>
              <Link href="/how-it-works" className="block py-2 px-3 text-sm text-gray-700 hover:bg-green-50 rounded-lg" onClick={() => setMobileMenuOpen(false)}> 🎯 How It Works </Link>
              
              {/* Mobile Admin Link */}
              {isAdmin && (
                <Link href="/admin/dashboard" className="block py-2 px-3 text-sm bg-red-100 text-red-600 rounded-lg font-semibold" onClick={() => setMobileMenuOpen(false)}>
                  👑 Admin Panel
                </Link>
              )}
              
              {user && (
                <>
                  <Link href={getDashboardLink()} className="block py-2 px-3 text-sm text-gray-700 hover:bg-green-50 rounded-lg" onClick={() => setMobileMenuOpen(false)}> 📊 Dashboard </Link>
                  
                  {createAction && (
                    <Link href={createAction.link} className="block py-2 px-3 text-center bg-gradient-to-r from-green-500 to-teal-500 text-white rounded-lg text-sm font-semibold mt-2" onClick={() => setMobileMenuOpen(false)}>
                      + {createAction.text}
                    </Link>
                  )}
                  
                  {becomeLinks.map((link, idx) => (
                    <Link key={idx} href={link.link} className={`block py-2 px-3 text-sm ${link.color} hover:bg-gray-50 rounded-lg`} onClick={() => setMobileMenuOpen(false)}>
                      {link.text}
                    </Link>
                  ))}
                  
                  <Link href="/profile" className="block py-2 px-3 text-sm text-gray-700 hover:bg-green-50 rounded-lg" onClick={() => setMobileMenuOpen(false)}> 👤 Profile </Link>
                  <Link href="/notifications" className="block py-2 px-3 text-sm text-gray-700 hover:bg-green-50 rounded-lg" onClick={() => setMobileMenuOpen(false)}> 🔔 Notifications </Link>
                  <Link href="/settings" className="block py-2 px-3 text-sm text-gray-700 hover:bg-green-50 rounded-lg" onClick={() => setMobileMenuOpen(false)}> ⚙️ Settings </Link>
                  <Link href="/workspace?choose=1" className="block py-2 px-3 text-sm text-emerald-700 hover:bg-emerald-50 rounded-lg" onClick={() => setMobileMenuOpen(false)}> ⇄ Switch workspace </Link>
                  
                  <button onClick={() => { handleLogout(); setMobileMenuOpen(false); }} className="block w-full text-left py-2 px-3 text-sm text-red-600 hover:bg-red-50 rounded-lg mt-1">
                    🚪 Logout
                  </button>
                </>
              )}
              
              {!user && (
                <div className="flex gap-2 pt-2">
                  <Link href="/login" className="flex-1 text-center border border-green-600 text-green-600 py-2 rounded-lg text-sm" onClick={() => setMobileMenuOpen(false)}> Login </Link>
                  <Link href="/register" className="flex-1 text-center bg-gradient-to-r from-green-500 to-teal-500 text-white py-2 rounded-lg text-sm font-semibold" onClick={() => setMobileMenuOpen(false)}> Register </Link>
                </div>
              )}
            </div>
          )}
        </div>
      </nav>

      <style jsx>{`
        @keyframes fadeIn {
          from { opacity: 0; transform: translateY(-10px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .animate-fadeIn {
          animation: fadeIn 0.2s ease-out;
        }
      `}</style>
    </>
  );
}
