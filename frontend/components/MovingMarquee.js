// components/MovingMarquee.js
import React from 'react';

export default function MovingMarquee() {
  const marqueeText = `🏆 PrizeHub Ethiopia • Regular Pools • City VIP • Merkato VIP • Independent Shops • Choose the available tier before selecting seats • Telebirr and bank transfer accepted • Review fees and rules before payment • Explore approved offers today!`;

  return (
    <div className="w-full overflow-hidden bg-gradient-to-r from-green-600 to-teal-600 py-2.5 md:py-3 shadow-inner relative z-50">
      <div className="whitespace-nowrap animate-marquee-slow" style={{ display: 'inline-block' }}>
        <span className="text-white font-semibold text-[11px] md:text-sm tracking-wide px-4">{marqueeText}</span>
      </div>
      <style jsx>{`
        @keyframes marquee-slow {
          0% { transform: translateX(100%); }
          100% { transform: translateX(-100%); }
        }
        .animate-marquee-slow {
          animation: marquee-slow 45s linear infinite;
          will-change: transform;
        }
        .animate-marquee-slow:hover { animation-play-state: paused; }
      `}</style>
    </div>
  );
}
