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

  const getPreferredWorkspaceUrl = async (session) => {
    if (!session?.access_token) return null;
    try {
      const response = await fetch('/api/workspaces', {
        headers: { Authorization: 'Bearer ' + session.access_token },
        cache: 'no-store'
      });
      if (!response.ok) return null;
      const result = await response.json();
      const roles = result.roles || [];
      const preferredRole = localStorage.getItem('abbaa_preferred_workspace');
      const selected = (preferredRole && roles.find(item => item.role === preferredRole))
        || roles.find(item => item.role === 'admin')
        || (roles.length === 1 ? roles[0] : null);
      return selected?.href || null;
    } catch (err) {
      console.warn('Could not resolve preferred workspace:', err);
      return null;
    }
  };

  const getStoredRedirectUrl = () => {
    const toSafeLocalPath = (candidate) => {
      if (typeof candidate !== 'string' || !candidate.startsWith('/') || candidate.startsWith('//')) return null;
      try {
        const parsed = new URL(candidate, window.location.origin);
        if (parsed.origin !== window.location.origin) return null;
        return parsed.pathname + parsed.search + parsed.hash;
      } catch {
        return null;
      }
    };
    // The OAuth callback URL is the durable fallback; storage remains for
    // password/Telegram flows and older links.
    const callbackRedirect = toSafeLocalPath(router.query.next)
      || toSafeLocalPath(router.query.redirect);
    const storedLocal = toSafeLocalPath(localStorage.getItem('abbaa_redirect_after_login'))
      || toSafeLocalPath(localStorage.getItem('redirectAfterLogin'))
      || toSafeLocalPath(localStorage.getItem('redirect_after_login'));
    const storedSession = toSafeLocalPath(sessionStorage.getItem('redirectAfterLogin'))
      || toSafeLocalPath(sessionStorage.getItem('postAgreementRedirect'));
    localStorage.removeItem('abbaa_redirect_after_login');
    localStorage.removeItem('redirectAfterLogin');
    sessionStorage.removeItem('redirectAfterLogin');
    return callbackRedirect || storedLocal || storedSession || null;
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
        status: 'active',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      })
      .select()
      .single();
    if (error) throw error;
    return newProfile;

  }, []);

  // Process individual user
  const processIndividualUser = useCallback(async (session, redirectUrl) => {
    console.log('👤 Processing INDIVIDUAL user');
    await createOrUpdateProfile(session);
    if (redirectUrl) {
      sessionStorage.setItem('postAgreementRedirect', redirectUrl);
      localStorage.setItem('abbaa_post_agreement_redirect', redirectUrl);
    }
    localStorage.setItem('pendingRole', 'individual');
    sessionStorage.setItem('pendingRole', 'individual');
    setShowAgreement(true);
    setLoading(false);
  }, [createOrUpdateProfile]);

  // Process partner user
  const processPartnerUser = useCallback(async (session, role, redirectUrl) => {
    console.log('🤝 Processing PARTNER user - Role:', role);
    await createOrUpdateProfile(session);
    if (redirectUrl) {
      sessionStorage.setItem('postAgreementRedirect', redirectUrl);
      localStorage.setItem('abbaa_post_agreement_redirect', redirectUrl);
    }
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
      
      const postAgreementRedirect = sessionStorage.getItem('postAgreementRedirect')
        || localStorage.getItem('abbaa_post_agreement_redirect');
      sessionStorage.removeItem('postAgreementRedirect');
      localStorage.removeItem('abbaa_post_agreement_redirect');
      clearStoredData();
      if (pendingRole === 'individual') {
        const preferredUrl = postAgreementRedirect ? null : await getPreferredWorkspaceUrl(session);
        router.replace(postAgreementRedirect || preferredUrl || '/workspace');
      } else {
        router.push(postAgreementRedirect || `/become-${pendingRole}`);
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
    localStorage.removeItem('abbaa_post_agreement_redirect');
    supabase.auth.signOut();
    router.push('/login');
  }, [router]);

  useEffect(() => {
    let isMounted = true;

    const handleCallback = async () => {
      if (callbackStarted.current) return;
      callbackStarted.current = true;
      try {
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
          .select('role, agreement_accepted')
          .eq('id', session.user.id)
          .maybeSingle();

        if (existingProfile?.agreement_accepted === true && pendingRole !== 'individual') {
          await processPartnerUser(session, pendingRole, redirectUrl);
          if (isMounted) setProcessingComplete(true);
          return;
        }

        if (existingProfile?.agreement_accepted === true) {
          console.log('✅ Existing user with current agreement acceptance');
          if (redirectUrl) {
            clearStoredData();
            window.location.href = redirectUrl;
            return;
          }
          clearStoredData();
          const preferredUrl = await getPreferredWorkspaceUrl(session);
          router.replace(preferredUrl || '/workspace');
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
  }, [router.isReady, router.query.code, processIndividualUser, processPartnerUser, router]);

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
