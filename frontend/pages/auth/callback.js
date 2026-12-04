import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { supabase } from '../../lib/supabase';
import toast from 'react-hot-toast';

const safeInternalPath = (value) =>
  typeof value === 'string' && value.startsWith('/') && !value.startsWith('//')
    ? value
    : null;

export default function LoginCallback() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!router.isReady) return;
    let cancelled = false;

    const handleGoogleCallback = async () => {
      try {
        const { data: { user }, error } = await supabase.auth.getUser();
        if (error) throw error;
        if (!user) {
          router.replace('/login');
          return;
        }

        // The admin account is authoritative. Some Super Admin profiles still
        // carry user_type='individual', so profile-only routing sends admins to
        // the wrong dashboard on their first login.
        const { data: adminRecord, error: adminError } = await supabase
          .from('admins')
          .select('role,is_active')
          .eq('user_id', user.id)
          .maybeSingle();
        if (adminError) throw adminError;

        const { data: profile, error: profileError } = await supabase
          .from('profiles')
          .select('user_type,role')
          .eq('id', user.id)
          .maybeSingle();
        if (profileError) throw profileError;

        const requested = safeInternalPath(
          localStorage.getItem('abbaa_redirect_after_login') ||
          sessionStorage.getItem('redirectAfterLogin') ||
          router.query.redirect
        );
        const isActiveAdmin = Boolean(adminRecord?.is_active) &&
          ['admin', 'super_admin'].includes(String(adminRecord?.role || '').toLowerCase());

        let destination;
        if (isActiveAdmin) {
          destination = requested?.startsWith('/admin/') ? requested : '/admin/dashboard';
        } else if (requested) {
          destination = requested;
        } else {
          const role = String(profile?.user_type || profile?.role || 'individual').toLowerCase();
          const destinations = {
            agent: '/agent/dashboard',
            vendor: '/vendor/dashboard',
            organization: '/organization/dashboard',
            individual: '/dashboard'
          };
          destination = destinations[role] || '/dashboard';
        }

        localStorage.removeItem('abbaa_redirect_after_login');
        sessionStorage.removeItem('redirectAfterLogin');
        localStorage.removeItem('pendingRole');
        sessionStorage.removeItem('pendingRole');
        toast.success('Logged in successfully!');
        if (!cancelled) router.replace(destination);
      } catch (error) {
        console.error('Google login callback failed:', error);
        toast.error(error.message || 'Login failed. Please try again.');
        if (!cancelled) router.replace('/login');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    handleGoogleCallback();
    return () => { cancelled = true; };
  }, [router.isReady]);

  if (!loading) return null;
  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50">
      <div className="text-center">
        <div className="mx-auto mb-4 h-12 w-12 animate-spin rounded-full border-b-2 border-blue-600" />
        <p className="text-slate-600">Completing secure sign-in…</p>
      </div>
    </div>
  );
}
