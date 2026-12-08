import { useRouter } from 'next/router';
import { useState } from 'react';
import toast from 'react-hot-toast';
import MobileMenuSheet from './MobileMenuSheet';

export default function MobileBottomNav() {
  const router = useRouter();
  const [showMenu, setShowMenu] = useState(false);

  const navItems = [
    { name: 'Home', icon: '🏠', path: '/' },
    { name: 'Pools', icon: '🎁', path: '/listings' },
    { name: 'Tickets', icon: '🎫', path: '/tickets' },
    { name: 'Profile', icon: '👤', path: '/profile' },
  ];

  const navigate = async path => { try { await router.push(path); } catch (error) { toast.error('Could not open that page.'); } };

  const isActive = path => {
    if (path === '/') return router.pathname === '/';
    return router.pathname === path || router.pathname.startsWith(path + '/');
  };

  return (
    <>
      <nav aria-label="Mobile bottom navigation" className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 flex justify-around items-center py-2 px-2 z-50 shadow-lg pb-safe">
        {navItems.map(item => (
          <button key={item.name} type="button" onClick={() => navigate(item.path)} aria-current={isActive(item.path) ? 'page' : undefined} className={'flex flex-col items-center py-2 px-3 rounded-xl transition-all duration-200 min-w-[60px] ' + (isActive(item.path) ? 'text-green-700 bg-green-50' : 'text-gray-500 hover:text-green-600')}>
            <span className="text-2xl">{item.icon}</span>
            <span className="text-xs mt-0.5 font-medium">{item.name}</span>
          </button>
        ))}
        <button type="button" aria-expanded={showMenu} aria-label="Open main menu" onClick={() => setShowMenu(true)} className={'flex flex-col items-center py-2 px-3 rounded-xl transition-all duration-200 min-w-[60px] ' + (showMenu ? 'text-green-700 bg-green-50' : 'text-gray-500')}>
          <span className="text-2xl">☰</span>
          <span className="text-xs mt-0.5 font-medium">Menu</span>
        </button>
      </nav>
      <MobileMenuSheet isOpen={showMenu} onClose={() => setShowMenu(false)} />
    </>
  );
}
