// pages/auth/callback.js - COMPLETE WORKING VERSION
import { useEffect, useState, useCallback, useRef } from 'react';
import { useRouter } from 'next/router';
import { supabase } from '../../lib/supabase';
import AgreementModal from '../../components/AgreementModal';
import LoadingSpinner from '../../components/LoadingSpinner';
import toast from 'react-hot-toast';

export default function AuthCallback() {
  const router = useRouter();
  const [showAgreement, setShowAgreement] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [processingComplete, setProcessingComplete] = useState(false);
  const callbackStarted = useRef(false);

  const getStoredRedirectUrl = () => {
    let redirectUrl = localStorage.getItem('abbaa_redirect_after_login');
    if (redirectUrl) {
      localStorage.removeItem('abbaa_redirect_after_login');
      return redirectUrl;
    }
    redirectUrl = sessionStorage.getItem('redirectAfterLogin');
    if (redirectUrl) {
      sessionStorage.removeItem('redirectAfterLogin');
      return redirectUrl;
    }
    return null;
  };

  const isPoolOrVipRedirect = (url) => {
    return url && (
      url.includes('/merkato-seat') || 
      url.includes('/cities/seat') || 
      url.includes('/pools/') ||
      (url.includes('/cities/') && url.includes('?type=')) ||
      url.includes('/merkato-vip')
    );
  };

  const clearStoredData = () => {
    localStorage.removeItem('abbaa_redirect_after_login');
    localStorage.removeItem('abbaa_vip_pending');
    localStorage.removeItem('pendingRole');
    sessionStorage.removeItem('redirectAfterLogin');
    sessionStorage.removeItem('pendingRole');
    sessionStorage.removeItem('isPartner');
    sessionStorage.removeItem('pendingPoolId');
    sessionStorage.removeItem('pendingPoolType');
    sessionStorage.removeItem('pendingCity');
  };

  const createOrUpdateProfile = useCallback(async (session) => {
    let existingProfile = null;
    try {
      const { data } = await supabase
        .from('profiles')
        .select('id, role, agreement_accepted')
        .eq('id', session.user.id)
        .maybeSingle();
      existingProfile = data;
    } catch (e) {
      console.warn('Profiles query error:', e);
    }
    
    if (existingProfile) {
      // A workspace login never changes the account's primary role or bypasses
      // the current versioned agreement acceptance flow.
      return existingProfile;
    }

    const { data: newProfile, error } = await supabase
      .from('profiles')
      .insert({
        id: session.user.id,
        email: session.user.email,
        full_name: session.user.user_metadata?.full_name || session.user.email.split('@')[0],
        role: 'individual',
        user_type: 'individual',
        agreement_accepted: false,
        agreement_accepted_at: null,
        agreement_version: null,
        status: 'active',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      })
      .select()
      .single();
    if (error) throw error;
    return newProfile;

  }, []);

  // ✅ Handle Telegram Login - COMPLETE
  const handleTelegramLogin = useCallback(async (token, telegramId) => {
    console.log('📱 Processing Telegram login...');
    console.log('📱 Token:', token?.substring(0, 30) + '...');
    console.log('📱 Telegram ID:', telegramId);
    
    setLoading(true);
    setError(null);
    
    try {
      // ✅ Call the API to verify token
      const response = await fetch('/api/auth/telegram-login', {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ 
          token, 
          telegram_id: telegramId 
        })
      });

      console.log('📡 Response status:', response.status);
      
      const result = await response.json();
      console.log('📡 Response data:', result);

      if (!response.ok || !result.success) {
        throw new Error(result.error || 'Telegram login failed');
      }

      // ✅ Store session
      sessionStorage.setItem('telegram_session_token', result.sessionToken);
      sessionStorage.setItem('telegram_user', JSON.stringify({
        id: telegramId,
        ...result.user
      }));

      toast.success('Login successful! 🎉');
      
      // ✅ Redirect to dashboard
      const redirectUrl = getStoredRedirectUrl();
      if (redirectUrl) {
        window.location.href = redirectUrl;
        return;
      }
      
      router.push('/workspace');
      
    } catch (error) {
      console.error('❌ Telegram login error:', error);
      setError(error.message);
      toast.error(error.message || 'Telegram login failed');
      setTimeout(() => router.push('/login'), 2000);
    } finally {
      setLoading(false);
    }
  }, [router]);

  // Process individual user
  const processIndividualUser = useCallback(async (session, redirectUrl) => {
    console.log('👤 Processing INDIVIDUAL user');
    await createOrUpdateProfile(session);
    if (redirectUrl) sessionStorage.setItem('postAgreementRedirect', redirectUrl);
    localStorage.setItem('pendingRole', 'individual');
    sessionStorage.setItem('pendingRole', 'individual');
    setShowAgreement(true);
    setLoading(false);
  }, [createOrUpdateProfile]);

  // Process partner user
  const processPartnerUser = useCallback(async (session, role, redirectUrl) => {
    console.log('🤝 Processing PARTNER user - Role:', role);
    await createOrUpdateProfile(session);
    setShowAgreement(true);
    setLoading(false);
  }, [createOrUpdateProfile]);

  const handleAcceptAgreement = useCallback(async () => {
    setLoading(true);
    try {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      if (!session) throw new Error('No session found');
      
      const pendingRole = localStorage.getItem('pendingRole') || sessionStorage.getItem('pendingRole') || 'individual';
      
      const acceptanceResponse = await fetch('/api/legal/accept', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + session.access_token
        },
        body: JSON.stringify({ agreementType: pendingRole, version: '1.1-draft-2026-11-30' })
      });
      const acceptanceResult = await acceptanceResponse.json();
      if (!acceptanceResponse.ok || !acceptanceResult.success) throw new Error(acceptanceResult.error || 'Agreement acceptance could not be saved');

      const { error: profileUpdateError } = await supabase
        .from('profiles')
        .update({
          agreement_accepted: true,
          agreement_accepted_at: new Date().toISOString(),
          agreement_version: '1.1-draft-2026-11-30',
          updated_at: new Date().toISOString()
        })
        .eq('id', session.user.id);
      if (profileUpdateError) console.warn('General profile agreement flag update failed:', profileUpdateError);
      
      if (pendingRole === 'individual') {
        const referralCode = sessionStorage.getItem('referral_code');
        if (referralCode) {
          const referralResponse = await fetch('/api/referrals/attach', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
            body: JSON.stringify({
              referralCode,
              programType: sessionStorage.getItem('referral_program') || 'all',
              cityCode: sessionStorage.getItem('referral_city') || null
            })
          });
          if (referralResponse.ok) {
            sessionStorage.removeItem('referral_code');
            sessionStorage.removeItem('referral_program');
            sessionStorage.removeItem('referral_city');
          } else {
            const referralResult = await referralResponse.json();
            console.warn('Referral attribution was not saved:', referralResult.error);
          }
        }
        localStorage.removeItem('pendingIndividualAgreement');
      }

      toast.success('Welcome to Abbaa Carraa!');
      await new Promise(resolve => setTimeout(resolve, 500));
      
      const postAgreementRedirect = sessionStorage.getItem('postAgreementRedirect');
      sessionStorage.removeItem('postAgreementRedirect');
      clearStoredData();
      if (pendingRole === 'individual') {
        router.push(postAgreementRedirect || '/workspace');
      } else {
        router.push(`/become-${pendingRole}`);
      }
      
    } catch (err) {
      console.error('Accept agreement error:', err);
      toast.error('Failed to save agreement: ' + err.message);
      router.push('/login');
    } finally {
      setLoading(false);
    }
  }, [router]);

  const handleCloseAgreement = useCallback(() => {
    clearStoredData();
    sessionStorage.removeItem('postAgreementRedirect');
    supabase.auth.signOut();
    router.push('/login');
  }, [router]);

  useEffect(() => {
    let isMounted = true;

    const handleCallback = async () => {
      if (callbackStarted.current) return;
      callbackStarted.current = true;
      try {
        // ✅ Check for Telegram login token first
        const { token, telegram_id } = router.query;
        console.log('🔍 Router query:', { token: token?.substring(0, 20), telegram_id });
        
        if (token && telegram_id) {
          console.log('📱 Telegram login detected!');
          await handleTelegramLogin(token, telegram_id);
          return;
        }

        // Supabase may already have exchanged the OAuth code during client initialization.
        // Only exchange it manually if no session exists yet.
        let { data: { session }, error: sessionError } = await supabase.auth.getSession();
        if (sessionError) throw sessionError;

        const authCode = typeof router.query.code === 'string' ? router.query.code : null;
        if (!session && authCode) {
          const { data: exchangeData, error: exchangeError } =
            await supabase.auth.exchangeCodeForSession(authCode);
          if (exchangeError) throw exchangeError;
          session = exchangeData?.session || null;
        }

        if (!session) {
          throw new Error('No Supabase session was created. Please restart sign-in.');
        }

        // Read and clear the saved destination only after a valid session exists.
        const redirectUrl = getStoredRedirectUrl();
        const isPoolVip = isPoolOrVipRedirect(redirectUrl);
        console.log('🟢 Callback - Redirect URL:', redirectUrl);

        let pendingRole = localStorage.getItem('pendingRole') || sessionStorage.getItem('pendingRole') || 'individual';
        
        if (isPoolVip) {
          pendingRole = 'individual';
          console.log('🎯 Pool/VIP redirect - Forcing role to individual');
        }
        
        const { data: existingProfile } = await supabase
          .from('profiles')
          .select('role, agreement_accepted, agreement_version')
          .eq('id', session.user.id)
          .maybeSingle();

        if (existingProfile?.agreement_accepted === true && pendingRole !== 'individual') {
          await processPartnerUser(session, pendingRole, redirectUrl);
          if (isMounted) setProcessingComplete(true);
          return;
        }

        if (existingProfile?.agreement_accepted === true) {
          const currentVersion = '1.1-draft-2026-11-30';
          if (pendingRole === 'individual' && existingProfile.agreement_version !== currentVersion) {
            if (redirectUrl) sessionStorage.setItem('postAgreementRedirect', redirectUrl);
            localStorage.setItem('pendingRole', 'individual');
            sessionStorage.setItem('pendingRole', 'individual');
            setShowAgreement(true);
            setLoading(false);
            return;
          }

          console.log('✅ Existing user with current agreement acceptance');
          if (redirectUrl) {
            clearStoredData();
            window.location.href = redirectUrl;
            return;
          }
          clearStoredData();
          router.push('/workspace');
          return;
        }

        if (isMounted) {
          if (pendingRole === 'individual') {
            await processIndividualUser(session, redirectUrl);
          } else {
            await processPartnerUser(session, pendingRole, redirectUrl);
          }
        }
        
        if (isMounted) {
          setProcessingComplete(true);
        }
        
      } catch (err) {
        console.error('Callback error:', err);
        if (isMounted) {
          setError(err.message);
          toast.error('Authentication failed');
        }
        setTimeout(() => router.push('/login'), 3000);
      } finally {
        if (isMounted && !processingComplete) {
          setLoading(false);
        }
      }
    };

    if (router.isReady) {
      handleCallback();
    }

    return () => {
      isMounted = false;
    };
  }, [router.isReady, processIndividualUser, processPartnerUser, handleTelegramLogin]);

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="bg-red-50 p-6 rounded-lg text-center max-w-md">
          <div className="text-red-600 text-5xl mb-4">⚠️</div>
          <h2 className="text-xl font-bold mb-2">Authentication Error</h2>
          <p className="text-gray-600 mb-4">{error}</p>
          <button 
            onClick={() => router.push('/login')} 
            className="bg-green-600 text-white px-6 py-2 rounded-lg hover:bg-green-700"
          >
            Back to Login
          </button>
        </div>
      </div>
    );
  }

  if (loading) {
    return <LoadingSpinner fullPage message="Completing sign in..." />;
  }

  if (showAgreement) {
    const pendingRole = localStorage.getItem('pendingRole') || sessionStorage.getItem('pendingRole') || 'individual';
    return (
      <AgreementModal
        isOpen={true}
        onClose={handleCloseAgreement}
        onAccept={handleAcceptAgreement}
        userRole={pendingRole}
      />
    );
  }

  return null;
}
