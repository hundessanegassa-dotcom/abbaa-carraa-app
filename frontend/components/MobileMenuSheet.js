import { useRouter } from 'next/router';
import { supabase } from '../lib/supabase';
import toast from 'react-hot-toast';

export default function MobileMenuSheet({ isOpen, onClose }) {
  const router = useRouter();

  const menuItems = [
    { name: 'Dashboard', icon: '▦', path: '/workspace' },
    { name: 'Regular Pools', icon: '◇', path: '/listings' },
    { name: 'Independent Shops', icon: '🛍', path: '/create-shop' },
    { name: 'Merkato VIP', icon: '◆', path: '/merkato-seat' },
    { name: 'City VIP', icon: '⌖', path: '/cities' },
    { name: 'Community Forum', icon: '✦', path: '/community' },
    { name: 'Notifications', icon: '◉', path: '/notifications' },
    { name: 'Profile', icon: '○', path: '/profile' },
    { name: 'Settings', icon: '⚙', path: '/settings' },
    { name: 'Switch workspace', icon: '⇄', path: '/workspace?choose=1' },
  ];

  const navigate = async (path) => {
    onClose?.();
    try {
      await router.push(path);
    } catch (error) {
      toast.error('Could not open that page. Please try again.');
    }
  };

  const handleLogout = async () => {
    try {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      onClose?.();
      ['pendingRole', 'redirectAfterLogin', 'abbaa_redirect_after_login', 'abbaa_vip_pending', 'abbaa_preferred_workspace'].forEach(key => {
        localStorage.removeItem(key);
        sessionStorage.removeItem(key);
      });
      await router.replace('/login');
      toast.success('Logged out');
    } catch (error) {
      toast.error(error.message || 'Could not log out. Please try again.');
    }
  };

  if (!isOpen) return null;

  return (
    <>
      <button type="button" aria-label="Close menu" className="fixed inset-0 bg-slate-950/55 z-[100]" onClick={onClose} />
      <section role="dialog" aria-modal="true" aria-label="Main menu" className="fixed bottom-0 left-0 right-0 bg-white rounded-t-3xl z-[101] shadow-2xl max-h-[82vh] overflow-y-auto">
        <div className="sticky top-0 bg-white pt-4 pb-3 border-b border-slate-100 rounded-t-3xl">
          <div className="w-12 h-1 bg-slate-300 rounded-full mx-auto mb-2" />
          <h3 className="text-lg font-bold text-center text-slate-900">Menu</h3>
          <button type="button" onClick={onClose} className="absolute right-4 top-3 h-9 w-9 rounded-full text-slate-500 hover:bg-slate-100 text-2xl" aria-label="Close menu">×</button>
        </div>
        <nav className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-2">
          {menuItems.map(item => (
            <button key={item.name} type="button" onClick={() => navigate(item.path)} className="flex items-center gap-4 min-h-12 p-3 rounded-xl border border-slate-100 text-slate-700 hover:border-emerald-200 hover:bg-emerald-50 active:bg-emerald-100 transition text-left w-full">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-50 text-lg font-bold" aria-hidden="true">{item.icon}</span>
              <span className="text-sm font-semibold">{item.name}</span>
              <span className="ml-auto text-slate-400" aria-hidden="true">›</span>
            </button>
          ))}
          <button type="button" onClick={handleLogout} className="sm:col-span-2 flex items-center gap-4 min-h-12 p-3 rounded-xl border border-red-100 text-red-600 hover:bg-red-50 transition w-full text-left">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-red-50 text-lg" aria-hidden="true">↪</span>
            <span className="text-sm font-semibold">Logout</span>
          </button>
        </nav>
      </section>
    </>
  );
}
