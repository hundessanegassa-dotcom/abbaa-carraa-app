import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import Link from 'next/link';

export default function PoolRecommendations() {
  const [recommendations, setRecommendations] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const response = await fetch('/api/pools/recommendations', {
          headers: session?.access_token ? { Authorization: 'Bearer ' + session.access_token } : {}
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Could not load recommendations');
        if (active) setRecommendations(result.recommendations || []);
      } catch (error) {
        console.error('Pool recommendations unavailable:', error);
        if (active) setRecommendations([]);
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => { active = false; };
  }, []);

  if (loading || recommendations.length === 0) return null;

  return (
    <div className="mb-8">
      <div className="flex items-center mb-2">
        <span className="text-2xl mr-2">✨</span>
        <h2 className="text-xl font-bold text-gray-800">Recommended pools</h2>
      </div>
      <p className="text-xs text-gray-500 mb-4">Ranked using verified participation, collection progress, recency, admin featuring, and (when signed in) your previously joined categories. This is a transparent scoring system, not an AI prediction.</p>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {recommendations.map(pool => (
          <Link key={pool.id} href={`/pools/${pool.id}`}>
            <div className="bg-white rounded-lg shadow p-4 hover:shadow-md transition cursor-pointer border-l-4 border-green-500">
              <h3 className="font-bold text-green-700">{pool.prize_name || pool.name}</h3>
              <p className="text-xs text-gray-500 mt-1">{pool.recommendation_reason}</p>
              <div className="mt-3 flex justify-between text-sm">
                <span>ETB {Number(pool.contribution_amount || pool.entry_fee || 0).toLocaleString()} / seat</span>
                <span className="text-green-700">{pool.progress_percent}% funded</span>
              </div>
              <div className="mt-2 h-1.5 rounded-full bg-gray-100 overflow-hidden">
                <div className="h-full bg-green-600" style={{ width: pool.progress_percent + '%' }} />
              </div>
              <p className="mt-2 text-[11px] text-gray-500">{pool.verified_participants} verified participant entries</p>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
