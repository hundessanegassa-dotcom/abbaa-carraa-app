// components/TopCitySelector.js - UPDATED WITH ALL 94 CITIES
import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';

// ALL 94 ETHIOPIAN CITIES - COMPLETE LIST
const allCities = [
  // Central & Major Cities (3)
  { id: 'addis-ababa', name: 'Addis Ababa', region: 'Central', icon: '🏙️' },
  { id: 'shaggar', name: 'Shaggar City', region: 'Oromia', icon: '🏗️' },
  { id: 'dire-dawa', name: 'Dire Dawa', region: 'Dire Dawa', icon: '🚂' },
  
  // Tigray Region (8)
  { id: 'mekelle', name: 'Mekelle', region: 'Tigray', icon: '🏭' },
  { id: 'axum', name: 'Axum', region: 'Tigray', icon: '🏛️' },
  { id: 'adigrat', name: 'Adigrat', region: 'Tigray', icon: '🏔️' },
  { id: 'shire', name: 'Shire', region: 'Tigray', icon: '🏔️' },
  { id: 'mekoni', name: 'Mekoni', region: 'Tigray', icon: '🏔️' },
  { id: 'maychew', name: 'Maychew', region: 'Tigray', icon: '🏔️' },
  { id: 'abiy-addi', name: 'Abiy Addi', region: 'Tigray', icon: '🏔️' },
  { id: 'wukro', name: 'Wukro', region: 'Tigray', icon: '🏔️' },
  
  // Amhara Region (16)
  { id: 'gondar', name: 'Gondar', region: 'Amhara', icon: '🏰' },
  { id: 'bahir-dar', name: 'Bahir Dar', region: 'Amhara', icon: '🏞️' },
  { id: 'dessie', name: 'Dessie', region: 'Amhara', icon: '🏔️' },
  { id: 'debre-markos', name: 'Debre Markos', region: 'Amhara', icon: '⛪' },
  { id: 'finote-selam', name: 'Finote Selam', region: 'Amhara', icon: '🌅' },
  { id: 'woldia', name: 'Woldia', region: 'Amhara', icon: '🎓' },
  { id: 'debre-birhan', name: 'Debre Birhan', region: 'Amhara', icon: '⭐' },
  { id: 'kombolcha', name: 'Kombolcha', region: 'Amhara', icon: '🏭' },
  { id: 'sekota', name: 'Sekota', region: 'Amhara', icon: '🏔️' },
  { id: 'aykal', name: 'Aykal', region: 'Amhara', icon: '🏔️' },
  { id: 'metema', name: 'Metema', region: 'Amhara', icon: '🛣️' },
  { id: 'debre-tabor', name: 'Debre Tabor', region: 'Amhara', icon: '⛪' },
  { id: 'bati', name: 'Bati', region: 'Amhara', icon: '🏔️' },
  { id: 'kemise', name: 'Kemise', region: 'Amhara', icon: '🏔️' },
  { id: 'injibara', name: 'Injibara', region: 'Amhara', icon: '🏔️' },
  { id: 'lalibela', name: 'Lalibela', region: 'Amhara', icon: '⛪' },
  
  // Oromia Region (35)
  { id: 'adama', name: 'Adama', region: 'Oromia', icon: '🏭' },
  { id: 'jimma', name: 'Jimma', region: 'Oromia', icon: '☕' },
  { id: 'bishoftu', name: 'Bishoftu', region: 'Oromia', icon: '✈️' },
  { id: 'asella', name: 'Asella', region: 'Oromia', icon: '🏔️' },
  { id: 'shashemene', name: 'Shashemene', region: 'Oromia', icon: '🛍️' },
  { id: 'robe', name: 'Robe', region: 'Oromia', icon: '🌄' },
  { id: 'ginir', name: 'Ginir', region: 'Oromia', icon: '🏞️' },
  { id: 'yabelo', name: 'Yabelo', region: 'Oromia', icon: '🐪' },
  { id: 'moyale', name: 'Moyale', region: 'Oromia', icon: '🛣️' },
  { id: 'chiro', name: 'Chiro', region: 'Oromia', icon: '🏔️' },
  { id: 'fiche', name: 'Fiche', region: 'Oromia', icon: '🌾' },
  { id: 'woliso', name: 'Woliso', region: 'Oromia', icon: '💧' },
  { id: 'ambo', name: 'Ambo', region: 'Oromia', icon: '💧' },
  { id: 'nekemte', name: 'Nekemte', region: 'Oromia', icon: '☕' },
  { id: 'gimbi', name: 'Gimbi', region: 'Oromia', icon: '🏔️' },
  { id: 'dembi-dollo', name: 'Dembi Dollo', region: 'Oromia', icon: '💰' },
  { id: 'shambu', name: 'Shambu', region: 'Oromia', icon: '🌾' },
  { id: 'metu', name: 'Metu', region: 'Oromia', icon: '🌿' },
  { id: 'bedele', name: 'Bedele', region: 'Oromia', icon: '🍺' },
  { id: 'bule-hora', name: 'Bule Hora', region: 'Oromia', icon: '🎓' },
  { id: 'negele-borana', name: 'Negele Borana', region: 'Oromia', icon: '🐪' },
  { id: 'ziway', name: 'Ziway', region: 'Oromia', icon: '🐟' },
  { id: 'mojo', name: 'Mojo', region: 'Oromia', icon: '🚛' },
  { id: 'dodola', name: 'Dodola', region: 'Oromia', icon: '🏔️' },
  { id: 'gera', name: 'Gera', region: 'Oromia', icon: '☕' },
  { id: 'agaro', name: 'Agaro', region: 'Oromia', icon: '☕' },
  { id: 'lemu', name: 'Lemu', region: 'Oromia', icon: '🌾' },
  { id: 'hagere-mariam', name: 'Hagere Mariam', region: 'Oromia', icon: '🏔️' },
  { id: 'shakiso', name: 'Shakiso', region: 'Oromia', icon: '💰' },
  { id: 'kibre-mengist', name: 'Kibre Mengist', region: 'Oromia', icon: '🏔️' },
  { id: 'wachile', name: 'Wachile', region: 'Oromia', icon: '🐪' },
  { id: 'goba', name: 'Goba', region: 'Oromia', icon: '🏔️' },
  { id: 'sinana', name: 'Sinana', region: 'Oromia', icon: '🌾' },
  { id: 'dinsho', name: 'Dinsho', region: 'Oromia', icon: '🏞️' },
  
  // Somali Region (9)
  { id: 'jijiga', name: 'Jijiga', region: 'Somali', icon: '🐪' },
  { id: 'degehabur', name: 'Degehabur', region: 'Somali', icon: '🏔️' },
  { id: 'kebri-dehar', name: 'Kebri Dehar', region: 'Somali', icon: '🏔️' },
  { id: 'gode', name: 'Gode', region: 'Somali', icon: '🏔️' },
  { id: 'warder', name: 'Warder', region: 'Somali', icon: '🐪' },
  { id: 'shilabo', name: 'Shilabo', region: 'Somali', icon: '🐪' },
  { id: 'kelafo', name: 'Kelafo', region: 'Somali', icon: '🏔️' },
  { id: 'mustahil', name: 'Mustahil', region: 'Somali', icon: '🏔️' },
  { id: 'ferfer', name: 'Ferfer', region: 'Somali', icon: '🛣️' },
  
  // Harari Region (1)
  { id: 'harar', name: 'Harar', region: 'Harari', icon: '🏛️' },
  
  // Sidama Region (3)
  { id: 'hawassa', name: 'Hawassa', region: 'Sidama', icon: '🏞️' },
  { id: 'yirgalem', name: 'Yirgalem', region: 'Sidama', icon: '☕' },
  { id: 'awassa', name: 'Awassa', region: 'Sidama', icon: '🏞️' },
  
  // South Ethiopia Region (14)
  { id: 'arba-minch', name: 'Arba Minch', region: 'South', icon: '🏞️' },
  { id: 'sodo', name: 'Sodo', region: 'South', icon: '🛍️' },
  { id: 'dilla', name: 'Dilla', region: 'South', icon: '☕' },
  { id: 'sawla', name: 'Sawla', region: 'South', icon: '🏔️' },
  { id: 'jinka', name: 'Jinka', region: 'South', icon: '🏔️' },
  { id: 'konso', name: 'Konso', region: 'South', icon: '🏔️' },
  { id: 'karat', name: 'Karat', region: 'South', icon: '🏔️' },
  { id: 'bonga', name: 'Bonga', region: 'South', icon: '☕' },
  { id: 'mizan-teferi', name: 'Mizan Teferi', region: 'South', icon: '🏔️' },
  { id: 'teppi', name: 'Teppi', region: 'South', icon: '🌿' },
  { id: 'gereb', name: 'Gereb', region: 'South', icon: '🏔️' },
  { id: 'key-afar', name: 'Key Afar', region: 'South', icon: '🏔️' },
  { id: 'bako', name: 'Bako', region: 'South', icon: '🏔️' },
  { id: 'welkite', name: 'Welkite', region: 'South', icon: '🏔️' },
  
  // Benishangul-Gumuz Region (5)
  { id: 'assosa', name: 'Assosa', region: 'Benishangul', icon: '🌿' },
  { id: 'gilgel-beles', name: 'Gilgel Beles', region: 'Benishangul', icon: '💧' },
  { id: 'kamashi', name: 'Kamashi', region: 'Benishangul', icon: '🏔️' },
  { id: 'metekel', name: 'Metekel', region: 'Benishangul', icon: '🏔️' },
  { id: 'dibate', name: 'Dibate', region: 'Benishangul', icon: '🏔️' },
  
  // Gambella Region (4)
  { id: 'gambella', name: 'Gambella', region: 'Gambella', icon: '🏞️' },
  { id: 'meti', name: 'Meti', region: 'Gambella', icon: '🏔️' },
  { id: 'fugnido', name: 'Fugnido', region: 'Gambella', icon: '🏞️' },
  { id: 'itur', name: 'Itur', region: 'Gambella', icon: '🏔️' },
  
  // Afar Region (7)
  { id: 'semera', name: 'Semera', region: 'Afar', icon: '🐪' },
  { id: 'asaita', name: 'Asaita', region: 'Afar', icon: '🏔️' },
  { id: 'logiya', name: 'Logiya', region: 'Afar', icon: '🛣️' },
  { id: 'abila', name: 'Abila', region: 'Afar', icon: '🐪' },
  { id: 'dubti', name: 'Dubti', region: 'Afar', icon: '🏔️' },
  { id: 'elidar', name: 'Elidar', region: 'Afar', icon: '🏔️' },
  { id: 'chifra', name: 'Chifra', region: 'Afar', icon: '🏔️' },
];

