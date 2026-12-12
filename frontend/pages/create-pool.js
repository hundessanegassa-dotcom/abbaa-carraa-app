// pages/create-pool.js - COMPLETE AND FIXED
import BackButton from '../components/BackButton';
import { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { useRouter } from 'next/router';
import toast from 'react-hot-toast';
import ImageUpload from '../components/ImageUpload';
import ThreeDBannerUpload from '../components/ThreeDBannerUpload';
import { calculateCommission, calculatePoolSeats } from '../lib/commission';

export async function getServerSideProps() {
  return { props: {} };
}

export default function CreatePool() {
  const router = useRouter();
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [commissionRates, setCommissionRates] = useState({ total: 20, creator: 0, platform: 20 });
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [formData, setFormData] = useState({
    prize_name: '',
    program_type: 'regular',
    description: '',
    target_amount: '',
    contribution_amount: '',
    category: 'vehicle',
    city_select: 'Addis Ababa',
    city: 'Addis Ababa',
    image_url: '',
    banner_url: '',
    cash_equivalent_value: '',
    prize_fulfillment_date: '',
    number_of_winners: '1',
    winner_prizes_text: '',
    winner_cash_values_text: '',
    prize_description: '',
    end_date: '',
    total_collection_target: '',
    bank_name: '',
    bank_account: '',
    bank_account_name: '',
    telebirr_account: '',
    partner_agreement_accepted: false
  });

  useEffect(() => {
    checkUser();
  }, []);

  async function checkUser() {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.user) {
        router.push('/login');
        return;
      }
      setUser(session.user);
      const response = await fetch('/api/pools/create', {
        headers: { Authorization: 'Bearer ' + session.access_token }
      });
      const access = await response.json();
      if (!response.ok || !access.canCreatePool) {
        toast.error(access.error || 'An approved partner role is required to create pools');
        router.push('/dashboard');
        return;
      }
      setProfile({ user_type: access.isAdmin ? 'admin' : (access.roles[0] || 'individual') });
      const commissionResponse = await fetch('/api/admin/commission-settings', {
        headers: { Authorization: 'Bearer ' + session.access_token },
        cache: 'no-store'
      });
      if (commissionResponse.ok) {
        const saved = await commissionResponse.json();
        if (saved.programs?.regular) setCommissionRates(saved.programs.regular);
      }
      setLoading(false);
    } catch (error) {
      console.error('Error checking pool creator access:', error);
      toast.error('Could not verify pool creator access');
      router.push('/dashboard');
    }
  }

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleCityChange = (e) => {
    const value = e.target.value;
    if (value === 'Other') {
      setFormData(prev => ({ ...prev, city_select: 'Other', city: '' }));
    } else {
      setFormData(prev => ({ ...prev, city_select: value, city: value }));
    }
  };

  const handleCustomCityChange = (e) => {
    setFormData(prev => ({ ...prev, city: e.target.value }));
  };

  const handleImageUpload = (url) => {
    setFormData(prev => ({ ...prev, image_url: url }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);

    if (!formData.prize_name) {
      toast.error('Please enter a prize name');
      setSubmitting(false);
      return;
    }
    
    if (!formData.image_url) {
      toast.error('Please upload a prize image');
      setSubmitting(false);
      return;
    }

    if (!formData.banner_url) {
      toast.error('Please upload a pool banner');
      setSubmitting(false);
      return;
    }
    if (!formData.prize_description.trim()) {
      toast.error('Please describe the exact prize');
      setSubmitting(false);
      return;
    }

    const targetAmount = parseFloat(formData.target_amount);
    const contributionAmount = parseFloat(formData.contribution_amount);
    const cashEquivalentValue = parseFloat(formData.cash_equivalent_value);
    
    if (isNaN(targetAmount) || targetAmount <= 0) {
      toast.error('Please enter a valid target amount');
      setSubmitting(false);
      return;
    }
    
    if (isNaN(contributionAmount) || contributionAmount <= 0) {
      toast.error('Please enter a valid entry fee');
      setSubmitting(false);
      return;
    }

    if (!Number.isFinite(cashEquivalentValue) || cashEquivalentValue <= 0) {
      toast.error('Enter the guaranteed cash-equivalent value');
      setSubmitting(false);
      return;
    }

    if (!formData.prize_fulfillment_date || new Date(formData.prize_fulfillment_date + 'T00:00:00') < new Date(new Date().toDateString())) {
      toast.error('Choose a prize fulfillment date that is today or later');
      setSubmitting(false);
      return;
    }

    if (profile?.user_type !== 'admin') {
      if (!Number.isFinite(Number(formData.total_collection_target)) || Number(formData.total_collection_target) < targetAmount) {
        toast.error('Enter a total collection target at least equal to the advertised prize value'); setSubmitting(false); return;
      }
      if (!formData.partner_agreement_accepted) { toast.error('Accept the Partner Pool Agreement before submitting'); setSubmitting(false); return; }
      if ((!formData.bank_name || !formData.bank_account || !formData.bank_account_name) && !formData.telebirr_account) { toast.error('Provide your bank payout details or Telebirr number'); setSubmitting(false); return; }
    }
    const finalCity = formData.city;
    if (!finalCity || finalCity.trim() === '') {
      toast.error('Please select or enter a city');
      setSubmitting(false);
      return;
    }

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error('Please sign in again');
      const response = await fetch('/api/pools/create', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + session.access_token
        },
        body: JSON.stringify({
          ...formData,
          number_of_winners: Number(formData.number_of_winners || 1),
          prize_structure: Number(formData.number_of_winners || 1) === 1
            ? [{
                prize_amount: Number(formData.target_amount),
                cash_equivalent_value: Number(formData.cash_equivalent_value),
                prize_description: formData.prize_description || formData.prize_name
              }]
            : formData.winner_prizes_text.split(',').map(value => Number(value.trim())).map((amount, index) => ({
                prize_amount: amount,
                cash_equivalent_value: Number(formData.winner_cash_values_text.split(',')[index]?.trim()),
                prize_description: formData.prize_description || formData.prize_name
              }))
        })
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || 'Failed to create pool');

      toast.success(`🎉 Pool created! Required collection: ETB ${Number(result.total_collection).toLocaleString()} • ${result.total_seats} seats`);
      setTimeout(() => router.push('/dashboard'), 1500);
    } catch (error) {
      console.error('Error creating pool:', error);
      toast.error(error.message || 'Failed to create pool');
      setSubmitting(false);
    }

  };

  const targetAmount = parseFloat(formData.target_amount) || 0;
  const isAdmin = profile?.user_type === 'admin';
  const commission = targetAmount > 0 ? calculateCommission(targetAmount, isAdmin, 'regular', profile?.user_type, commissionRates) : null;
  const seatPlan = targetAmount > 0 && parseFloat(formData.contribution_amount) > 0
    ? (isAdmin
      ? calculatePoolSeats(targetAmount, parseFloat(formData.contribution_amount), commissionRates.total)
      : (() => {
          const target = Number(formData.total_collection_target || 0);
          const seats = target > 0 ? Math.ceil(target / parseFloat(formData.contribution_amount)) : 0;
          const total = seats * parseFloat(formData.contribution_amount);
          return { seats, totalCollection: total, requiredCollection: target, overage: Math.max(0, total - target) };
        })())
    : { seats: 0, totalCollection: 0, requiredCollection: 0, overage: 0 };
  const totalCollection = seatPlan.totalCollection;
  const numberOfSeats = seatPlan.seats;

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-green-600"></div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 py-8">
      <div className="container mx-auto px-4 max-w-2xl">
        <div className="mb-4"><BackButton /></div>
        <div className="bg-white rounded-2xl shadow-xl overflow-hidden">
          <div className="bg-gradient-to-r from-green-600 to-teal-500 p-6 text-white">
            <h1 className="text-2xl font-bold">Create Prize Pool</h1>
            <p className="text-sm opacity-90 mt-1">
              Create a transparent prize pool. Referral earnings are allocated only on eligible, verified referrals.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="p-6 space-y-5">
            <ThreeDBannerUpload city="General" poolType="regular" existingBannerUrl={formData.banner_url} onBannerUploaded={url => setFormData(prev => ({ ...prev, banner_url: url }))} title="Regular Pool Banner" />
            <ImageUpload 
              onUpload={handleImageUpload} 
              currentImage={formData.image_url}
              folder="pools"
            />

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Pool Program *</label>
              <select name="program_type" value={formData.program_type} onChange={handleChange}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500">
                <option value="regular">Regular Pools</option>
                <option value="city_vip">City VIP</option>
                <option value="merkato_vip">Merkato VIP</option>
              </select>
              <p className="mt-1 text-xs text-gray-500">All creator-operated pools use the approved 5% Platform Fee, regardless of selected program.</p>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Prize/Product Name *
              </label>
              <input
                type="text"
                name="prize_name"
                value={formData.prize_name}
                onChange={handleChange}
                placeholder="e.g., Toyota V8 2024, Modern Villa, iPhone 15 Pro"
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500"
                required
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Description
              </label>
              <textarea
                name="description"
                value={formData.description}
                onChange={handleChange}
                rows="3"
                placeholder="Describe the prize in detail..."
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Prize description / exact product *</label>
              <input type="text" name="prize_description" value={formData.prize_description} onChange={handleChange} required placeholder="Product model, condition, specifications or cash prize details" className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500" />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Winner Gets (Target) *
                </label>
                <input
                  type="number"
                  name="target_amount"
                  value={formData.target_amount}
                  onChange={handleChange}
                  placeholder="e.g., 500000"
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500"
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Entry Fee (per seat) *
                </label>
                <input
                  type="number"
                  name="contribution_amount"
                  value={formData.contribution_amount}
                  onChange={handleChange}
                  placeholder="e.g., 100"
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500"
                  required
                />
                {numberOfSeats > 0 && (
                  <p className="text-xs text-gray-400 mt-1">
                    This pool will have ~{numberOfSeats.toLocaleString()} seats
                  </p>
                )}
              </div>
            </div>

            {profile?.user_type !== 'admin' && (
              <section className="rounded-xl border border-blue-200 bg-blue-50 p-4 space-y-3">
                <h3 className="font-bold text-blue-950">Partner pool collection and payout details</h3>
                <p className="text-sm text-blue-900">Enter the full collection target separately from the winner's prize. The Platform Fee is 5% of this target, and becomes due when verified base collections reach that same fee amount.</p>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Total collection target (ETB) *</label>
                  <input type="number" min={targetAmount} step="0.01" name="total_collection_target" value={formData.total_collection_target} onChange={handleChange} required className="w-full px-4 py-2 border border-gray-300 rounded-lg" placeholder="e.g. 1000000"/>
                  {Number(formData.total_collection_target)>0 && <p className="mt-1 text-xs text-blue-900">5% Platform Fee: ETB {(Number(formData.total_collection_target)*0.05).toLocaleString()} · fee trigger: ETB {(Number(formData.total_collection_target)*0.05).toLocaleString()} verified collections.</p>}
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <input name="bank_name" value={formData.bank_name} onChange={handleChange} placeholder="Bank name" className="w-full rounded-lg border px-3 py-2"/>
                  <input name="bank_account" value={formData.bank_account} onChange={handleChange} placeholder="Bank account number" className="w-full rounded-lg border px-3 py-2"/>
                  <input name="bank_account_name" value={formData.bank_account_name} onChange={handleChange} placeholder="Bank account holder name" className="w-full rounded-lg border px-3 py-2"/>
                  <input name="telebirr_account" value={formData.telebirr_account} onChange={handleChange} placeholder="Telebirr number (+251…)" className="w-full rounded-lg border px-3 py-2"/>
                </div>
                <label className="flex items-start gap-2 text-sm text-blue-950">
                  <input type="checkbox" checked={formData.partner_agreement_accepted} onChange={e=>setFormData(prev=>({...prev,partner_agreement_accepted:e.target.checked}))} className="mt-1"/>
                  <span>I accept the Partner Pool Agreement: my pool remains pending until Super Admin approval; the approved target and 5% Platform Fee are locked; I am responsible for paying the fee when verified collections reach the fee amount; participant funds go only to the payout account approved by Super Admin; and winner prize amounts will not be reduced by the Platform Fee.</span>
                </label>
              </section>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Category
                </label>
                <select
                  name="category"
                  value={formData.category}
                  onChange={handleChange}
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500"
                >
                  <option value="vehicle">🚗 Vehicle</option>
                  <option value="machinery">🏗️ Machinery</option>
                  <option value="electronics">📱 Electronics</option>
                  <option value="property">🏠 Property</option>
                  <option value="furniture">🛋️ Furniture</option>
                  <option value="other">🎁 Other</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  City *
                </label>
                <select
                  value={formData.city_select}
                  onChange={handleCityChange}
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500"
                >
                  <option value="Addis Ababa">Addis Ababa</option>
                  <option value="Adama">Adama</option>
                  <option value="Bahir Dar">Bahir Dar</option>
                  <option value="Dire Dawa">Dire Dawa</option>
                  <option value="Hawassa">Hawassa</option>
                  <option value="Mekelle">Mekelle</option>
                  <option value="Jimma">Jimma</option>
                  <option value="Gondar">Gondar</option>
                  <option value="Dessie">Dessie</option>
                  <option value="Harar">Harar</option>
                  <option value="Other">Other (type below)</option>
                </select>
                {formData.city_select === 'Other' && (
                  <input
                    type="text"
                    placeholder="Enter your city name"
                    value={formData.city}
                    onChange={handleCustomCityChange}
                    className="mt-2 w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500"
                    required
                  />
                )}
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Number of winners *</label>
              <input type="number" min="1" max="100" step="1" name="number_of_winners" value={formData.number_of_winners} onChange={handleChange} required className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500" />
              <p className="text-xs text-gray-500 mt-1">Winner count and each winner's prize amount are published and locked before participation opens.</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {Number(formData.number_of_winners) > 1 && (
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Prize amount for each winner (ETB) *</label>
                  <input type="text" name="winner_prizes_text" value={formData.winner_prizes_text} onChange={handleChange} placeholder="e.g. 50000, 30000, 20000" required className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500" />
                  <p className="text-xs text-gray-500 mt-1">Enter exactly one amount per winner. All amounts must add up to the total prize value above.</p>
                  <label className="block text-sm font-medium text-gray-700 mb-1 mt-3">Cash equivalent for each winner (ETB) *</label>
                  <input type="text" name="winner_cash_values_text" value={formData.winner_cash_values_text} onChange={handleChange} placeholder="e.g. 50000, 30000, 20000" required className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500" />
                  <p className="text-xs text-gray-500 mt-1">Enter the guaranteed cash alternative for each winner, in the same order as the prize amounts.</p>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Total guaranteed cash-equivalent amount across all winners (ETB) *</label>
                <input type="number" min="0.01" step="0.01" name="cash_equivalent_value" value={formData.cash_equivalent_value} onChange={handleChange} placeholder="Total cash alternative for all listed prizes" className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500" required />
                <p className="text-xs text-gray-500 mt-1">This total must equal the sum of the per-winner cash alternatives above. For one winner, enter that winner's full cash equivalent.</p>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Guaranteed fulfillment date *</label>
                <input type="date" name="prize_fulfillment_date" value={formData.prize_fulfillment_date} onChange={handleChange} min={new Date().toISOString().slice(0, 10)} className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500" required />
              </div>
            </div>
            <p className="text-xs text-gray-500">The winner chooses the advertised product or the cash equivalent. The published value and date are commitments and cannot be reduced after entries open.</p>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                End Date
              </label>
              <input
                type="datetime-local"
                name="end_date"
                value={formData.end_date}
                onChange={handleChange}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500"
                required
              />
            </div>

            {targetAmount > 0 && profile?.user_type !== 'admin' && (
              <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm">
                <h3 className="font-bold text-blue-950 mb-2">Partner Pool Fee Summary</h3>
                <p>Advertised winner prize: <strong>ETB {targetAmount.toLocaleString()}</strong></p>
                <p>Approved total collection target: <strong>ETB {Number(formData.total_collection_target||0).toLocaleString()}</strong></p>
                <p>Platform Fee (5% of target): <strong>ETB {(Number(formData.total_collection_target||0)*0.05).toLocaleString()}</strong></p>
                <p>Fee trigger: <strong>ETB {(Number(formData.total_collection_target||0)*0.05).toLocaleString()}</strong> verified base collections.</p>
                <p className="mt-2">Your application will be reviewed by Super Admin. Once approved, the pool becomes public. When the fee trigger is reached, new reservations pause until your payment is verified.</p>
              </div>
            )}
            {targetAmount > 0 && profile?.user_type === 'admin' && (
              <div className="bg-green-50 rounded-xl p-4">
                <h3 className="font-bold text-gray-800 mb-2">💰 Commission Breakdown</h3>
                <div className="space-y-1 text-sm">
                  <div className="flex justify-between">
                    <span>Winner gets:</span>
                    <span className="font-bold text-green-600">ETB {targetAmount.toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Gross commission ({commissionRates.total}%):</span>
                    <span className="font-bold text-yellow-600">ETB {commission?.grossCommission.toLocaleString() || '0'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Platform share ({commission?.platformRate}%):</span>
                    <span className="font-bold text-orange-600">ETB {commission?.platformCommission.toLocaleString() || '0'}</span>
                  </div>
                  <div className="border-t pt-2 mt-2">
                    <div className="flex justify-between">
                      <span className="font-semibold">Total to collect:</span>
                      <span className="font-bold text-purple-600">ETB {totalCollection.toLocaleString()}</span>
                    </div>
                  </div>
                </div>
                <p className="text-xs text-gray-500 mt-2">Winner receives the full advertised prize. No tax or charity deduction is included in this pool calculation. Eligible Agent referral earnings are separate and capped by the platform share available on each verified payment. Partner-operated pools instead pay the separate 5% Platform Fee.</p>
                <p className="text-xs text-gray-500 mt-1">Required pool collection: ETB {(commission?.totalCollection || 0).toLocaleString()} before seat-rounding; seat plan: ETB {totalCollection.toLocaleString()} ({seatPlan.overage.toLocaleString()} ETB rounding difference).</p>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full bg-gradient-to-r from-green-600 to-teal-600 text-white py-3 rounded-xl font-semibold hover:shadow-lg transition disabled:opacity-50"
            >
              {submitting ? 'Creating...' : '🚀 Create Prize Pool'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
