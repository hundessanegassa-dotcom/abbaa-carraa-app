import Link from 'next/link';
import { useRouter } from 'next/router';
import { supabase } from '../lib/supabase';
import toast from 'react-hot-toast';

export default function MobileMenuSheet({ isOpen, onClose }) {
  const router = useRouter();

  const handleLogout = async () => {
    try {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      toast.success('Logged out');
      onClose?.();
      router.replace('/login');
    } catch (error) {
      toast.error(error.message || 'Could not log out. Please try again.');
    }
  };

  if (!isOpen) return null;

  const menuItems = [
    { name: 'Dashboard', icon: '📊', path: '/dashboard' },
    { name: 'Browse Prizes', icon: '🎁', path: '/listings' },
    { name: 'Merkato VIP', icon: '🏪', path: '/merkato-seat' },
    { name: 'City VIP', icon: '🏙️', path: '/cities' },
    { name: 'Tickets', icon: '🎫', path: '/tickets' },
    { name: 'Notifications', icon: '🔔', path: '/notifications' },
    { name: 'Profile', icon: '👤', path: '/profile' },
    { name: 'Settings', icon: '⚙️', path: '/settings' },
    { name: 'Switch workspace', icon: '⇄', path: '/workspace?choose=1' },
  ];

  return (
    <>
      <button type="button" aria-label="Close menu" className="fixed inset-0 bg-black/50 z-[100] transition-opacity" onClick={onClose} />
      <section role="dialog" aria-modal="true" aria-label="Main menu" className="fixed bottom-0 left-0 right-0 bg-white rounded-t-3xl z-[101] shadow-2xl animate-slide-up max-h-[82vh] overflow-y-auto">
        <div className="sticky top-0 bg-white pt-4 pb-3 border-b border-gray-100 rounded-t-3xl">
          <div className="w-12 h-1 bg-gray-300 rounded-full mx-auto mb-2" />
          <h3 className="text-lg font-bold text-center text-slate-900">Menu</h3>
          <button type="button" onClick={onClose} className="absolute right-4 top-3 text-gray-500 text-2xl" aria-label="Close menu">×</button>
        </div>
        <nav className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-2">
          {menuItems.map(item => (
            <Link key={item.name} href={item.path} onClick={onClose} className="flex items-center gap-4 min-h-12 p-3 rounded-xl border border-slate-100 text-slate-700 hover:border-emerald-200 hover:bg-emerald-50 active:bg-emerald-100 transition">
              <span className="text-xl" aria-hidden="true">{item.icon}</span>
              <span className="text-sm font-semibold">{item.name}</span>
            </Link>
          ))}
          <button type="button" onClick={handleLogout} className="sm:col-span-2 flex items-center gap-4 min-h-12 p-3 rounded-xl border border-red-100 text-red-600 hover:bg-red-50 transition w-full text-left">
            <span className="text-xl" aria-hidden="true">🚪</span>
            <span className="text-sm font-semibold">Logout</span>
          </button>
        </nav>
      </section>
      <style jsx>{'@keyframes slideUp { from { transform: translateY(100%); } to { transform: translateY(0); } } .animate-slide-up { animation: slideUp 0.25s ease-out; }'}</style>
    </>
  );
}
