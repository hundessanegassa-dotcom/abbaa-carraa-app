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
  // Keep one callback operation across Next/React Strict Mode effect replays.
  const callbackPromise = useRef(null);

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
      const applications = result.applications || [];
      const preferredRole = localStorage.getItem('abbaa_preferred_workspace');
      const preferredSelection = preferredRole && (preferredRole !== 'individual' || applications.length === 0)
        ? roles.find(item => item.role === preferredRole)
        : null;
      const selected = roles.find(item => item.role === 'admin')
        || preferredSelection
        || (applications.length === 0 && roles.length === 1 ? roles[0] : null);
      return selected?.href || (applications.length > 0 ? '/workspace?choose=1' : null);
    } catch (err) {
      console.warn('Could not resolve preferred workspace:', err);
      return null;
    }
  };

  const getStoredRedirectUrl = () => {
    // OAuth providers may return only the callback URL. Preserve the explicit
    // same-site destination in the callback query before consulting browser storage.
    const next = router.query.next;
    if (typeof next === 'string' && next.startsWith('/') && !next.startsWith('//') && next !== '/' && next !== '/home') {
      localStorage.removeItem('abbaa_redirect_after_login');
      sessionStorage.removeItem('redirectAfterLogin');
      return next;
    }
    const storedLocal = localStorage.getItem('abbaa_redirect_after_login');
    const storedSession = sessionStorage.getItem('redirectAfterLogin');
    const redirectUrl = [storedLocal, storedSession].find(value =>
      typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') && value !== '/' && value !== '/home'
    ) || null;
    localStorage.removeItem('abbaa_redirect_after_login');
    sessionStorage.removeItem('redirectAfterLogin');
    return redirectUrl;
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
    if (redirectUrl) sessionStorage.setItem('postAgreementRedirect', redirectUrl);
    localStorage.setItem('pendingRole', role);
    sessionStorage.setItem('pendingRole', role);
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
      
      const postAgreementRedirect = sessionStorage.getItem('postAgreementRedirect');
      sessionStorage.removeItem('postAgreementRedirect');
      const preferredUrl = pendingRole === 'individual' ? await getPreferredWorkspaceUrl(session) : null;
      const safePostAgreementRedirect = postAgreementRedirect && postAgreementRedirect.startsWith('/') && !postAgreementRedirect.startsWith('//');
      const adminShouldWin = preferredUrl === '/admin/dashboard' && !isPoolOrVipRedirect(postAgreementRedirect);
      clearStoredData();
      if (adminShouldWin) {
        router.replace('/admin/dashboard');
      } else if (safePostAgreementRedirect) {
        router.replace(postAgreementRedirect);
      } else if (pendingRole === 'individual') {
        router.replace(preferredUrl || '/workspace');
      } else {
        router.replace(`/become-${pendingRole}`);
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
    if (!router.isReady) return;

    const handleCallback = async () => {
      try {
        const callbackUrl = new URL(window.location.href);
        const callbackHash = new URLSearchParams(callbackUrl.hash.replace(/^#/, ''));
        const providerError = callbackUrl.searchParams.get('error_description')
          || callbackUrl.searchParams.get('error')
          || callbackHash.get('error_description')
          || callbackHash.get('error');
        if (providerError) {
          throw new Error(providerError);
        }

        // Supabase's PKCE URL detection may exchange the code during client
        // initialization. getSession waits for initialization; only exchange
        // manually if initialization did not produce a session.
        let { data: { session }, error: sessionError } = await supabase.auth.getSession();
        if (sessionError) throw sessionError;

        const authCode = callbackUrl.searchParams.get('code')
          || (typeof router.query.code === 'string' ? router.query.code : null);

        if (!session && authCode) {
          const { data: exchangeData, error: exchangeError } =
            await supabase.auth.exchangeCodeForSession(authCode);

          if (exchangeError) {
            // The URL detector may have completed the exchange concurrently.
            const retry = await supabase.auth.getSession();
            if (retry.error) throw retry.error;
            session = retry.data?.session || null;
            if (!session) throw exchangeError;
          } else {
            session = exchangeData?.session || null;
          }
        }

        if (!session) {
          const retry = await supabase.auth.getSession();
          if (retry.error) throw retry.error;
          session = retry.data?.session || null;
        }

        if (!session?.user?.id || !session.access_token) {
          throw new Error(
            'Google returned to the app, but Supabase did not establish a session. Check the Supabase callback URL allow-list and the Vercel preview environment variables.'
          );
        }

        // Keep the original same-site destination until authentication is
        // confirmed. Never accept an external redirect.
        const redirectUrl = getStoredRedirectUrl();
        const isPoolVip = isPoolOrVipRedirect(redirectUrl);
        console.log('OAuth callback session established; destination:', redirectUrl || '/workspace');

        let pendingRole = localStorage.getItem('pendingRole')
          || sessionStorage.getItem('pendingRole')
          || 'individual';

        if (isPoolVip) pendingRole = 'individual';

        const { data: existingProfile, error: profileLookupError } = await supabase
          .from('profiles')
          .select('role, agreement_accepted')
          .eq('id', session.user.id)
          .maybeSingle();

        if (profileLookupError) {
          console.warn('Profile lookup after authentication failed:', profileLookupError);
        }

        if (existingProfile?.agreement_accepted === true && pendingRole !== 'individual') {
          const workspaceResponse = await fetch('/api/workspaces', {
            headers: { Authorization: 'Bearer ' + session.access_token },
            cache: 'no-store'
          });
          if (workspaceResponse.ok) {
            const workspaceData = await workspaceResponse.json();
            const activeRole = (workspaceData.roles || []).find(item => item.role === pendingRole);
            if (activeRole?.href) {
              localStorage.setItem('abbaa_preferred_workspace', pendingRole);
              clearStoredData();
              window.location.replace(activeRole.href);
              return;
            }
            const pendingApplication = (workspaceData.applications || []).find(item => item.role === pendingRole);
            if (pendingApplication?.agreementAccepted) {
              clearStoredData();
              window.location.replace('/workspace?choose=1');
              return;
            }
          }
          await processPartnerUser(session, pendingRole, redirectUrl);
          return;
        }

        if (existingProfile?.agreement_accepted === true) {
          const preferredUrl = await getPreferredWorkspaceUrl(session);
          const adminShouldWin = preferredUrl === '/admin/dashboard' && !isPoolVip;
          if (adminShouldWin) {
            clearStoredData();
            window.location.replace('/admin/dashboard');
            return;
          }
          if (redirectUrl) {
            clearStoredData();
            window.location.replace(redirectUrl);
            return;
          }
          clearStoredData();
          window.location.replace(preferredUrl || '/workspace');
          return;
        }

        if (pendingRole === 'individual') {
          await processIndividualUser(session, redirectUrl);
        } else {
          await processPartnerUser(session, pendingRole, redirectUrl);
        }
      } catch (err) {
        console.error('OAuth callback failed:', err);
        setError(err?.message || 'Authentication could not be completed.');
        toast.error(err?.message || 'Authentication failed');
      } finally {
        setLoading(false);
      }
    };

    // React Strict Mode can replay effects. Reuse the same exchange promise so
    // a one-time PKCE code is never exchanged twice.
    if (!callbackPromise.current) {
      callbackPromise.current = handleCallback();
    }
  }, [router.isReady, router.asPath, processIndividualUser, processPartnerUser]);

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="bg-red-50 p-6 rounded-lg text-center max-w-md">
          <div className="text-red-600 text-5xl mb-4">⚠️</div>
          <h2 className="text-xl font-bold mb-2">Authentication Error</h2>
          <p className="text-gray-600 mb-4">{error}</p>
          <button 
            onClick={() => { callbackPromise.current = null; router.push('/login'); }} 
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
