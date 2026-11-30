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
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [formData, setFormData] = useState({
    prize_name: '',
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
    end_date: ''
  });

  useEffect(() => {
    checkUser();
  }, []);

  async function checkUser() {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        router.push('/login');
        return;
      }
      setUser(user);

      const { data: profile } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', user.id)
        .maybeSingle();
      setProfile(profile);

      const canCreatePool = ['agent', 'vendor', 'organization', 'admin'].includes(profile?.user_type);
      
      if (!canCreatePool) {
        toast.error('Only Agents, Vendors, Organizations, and Admins can create pools');
        router.push('/dashboard');
        return;
      }

      if (!profile?.agreement_accepted) {
        toast.error('Please accept the agreement first');
        router.push('/register');
        return;
      }

      setLoading(false);
    } catch (error) {
      console.error('Error checking user:', error);
      toast.error('Failed to load user data');
      setLoading(false);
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
      toast.error('Please upload an image');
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

    const finalCity = formData.city;
    if (!finalCity || finalCity.trim() === '') {
      toast.error('Please select or enter a city');
      setSubmitting(false);
      return;
    }

    const isAdmin = profile?.user_type === 'admin';
    const commission = calculateCommission(targetAmount, isAdmin, 'regular', profile?.user_type);
    const seatPlan = calculatePoolSeats(targetAmount, contributionAmount);
    const totalCollection = seatPlan.totalCollection;
    const numberOfSeats = seatPlan.seats;

    const poolData = {
      name: formData.prize_name,
      prize_name: formData.prize_name,
      description: formData.description,
      target_amount: targetAmount,
      required_collection: commission.totalCollection,
      gross_commission_amount: commission.grossCommission,
      charity_amount: commission.charityContribution,
      cash_equivalent_value: cashEquivalentValue,
      prize_fulfillment_date: formData.prize_fulfillment_date,
      contribution_amount: contributionAmount,
      entry_fee: contributionAmount,
      total_seats: numberOfSeats,
      current_amount: 0,
      category: formData.category,
      image_url: formData.image_url,
      banner_url: formData.banner_url,
      end_date: formData.end_date,
      status: 'active',
      created_by: user.id,
      admin_commission_rate: 20,
      created_at: new Date().toISOString()
    };

    try {
      const { data, error } = await supabase
        .from('pools')
        .insert(poolData)
        .select()
        .single();

      if (error) {
        console.error('Pool creation error:', error);
        toast.error(error.message || 'Failed to create pool');
        setSubmitting(false);
        return;
      }

      toast.success(`🎉 Pool created successfully! Total to collect: ETB ${totalCollection.toLocaleString()}`);
      
      setTimeout(() => {
        router.push('/dashboard');
      }, 1500);
    } catch (error) {
      console.error('Error creating pool:', error);
      toast.error('Failed to create pool');
      setSubmitting(false);
    }
  };

  const targetAmount = parseFloat(formData.target_amount) || 0;
  const isAdmin = profile?.user_type === 'admin';
  const commission = targetAmount > 0 ? calculateCommission(targetAmount, isAdmin, 'regular', profile?.user_type) : null;
  const seatPlan = targetAmount > 0 && parseFloat(formData.contribution_amount) > 0
    ? calculatePoolSeats(targetAmount, parseFloat(formData.contribution_amount))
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

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Guaranteed cash equivalent (ETB) *</label>
                <input type="number" min="0.01" step="0.01" name="cash_equivalent_value" value={formData.cash_equivalent_value} onChange={handleChange} placeholder="Cash amount payable instead of the product" className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500" required />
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

            {targetAmount > 0 && (
              <div className="bg-green-50 rounded-xl p-4">
                <h3 className="font-bold text-gray-800 mb-2">💰 Commission Breakdown</h3>
                <div className="space-y-1 text-sm">
                  <div className="flex justify-between">
                    <span>Winner gets:</span>
                    <span className="font-bold text-green-600">ETB {targetAmount.toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Gross commission (20%):</span>
                    <span className="font-bold text-yellow-600">ETB {commission?.grossCommission.toLocaleString() || '0'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Charity (2% of commission):</span>
                    <span className="font-bold text-blue-600">ETB {commission?.charityContribution.toLocaleString() || '0'}</span>
                  </div>
                  <div className="border-t pt-2 mt-2">
                    <div className="flex justify-between">
                      <span className="font-semibold">Total to collect:</span>
                      <span className="font-bold text-purple-600">ETB {totalCollection.toLocaleString()}</span>
                    </div>
                  </div>
                </div>
                <p className="text-xs text-gray-500 mt-2">Winner receives the full advertised prize. Charity is funded from commission, not the winner's prize. Eligible referral earnings are calculated separately from verified contributions.</p>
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