export default function TopCitySelector() {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const dropdownRef = useRef(null);

  // Get current city from URL
  const currentCityId = router.query.city || '';
  const currentCity = allCities.find(c => c.id === currentCityId);

  const filteredCities = allCities.filter(city =>
    city.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    city.nameEn.toLowerCase().includes(searchTerm.toLowerCase()) ||
    city.region.toLowerCase().includes(searchTerm.toLowerCase())
  );

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(event) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <div className="relative" ref={dropdownRef}>
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center gap-2 px-3 py-2 bg-gray-800 hover:bg-gray-700 rounded-lg transition text-gray-300 hover:text-white text-sm"
      >
        <span>🌍</span>
        <span className="hidden sm:inline">
          {currentCity ? currentCity.nameEn : 'Select City'}
        </span>
        <svg className={`w-4 h-4 transition-transform ${isOpen ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {isOpen && (
        <div className="absolute right-0 mt-2 w-80 bg-white rounded-xl shadow-2xl border border-gray-200 z-50 overflow-hidden">
          <div className="p-3 bg-gray-50 border-b">
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm font-semibold text-gray-700">All Cities ({allCities.length})</span>
              <span className="text-xs text-green-600">94 Ethiopian Cities</span>
            </div>
            <input
              type="text"
              placeholder="🔍 Search city..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full px-3 py-2 border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
              autoFocus
            />
          </div>
          
          <div className="max-h-96 overflow-y-auto">
            {filteredCities.length === 0 ? (
              <div className="p-4 text-center text-gray-500">No cities found</div>
            ) : (
              filteredCities.map(city => (
                <a
                  key={city.id}
                  href={`/cities/seat?city=${city.id}&type=daily`}
                  onClick={(e) => {
                    e.preventDefault();
                    setIsOpen(false);
                    setSearchTerm('');
                    window.location.href = `/cities/seat?city=${city.id}&type=daily`;
                  }}
                  className={`w-full text-left px-4 py-3 hover:bg-gray-50 transition border-b last:border-0 flex items-center gap-3 cursor-pointer group ${
                    currentCityId === city.id ? 'bg-green-50' : ''
                  }`}
                >
                  <span className="text-2xl">{city.icon}</span>
                  <div className="flex-1">
                    <div className="font-medium text-gray-800 group-hover:text-green-600 transition">
                      {city.nameEn}
                    </div>
                    <div className="text-xs text-gray-500">{city.region}</div>
                  </div>
                  {currentCityId === city.id && (
                    <span className="text-green-600 text-sm">✓</span>
                  )}
                </a>
              ))
            )}
          </div>
          
          <div className="p-2 text-center text-xs text-gray-400 bg-gray-50 border-t">
            {allCities.length} Ethiopian cities • Join your city's VIP program
          </div>
        </div>
      )}
    </div>
  );
}
