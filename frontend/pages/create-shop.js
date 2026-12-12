import { useState, useEffect } from 'react';
import { useRouter } from 'next/router';
import { supabase } from '../lib/supabase';
import ShopBannerUpload from '../components/ShopBannerUpload';
import ShopImageUpload from '../components/ShopImageUpload';
import toast from 'react-hot-toast';

const AGREEMENT_VERSION = '2026-12-05-v1';

export default function CreateShop() {
  const router = useRouter();
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(false);
  const [availableCities, setAvailableCities] = useState([]);
  const [merkatoConfigs, setMerkatoConfigs] = useState([]);
  const [agreementAccepted, setAgreementAccepted] = useState(false);
  const [formData, setFormData] = useState({
    shopName: '',
    shopUsername: '',
    description: '',
    prizeType: 'material',
    prizeValue: '',
    prizeDescription: '',
    contributionAmount: '',
    customerCommissionRate: '0',
    totalSeats: '',
    numberOfWinners: '1',
    cashEquivalentValue: '',
    prizeFulfillmentDate: '',
    offerType: 'regular',
    city: '',
    merkatoArea: '',
    category: '',
    shopImageUrl: '',
    bannerUrl: ''
  });

  useEffect(() => {
    getUser();
    fetch('/api/cities/config').then(response => response.ok ? response.json() : Promise.reject(new Error('City list unavailable')))
      .then(result => setAvailableCities(result.configs || [])).catch(error => console.warn('City list unavailable:', error));
    fetch('/api/merkato/pools').then(response => response.ok ? response.json() : Promise.reject(new Error('Merkato list unavailable')))
      .then(result => setMerkatoConfigs(result.configured || [])).catch(error => console.warn('Merkato list unavailable:', error));
  }, []);

  const getUser = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      router.push('/login');
      return;
    }
    setUser(user);
  };

  const handleChange = e => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async e => {
    e.preventDefault();
    if (!user) return;
    if (!agreementAccepted) {
      toast.error('Please read and accept the Shop Owner Agreement');
      return;
    }
    if (!formData.bannerUrl) {
      toast.error('Upload the shop banner before creating your shop');
      return;
    }
    if (!formData.shopImageUrl) {
      toast.error('Upload a picture of the shop prize or product before creating your shop');
      return;
    }
    const customerCommissionRate = Number(formData.customerCommissionRate || 0);
    if (!Number.isFinite(customerCommissionRate) || customerCommissionRate < 0 || (customerCommissionRate > 0 && customerCommissionRate < 1)) {
      toast.error('Choose 0% to disable customer commission, or a rate of at least 1%');
      return;
    }
    if (formData.offerType === 'city_vip' && !formData.city.trim()) {
      toast.error('Select the city for this City VIP offer');
      return;
    }
    if (formData.offerType === 'merkato_vip' && !formData.merkatoArea.trim()) {
      toast.error('Enter the Merkato area for this offer');
      return;
    }
    if (Number(formData.numberOfWinners) > 50 || Number(formData.numberOfWinners) > Number(formData.totalSeats)) {
      toast.error('Choose 1–50 winners, no more than the total seat count');
      return;
    }

    setLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error('Please sign in again');
      const response = await fetch('/api/shops/create', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + session.access_token
        },
        body: JSON.stringify({
          ...formData,
          acceptShopAgreement: agreementAccepted
        })
      });
      const result = await response.json();
      if (!response.ok || !result.success || !result.shop) {
        throw new Error(result.error || 'Failed to create shop');
      }
      toast.success('Shop application submitted. Your agreement acceptance was saved; the shop will be public only after Super Admin approval.');
      router.push('/shop/dashboard');
    } catch (error) {
      console.error('Shop creation failed:', error);
      toast.error(error.message || 'Failed to create shop');
    } finally {
      setLoading(false);
    }
  };

  const inputClass = 'w-full border rounded-lg px-4 py-2 focus:ring-2 focus:ring-green-500';
  const labelClass = 'block text-sm font-medium text-gray-700 mb-1';

  return (
    <div className="min-h-screen bg-gray-50 py-12">
      <div className="container mx-auto px-4 max-w-3xl">
        <div className="bg-white rounded-2xl shadow-xl p-8">
          <h1 className="text-2xl font-bold text-center mb-3">🏪 Open Your Shop</h1>
          <p className="text-center text-gray-500 mb-8">Create a seat-based prize offer for your customers. You control the offer price and customer-facing pricing strategy.</p>

          <form onSubmit={handleSubmit} className="space-y-5">
            <ShopBannerUpload currentUrl={formData.bannerUrl} onUploaded={url => setFormData(prev => ({ ...prev, bannerUrl: url }))} />
            <ShopImageUpload currentUrl={formData.shopImageUrl} onUploaded={url => setFormData(prev => ({ ...prev, shopImageUrl: url }))} />

            <div>
              <label className={labelClass}>Shop Name *</label>
              <input type="text" name="shopName" value={formData.shopName} onChange={handleChange} required className={inputClass} placeholder="My Shop Name" />
            </div>
            <div>
              <label className={labelClass}>Shop Username *</label>
              <div className="flex items-center">
                <span className="bg-gray-100 border border-r-0 rounded-l-lg px-3 py-2 text-gray-500">/shops/</span>
                <input type="text" name="shopUsername" value={formData.shopUsername} onChange={handleChange} required pattern="[A-Za-z0-9-]{3,30}" className="flex-1 border rounded-r-lg px-4 py-2 focus:ring-2 focus:ring-green-500" placeholder="myshop" />
              </div>
            </div>
            <div>
              <label className={labelClass}>Shop Description</label>
              <textarea name="description" value={formData.description} onChange={handleChange} rows="3" className={inputClass} placeholder="Describe your shop..." />
            </div>

            <div>
              <label className={labelClass}>Offer Type *</label>
              <select name="offerType" value={formData.offerType} onChange={handleChange} className={inputClass}>
                <option value="regular">Regular seat offer</option>
                <option value="city_vip">City VIP seat offer</option>
                <option value="merkato_vip">Merkato VIP seat offer</option>
              </select>
            </div>
            {formData.offerType === 'city_vip' && (
              <div>
                <label className={labelClass}>City *</label>
                <select name="city" value={formData.city} onChange={handleChange} required className={inputClass}>
                  <option value="">Select an admin-approved city</option>
                  {availableCities.map(city => <option key={city.city_id} value={city.city_name}>{city.city_name}</option>)}
                </select>
                {availableCities.length === 0 && <p className="text-xs text-amber-700 mt-1">No active cities are configured yet. Ask the Platform Admin to add a city first.</p>}
              </div>
            )}
            {formData.offerType === 'merkato_vip' && (
              <div>
                <label className={labelClass}>Admin-configured Merkato offer *</label>
                <select name="merkatoArea" value={formData.merkatoArea} onChange={e => {
                  const selected = merkatoConfigs.find(item => item.name === e.target.value);
                  setFormData(prev => ({
                    ...prev,
                    merkatoArea: e.target.value,
                    contributionAmount: selected ? String(selected.contribution_amount) : prev.contributionAmount,
                    totalSeats: selected ? String(selected.total_seats) : prev.totalSeats,
                    numberOfWinners: selected ? String(selected.winner_count || 1) : prev.numberOfWinners,
                    prizeValue: selected ? String(selected.prize_amount) : prev.prizeValue,
                    cashEquivalentValue: selected ? String(selected.cash_equivalent_value || selected.prize_amount) : prev.cashEquivalentValue,
                    prizeFulfillmentDate: selected ? (selected.prize_fulfillment_date || prev.prizeFulfillmentDate) : prev.prizeFulfillmentDate
                  }));
                }} required className={inputClass}>
                  <option value="">Select an active admin-configured Merkato offer</option>
                  {merkatoConfigs.map(item => <option key={item.id} value={item.name}>{item.name} — ETB {Number(item.contribution_amount).toLocaleString()} / seat • {item.total_seats} seats</option>)}
                </select>
                {merkatoConfigs.length === 0 && <p className="text-xs text-amber-700 mt-1">No active Merkato VIP offers are configured. Ask the Platform Admin to configure one first.</p>}
                <p className="text-xs text-gray-500 mt-1">Contribution, total seats, winner count and prize value are copied from the admin configuration.</p>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>Prize Type *</label>
                <select name="prizeType" value={formData.prizeType} onChange={handleChange} className={inputClass}>
                  <option value="cash">Cash</option>
                  <option value="material">Physical product</option>
                </select>
              </div>
              <div>
                <label className={labelClass}>Total Prize Value (ETB) *</label>
                <input type="number" min="0.01" step="0.01" name="prizeValue" value={formData.prizeValue} onChange={handleChange} required readOnly={formData.offerType === 'merkato_vip'} className={inputClass} placeholder="Total value shared equally among winners" />
              </div>
            </div>
            <div>
              <label className={labelClass}>Prize Description</label>
              <input type="text" name="prizeDescription" value={formData.prizeDescription} onChange={handleChange} className={inputClass} placeholder="Exact product, model, condition, or cash description" />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className={labelClass}>Contribution per Seat (ETB) *</label>
                <input type="number" min="0.01" step="0.01" name="contributionAmount" value={formData.contributionAmount} onChange={handleChange} required readOnly={formData.offerType === 'merkato_vip'} className={inputClass} />
              </div>
              <div>
                <label className={labelClass}>Your optional customer commission (%)</label>
                <input type="number" min="0" step="0.01" name="customerCommissionRate" value={formData.customerCommissionRate} onChange={handleChange} className={inputClass} />
                <p className="text-xs text-gray-500">Choose 0% for no extra commission, or 1% and above with no platform-set maximum. It is added to each seat's base contribution and paid to you; it never reduces the winner's advertised prize. Participants will see the rate and full seat price before paying. Your separate Platform Fee remains 5% of the approved base collection target.</p>
              </div>
              <div>
                <label className={labelClass}>Total Seats *</label>
                <input type="number" min="1" step="1" name="totalSeats" value={formData.totalSeats} onChange={handleChange} required readOnly={formData.offerType === 'merkato_vip'} className={inputClass} />
              </div>
              <div>
                <label className={labelClass}>Number of Winners *</label>
                <input type="number" min="1" step="1" name="numberOfWinners" max="50" value={formData.numberOfWinners} onChange={handleChange} required readOnly={formData.offerType === 'merkato_vip'} className={inputClass} />
                <p className="mt-1 text-xs text-gray-500">The total prize value is shared equally among the selected winners. Maximum 50 winners per shop draw.</p>
              </div>
            </div>
            <div>
              <label className={labelClass}>Category</label>
              <input type="text" name="category" value={formData.category} onChange={handleChange} className={inputClass} placeholder="Vehicles, electronics, furniture..." />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>Guaranteed Cash Equivalent (ETB) *</label>
                <input type="number" min="0.01" step="0.01" name="cashEquivalentValue" value={formData.cashEquivalentValue} onChange={handleChange} required className={inputClass} />
              </div>
              <div>
                <label className={labelClass}>Guaranteed Fulfillment Date *</label>
                <input type="date" name="prizeFulfillmentDate" value={formData.prizeFulfillmentDate} onChange={handleChange} min={new Date().toISOString().slice(0,10)} required className={inputClass} />
              </div>
            </div>
            <div className="rounded-xl bg-blue-50 p-4 text-sm text-blue-900">
              <p className="font-semibold mb-1">Independent shop platform fee</p>
              <p>The platform fee is 5% of the proposed collection target. The Super Admin reviews and approves the target and locks the exact fee before the shop is published. The full fee becomes payable when verified collections reach that locked fee amount. There is no separate ETB 100,000 threshold. Your optional customer-facing commission is separate and remains your choice.</p>
            </div>

            <div className="rounded-xl border border-gray-200 p-4 space-y-3">
              <h2 className="font-bold text-gray-900">Current Shop Owner Terms — Version {AGREEMENT_VERSION}</h2>
              <div className="max-h-48 overflow-y-auto rounded-lg bg-gray-50 p-3 text-sm text-gray-700 space-y-2">
                <p>1. You are responsible for accurate shop identity, product descriptions, prize value, contribution amount, seat count, winner count, and all information published in your offer.</p>
                <p>2. The offer's seat count, contribution amount, prize details, number of winners, cash-equivalent value, and fulfillment date are locked once participation begins. Material changes require the offer to be closed and a new offer to be published.</p>
                <p>3. The winner receives the full advertised product or published cash-equivalent prize on the stated fulfillment date. Your optional customer commission is added to each participant's base seat contribution, is disclosed before payment, and is not deducted from the winner's prize.</p>
                <p>4. You may set 0% customer commission or choose 1% and above without a platform-set maximum. The percentage and full ETB seat price must be shown to participants before payment. This customer commission is separate from the Platform Fee: 5% of the Super Admin-approved base collection target, payable when verified base collections reach that same fee amount.</p>
                <p>5. You must provide genuine products, honor winner selection and delivery obligations, cooperate with payment verification and disputes, and not manipulate seats, payments, or draw outcomes.</p>
                <p>6. PrizeHub may suspend an offer for unpaid platform fees, suspected fraud, unsafe or unlawful offers, or failure to fulfill published commitments. Applicable law and dispute rights remain in force.</p>
                <p className="font-semibold">These are the current Shop Owner Terms for platform operations. They remain subject to review by qualified Ethiopian legal counsel and do not limit any mandatory rights under Ethiopian law.</p>
              </div>
              <label className="flex items-start gap-3 text-sm text-gray-800">
                <input type="checkbox" checked={agreementAccepted} onChange={e => setAgreementAccepted(e.target.checked)} required className="mt-1" />
                <span>I have read and accept the Shop Owner Agreement, including the 5% platform fee and prize fulfillment commitments.</span>
              </label>
            </div>

            <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Submitting does not publish the shop. A Super Admin must approve the offer and lock the 5% platform fee before it becomes visible or accepts participants.</p>
            <button type="submit" disabled={loading || !agreementAccepted || !formData.bannerUrl || !formData.shopImageUrl} className="w-full bg-gradient-to-r from-green-600 to-teal-600 text-white py-3 rounded-xl font-semibold hover:shadow-lg transition disabled:opacity-50">
              {loading ? 'Submitting...' : '🚀 Accept Agreement & Submit for Approval'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
