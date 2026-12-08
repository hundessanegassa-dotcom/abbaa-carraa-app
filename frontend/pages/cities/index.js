// pages/cities/index.js - DYNAMIC CITY VIP LISTING PAGE (ADMIN-CREATED POOLS)
import Head from 'next/head';
import Link from 'next/link';
import { useState, useEffect } from 'react';
import { getCityData } from '../../lib/cityData';

export default function CitiesIndex() {
  const [searchTerm, setSearchTerm] = useState('');
  const [regionFilter, setRegionFilter] = useState('all');
  const [showAllCities, setShowAllCities] = useState(false);
  const [loading, setLoading] = useState(true);
  const [cityPools, setCityPools] = useState([]);

  useEffect(() => {
    fetchCityPools();
  }, []);

  const fetchCityPools = async () => {
    setLoading(true);
    try {
      const response = await fetch('/api/cities/config');
      if (!response.ok) throw new Error('Could not load City VIP configuration');
      const cityResult = await response.json();
      const configData = cityResult.configs || [];
      const poolsData = cityResult.pools || [];

      const combinedMap = new Map();

      if (configData && configData.length > 0) {
        configData.forEach(c => {
          const cityId = c.city_id || (c.city_name ? c.city_name.toLowerCase().replace(/\s+/g, '-') : 'city');
          const meta = getCityData(cityId);
          const poolType = c.pool_type || (c.daily_pool_enabled ? 'daily' : c.weekly_pool_enabled ? 'weekly' : 'monthly');
          combinedMap.set(cityId, {
            id: cityId,
            name: c.city_name || meta.name.split('|')[0].trim(),
            nameEn: meta.name.split('|')[1]?.trim() || cityId,
            region: c.region || meta.region || 'Ethiopia',
            icon: c.icon || meta.icon || '🏙️',
            population: meta.population || 'N/A',
            description: c.description || meta.description || 'Join City VIP and win big!',
            prize: `ETB ${Number(c[poolType + '_prize'] || c.prize_amount || 0).toLocaleString()}`,
            cashEquivalent: Number(c[poolType + '_cash_equivalent'] || c.cash_equivalent_value || c[poolType + '_prize'] || 0),
            entryFee: Number(c[poolType + '_entry'] || 0),
            totalSeats: Number(c[poolType + '_total_seats'] || c.total_seats || 0),
            winnerCount: Number(c[poolType + '_winner_count'] || 1),
            fulfillmentDate: c[poolType + '_fulfillment_date'] || c.prize_fulfillment_date || null,
            bannerUrl: c.banner_url || null,
            seatInventoryId: 'city_' + cityId + '_' + poolType,
            color: meta.color || 'from-gray-700 to-gray-900'
          });
        });
      }

      if (poolsData && poolsData.length > 0) {
        poolsData.forEach(p => {
          const cityId = p.city ? p.city.toLowerCase().replace(/\s+/g, '-') : 'city';
          if (!combinedMap.has(cityId)) {
            const meta = getCityData(cityId);
            combinedMap.set(cityId, {
              id: cityId,
              name: p.city || meta.name.split('|')[0].trim(),
              nameEn: meta.name.split('|')[1]?.trim() || cityId,
              region: meta.region || 'Ethiopia',
              icon: meta.icon || '🏙️',
              population: meta.population || 'N/A',
              description: p.description || meta.description || 'Join City VIP and win big!',
              prize: `ETB ${Number(p.cash_equivalent_value || p.target_amount || 0).toLocaleString()}`,
              cashEquivalent: Number(p.cash_equivalent_value || p.target_amount || 0),
              entryFee: Number(p.entry_fee || p.contribution_amount || 0),
              totalSeats: Number(p.total_seats || 0),
              winnerCount: Number(p.number_of_winners || 1),
              bannerUrl: p.banner_url || null,
              color: meta.color || 'from-gray-700 to-gray-900'
            });
          }
        });
      }

      // Fallback default cities if none created by admin yet
      if (combinedMap.size === 0) {
        const defaultCities = ['addis-ababa', 'dire-dawa', 'mekelle', 'adama', 'hawassa', 'gondar', 'bahir-dar', 'jimma'];
        defaultCities.forEach(cityId => {
          const meta = getCityData(cityId);
          combinedMap.set(cityId, {
            id: cityId,
            name: meta.name.split('|')[0].trim(),
            nameEn: meta.name.split('|')[1]?.trim() || cityId,
            region: meta.region || 'Ethiopia',
            icon: meta.icon || '🏙️',
            population: meta.population || 'N/A',
            description: meta.description || 'Join City VIP and win big!',
            prize: '10,000,000 ETB',
            color: meta.color || 'from-gray-700 to-gray-900'
          });
        });
      }

      const cities = await Promise.all(Array.from(combinedMap.values()).map(async city => {
        try {
          const response = await fetch('/api/pools/seats?kind=city&id=' + encodeURIComponent(city.seatInventoryId || ('city_' + city.id + '_daily')));
          const result = response.ok ? await response.json() : { seats: [] };
          return { ...city, seatInventory: result.seats || [] };
        } catch { return { ...city, seatInventory: [] }; }
      }));
      setCityPools(cities);
    } catch (e) {
      console.error('Error loading city pools:', e);
    } finally {
      setLoading(false);
    }
  };

  const regions = ['all', ...new Set(cityPools.map(city => city.region || 'Ethiopia'))];

  const filteredCities = cityPools.filter(city => {
    const matchesSearch = city.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
                          (city.nameEn || '').toLowerCase().includes(searchTerm.toLowerCase());
    const matchesRegion = regionFilter === 'all' || city.region === regionFilter;
    return matchesSearch && matchesRegion;
  });

  const displayedCities = showAllCities ? filteredCities : filteredCities.slice(0, 12);

  return (
    <>
      <Head>
        <title>City VIP Programs - Join Your City's Exclusive VIP | Abbaa Carraa</title>
        <meta name="description" content="Join your city's VIP program and win up to 10 Million Birr. Available in Ethiopian cities." />
      </Head>

      <div className="min-h-screen bg-gray-50">
        {/* Hero Section */}
        <div className="bg-gradient-to-r from-gray-800 to-gray-900 text-white py-16">
          <div className="container mx-auto px-4 text-center">
            <div className="inline-flex items-center gap-2 bg-white/20 backdrop-blur rounded-full px-4 py-2 mb-6">
              <span className="text-2xl">🏙️</span>
              <span className="text-sm font-semibold">City VIP Programs</span>
            </div>
            <h1 className="text-4xl md:text-6xl font-bold mb-4">
              Join Your City's <span className="text-yellow-400">Exclusive VIP</span>
            </h1>
            <p className="text-lg md:text-xl text-gray-300 max-w-2xl mx-auto">
              Win up to 10 Million Birr in your city's VIP program. Created by Admin across Ethiopian cities!
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-4">
              <a href="#cities" className="bg-green-600 hover:bg-green-700 px-6 py-3 rounded-full font-semibold transition flex items-center gap-2">
                Browse Cities <span>↓</span>
              </a>
              <Link href="/become-agent" className="bg-gray-700 hover:bg-gray-600 px-6 py-3 rounded-full font-semibold transition flex items-center gap-2">
                Become a City Agent 🤝
              </Link>
            </div>
          </div>
        </div>

        {/* Search and Filter Section */}
        <div className="container mx-auto px-4 py-8">
          <div className="bg-white rounded-2xl shadow-md p-6 mb-8">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Search Input */}
              <div className="relative">
                <input
                  type="text"
                  placeholder="🔍 Search city (Addis Ababa...)"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full border rounded-xl px-4 py-3 pl-10 focus:ring-2 focus:ring-green-500 outline-none"
                />
                <svg className="absolute left-3 top-3.5 w-5 h-5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                </svg>
              </div>

              {/* Region Filter */}
              <select
                value={regionFilter}
                onChange={(e) => setRegionFilter(e.target.value)}
                className="border rounded-xl px-4 py-3 focus:ring-2 focus:ring-green-500 outline-none bg-white"
              >
                {regions.map(region => (
                  <option key={region} value={region}>
                    {region === 'all' ? '📌 All Regions' : `📍 ${region} Region`}
                  </option>
                ))}
              </select>
            </div>

            {/* Results Count */}
            <div className="mt-4 text-sm text-gray-500">
              Found {filteredCities.length} {filteredCities.length === 1 ? 'city pool' : 'city pools'}
            </div>
          </div>

          {/* Cities Grid */}
          {loading ? (
            <div className="text-center py-16">
              <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-green-600 mx-auto"></div>
              <p className="mt-4 text-gray-500">Loading city pools...</p>
            </div>
          ) : (
            <div id="cities" className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5">
              {displayedCities.map((city) => (
                <Link key={city.id} href={`/cities/${city.id}`} className="group block h-full">
                  <article className="h-full overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm transition duration-300 hover:-translate-y-1 hover:border-blue-300 hover:shadow-xl">
                    <div className="relative h-36 overflow-hidden bg-gradient-to-br from-slate-800 via-blue-900 to-indigo-950">
                      {city.bannerUrl ? (
                        <img src={city.bannerUrl} alt={city.name + ' City VIP'} className="h-full w-full object-cover transition duration-500 group-hover:scale-105" loading="lazy" />
                      ) : (
                        <div className="flex h-full items-center justify-center text-6xl text-white/90">{city.icon}</div>
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-slate-950/70 via-transparent to-slate-950/10" />
                      <div className="absolute left-4 top-4 rounded-full border border-white/25 bg-slate-950/45 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-white backdrop-blur">{city.region}</div>
                      <div className="absolute bottom-3 left-4 right-4 flex items-end justify-between gap-2 text-white">
                        <div><h3 className="text-xl font-extrabold">{city.name}</h3><p className="text-xs text-white/80">{city.nameEn}</p></div>
                        <span className="rounded-full bg-white/15 px-2.5 py-1 text-[10px] font-semibold backdrop-blur">City VIP</span>
                      </div>
                    </div>
                    <div className="p-4">
                      <p className="min-h-10 text-xs leading-5 text-slate-500 line-clamp-2">{city.description}</p>
                      <div className="mt-4 grid grid-cols-2 gap-2">
                        <div className="rounded-xl bg-emerald-50 p-3">
                          <p className="text-[10px] font-bold uppercase tracking-wide text-emerald-800">Prize value</p>
                          <p className="mt-1 text-sm font-extrabold text-emerald-900">{city.prize}</p>
                        </div>
                        <div className="rounded-xl bg-blue-50 p-3">
                          <p className="text-[10px] font-bold uppercase tracking-wide text-blue-800">Entry fee</p>
                          <p className="mt-1 text-sm font-extrabold text-blue-900">{city.entryFee ? 'ETB ' + city.entryFee.toLocaleString() : 'Admin configured'}</p>
                        </div>
                      </div>
                      <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3 text-xs">
                        <span className="text-slate-500">Total seats</span>
                        <span className="font-bold text-slate-900">{city.totalSeats ? city.totalSeats.toLocaleString() : 'Set by Admin'}</span>
                      </div>
                      <div className="mt-4 flex items-center justify-between rounded-xl bg-slate-950 px-4 py-3 text-sm font-bold text-white transition group-hover:bg-blue-800">
                        <span>View city program</span><span aria-hidden="true">→</span>
                      </div>
                    </div>
                  </article>
                </Link>
              ))}
            </div>
          )}

          {/* No Results */}
          {!loading && filteredCities.length === 0 && (
            <div className="text-center py-16 bg-white rounded-2xl shadow-md">
              <div className="text-6xl mb-4">🔍</div>
              <h3 className="text-xl font-semibold text-gray-800 mb-2">No city pools found</h3>
              <p className="text-gray-500">Try a different search term or clear the filter</p>
              <button
                onClick={() => { setSearchTerm(''); setRegionFilter('all'); }}
                className="mt-4 text-green-600 hover:underline"
              >
                Clear filters
              </button>
            </div>
          )}

          {/* Show More / Show Less Button */}
          {!loading && filteredCities.length > 12 && (
            <div className="text-center mt-8">
              <button
                onClick={() => setShowAllCities(!showAllCities)}
                className="text-green-600 hover:text-green-700 font-medium text-sm flex items-center gap-1 mx-auto"
              >
                {showAllCities ? 'Show Less ↑' : `Show All ${filteredCities.length} Cities ↓`}
              </button>
            </div>
          )}
        </div>

        {/* Benefits Section */}
        <div className="bg-gray-100 py-16">
          <div className="container mx-auto px-4">
            <h2 className="text-3xl font-bold text-center mb-4">Why Join City VIP?</h2>
            <p className="text-center text-gray-600 mb-12">Exclusive benefits for city program participants</p>
            <div className="grid md:grid-cols-3 gap-8">
              <div className="bg-white rounded-2xl p-6 text-center shadow-md hover:shadow-lg transition">
                <div className="text-5xl mb-4">🏆</div>
                <h3 className="text-xl font-bold mb-2">Huge Prizes</h3>
                <p className="text-gray-600">Win up to 10 Million Birr in your city's VIP program</p>
              </div>
              <div className="bg-white rounded-2xl p-6 text-center shadow-md hover:shadow-lg transition">
                <div className="text-5xl mb-4">🎯</div>
                <h3 className="text-xl font-bold mb-2">5 Premium Tiers</h3>
                <p className="text-gray-600">Choose from Silver, Gold, Platinum, Diamond & Royal</p>
              </div>
              <div className="bg-white rounded-2xl p-6 text-center shadow-md hover:shadow-lg transition">
                <div className="text-5xl mb-4">💚</div>
                <h3 className="text-xl font-bold mb-2">Support Health</h3>
                <p className="text-gray-600">2% supports kidney & heart disease patients</p>
              </div>
            </div>
          </div>
        </div>

        {/* Unlisted City Support */}
        <div className="bg-yellow-50 border-y border-yellow-200 py-8">
          <div className="container mx-auto px-4 text-center">
            <p className="text-sm text-yellow-800">
              🆕 <span className="font-semibold">Don't see your city?</span> 
              {' '}You can still join! Visit <span className="font-mono bg-yellow-100 px-2 py-0.5 rounded">/cities/your-city-name</span>
              {' '}or <Link href="/contact" className="text-yellow-700 underline font-semibold">contact us</Link> to add your city.
            </p>
          </div>
        </div>

        {/* Become Agent CTA */}
        <div className="bg-gradient-to-r from-gray-800 to-gray-900 text-white py-16">
          <div className="container mx-auto px-4 text-center">
            <div className="max-w-2xl mx-auto">
              <div className="text-5xl mb-4">🤝</div>
              <h2 className="text-3xl font-bold mb-4">Become a City Agent</h2>
              <p className="text-gray-300 mb-6">
                Earn 10% commission on every successful contribution from customers you bring to your city's VIP program!
              </p>
              <Link
                href="/become-agent"
                className="inline-block bg-green-600 hover:bg-green-700 px-8 py-3 rounded-full font-semibold transition transform hover:scale-105 shadow-lg"
              >
                Apply as City Agent →
              </Link>
            </div>
          </div>
        </div>
      </div>

      <style jsx>{`
        .line-clamp-2 {
          display: -webkit-box;
          -webkit-line-clamp: 2;
          -webkit-box-orient: vertical;
          overflow: hidden;
        }
      `}</style>
    </>
  );
}
