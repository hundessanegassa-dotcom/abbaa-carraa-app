// components/AdminGuard.js
import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { supabase } from '../lib/supabase';
import LoadingSpinner from './LoadingSpinner';

export default function AdminGuard({ children }) {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    const checkAdmin = async () => {
      try {
        // Get current user
        const { data: { user }, error: userError } = await supabase.auth.getUser();
        
        if (userError || !user) {
          router.push('/login');
          return;
        }
        
        // The protected admins table is the sole source of administrator authority.
        const { data: adminRecord, error: adminError } = await supabase
          .from('admins')
          .select('user_id')
          .eq('user_id', user.id)
          .eq('is_active', true)
          .maybeSingle();
        if (adminError) throw adminError;

        if (adminRecord) {
          setIsAdmin(true);
        } else {
          // Not an admin, redirect to home
          router.push('/');
        }
      } catch (error) {
        console.error('Admin check error:', error);
        router.push('/login');
      } finally {
        setLoading(false);
      }
    };
    
    checkAdmin();
  }, [router]);
  
  if (loading) {
    return <LoadingSpinner fullPage message="Verifying admin access..." />;
  }
  
  return isAdmin ? children : null;
}
