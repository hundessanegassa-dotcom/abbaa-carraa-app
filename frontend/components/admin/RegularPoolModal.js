// components/admin/RegularPoolModal.js - Unified Regular Pool Modal (Create, Edit, Delete)
import { useState, useEffect } from 'react';
import { supabase } from '../../lib/supabase';
import toast from 'react-hot-toast';
import ThreeDBannerUpload from '../ThreeDBannerUpload';

export default function RegularPoolModal({ isOpen, onClose, onSuccess, mode, poolData, userId }) {
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [formData, setFormData] = useState({
    prize_name: '',
    prize_description: '',
    description: '',
    cash_equivalent_value: '',
    prize_fulfillment_date: '',
    number_of_winners: 1,
    banner_url: '',
    target_amount: '',
    entry_fee: '10',
    ticket_price: '5',
    start_date: new Date().toISOString().slice(0, 16),
    end_date: '',
    image_url: '',
    is_featured: true,
    category: 'other',
    status: 'active'
  });
  const [deleteConfirm, setDeleteConfirm] = useState('');

  useEffect(() => {
    if (isOpen && mode === 'edit' && poolData) {
      setFormData({
        id: poolData.id,
        prize_name: poolData.prize_name || '',
        prize_description: poolData.prize_description || '',
        description: poolData.description || '',
        cash_equivalent_value: poolData.cash_equivalent_value || '',
        prize_fulfillment_date: poolData.prize_fulfillment_date || '',
        number_of_winners: poolData.number_of_winners || 1,
        banner_url: poolData.banner_url || '',
        target_amount: poolData.target_amount || '',
        entry_fee: poolData.entry_fee || '10',
        ticket_price: poolData.ticket_price || '5',
        start_date: poolData.start_date ? new Date(poolData.start_date).toISOString().slice(0, 16) : new Date().toISOString().slice(0, 16),
        end_date: poolData.end_date ? new Date(poolData.end_date).toISOString().slice(0, 16) : '',
        image_url: poolData.image_url || '',
        is_featured: poolData.is_featured !== undefined ? poolData.is_featured : true,
        category: poolData.category || 'other',
        status: poolData.status || 'active'
      });
    } else if (isOpen && mode === 'create') {
      setFormData({
        prize_name: '',
        prize_description: '',
        description: '',
        cash_equivalent_value: '',
        prize_fulfillment_date: '',
        number_of_winners: 1,
        banner_url: '',
        target_amount: '',
        entry_fee: '10',
        ticket_price: '5',
        start_date: new Date().toISOString().slice(0, 16),
        end_date: '',
        image_url: '',
        is_featured: true,
        category: 'other',
        status: 'active'
      });
    }
    setDeleteConfirm('');
  }, [isOpen, mode, poolData]);

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value
    }));
  };

  const handleImageUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) { toast.error('Please upload an image file'); return; }
    if (file.size > 5 * 1024 * 1024) { toast.error('Image must be less than 5MB'); return; }

    setUploading(true);
    const fileExt = file.name.split('.').pop();
    const fileName = `pool-${Date.now()}.${fileExt}`;
    const filePath = `pools/${fileName}`;

    const { error } = await supabase.storage.from('pool-images').upload(filePath, file);
    if (error) { toast.error('Upload failed.'); setUploading(false); return; }

    const { data: { publicUrl } } = supabase.storage.from('pool-images').getPublicUrl(filePath);
    setFormData(prev => ({ ...prev, image_url: publicUrl }));
    setUploading(false);
    toast.success('Image uploaded');
  };

  const handleSubmit = async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token) { toast.error('Please sign in again'); return; }
    if (mode === 'delete') {
      if (deleteConfirm !== 'DELETE') { toast.error('Please type "DELETE" to confirm'); return; }
      setLoading(true);
      try {
        const response = await fetch('/api/pools/update', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
          body: JSON.stringify({ poolId: formData.id })
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Pool deletion failed');
        toast.success('Pool deleted');
        onSuccess(); onClose();
      } catch (error) { toast.error(error.message || 'Failed to delete pool'); }
      finally { setLoading(false); }
      return;
    }

    if (!formData.prize_name || !formData.target_amount || !formData.end_date) {
      toast.error('Please fill the prize name, value and end date');
      return;
    }
    if (mode === 'create' && (!formData.prize_description || !formData.banner_url || !formData.prize_fulfillment_date)) {
      toast.error('Add the exact prize description, banner and fulfillment date');
      return;
    }

    setLoading(true);
    try {
      const payload = {
        prize_name: formData.prize_name,
        description: formData.description,
        target_amount: Number(formData.target_amount),
        entry_fee: Number(formData.entry_fee || 10),
        contribution_amount: Number(formData.entry_fee || 10),
        end_date: String(formData.end_date).slice(0,10),
        image_url: formData.image_url,
        banner_url: formData.banner_url,
        category: formData.category || 'other',
        status: formData.status || 'active'
      };
      if (formData.prize_description) payload.prize_description = formData.prize_description;
      if (formData.cash_equivalent_value) payload.cash_equivalent_value = Number(formData.cash_equivalent_value);
      if (formData.prize_fulfillment_date) payload.prize_fulfillment_date = formData.prize_fulfillment_date;
      if (formData.number_of_winners) payload.number_of_winners = Number(formData.number_of_winners);

      let poolId = formData.id;
      if (mode === 'create') {
        const response = await fetch('/api/pools/create', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
          body: JSON.stringify({
            ...payload,
            prize_description: formData.prize_description,
            cash_equivalent_value: Number(formData.cash_equivalent_value || formData.target_amount),
            prize_fulfillment_date: formData.prize_fulfillment_date,
            number_of_winners: Number(formData.number_of_winners || 1),
            banner_url: formData.banner_url,
            image_url: formData.image_url,
            city: formData.city || ''
          })
        });
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.error || 'Pool creation failed');
        poolId = result.pool.id;
      } else {
        const response = await fetch('/api/pools/update', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
          body: JSON.stringify({ poolId, ...payload })
        });
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.error || 'Pool update failed');
      }

      const featureResponse = await fetch('/api/pools/feature', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
        body: JSON.stringify({ poolId, featured: Boolean(formData.is_featured), featureNote: 'Managed by pool creator or Platform Admin' })
      });
      if (!featureResponse.ok) {
        const featureError = await featureResponse.json();
        throw new Error(featureError.error || 'Pool saved but feature placement update failed');
      }
      toast.success(mode === 'create' ? 'Pool created successfully' : 'Pool updated successfully');
      onSuccess(); onClose();
    } catch (error) {
      console.error('Pool form save failed:', error);
      toast.error(error.message || 'Failed to save pool');
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  const categories = [
    { value: 'vehicle', label: '🚗 Vehicles' },
    { value: 'machinery', label: '🏭 Machinery' },
    { value: 'electronics', label: '💻 Electronics' },
    { value: 'property', label: '🏠 Property' },
    { value: 'furniture', label: '🛋️ Furniture' },
    { value: 'cash', label: '💰 Cash Prize' },
    { value: 'other', label: '🎁 Other' }
  ];

  const totalCommission = parseFloat(formData.target_amount || 0) * 0.20;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 overflow-y-auto" onClick={onClose}>
      <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="sticky top-0 bg-white border-b p-5 flex justify-between items-center">
          <h2 className="text-xl font-bold flex items-center gap-2">
            <span>🎯</span> {mode === 'create' ? '➕ Create Regular Pool' : mode === 'edit' ? '✏️ Edit Regular Pool' : '🗑️ Delete Regular Pool'}
          </h2>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-700 text-2xl">×</button>
        </div>
        <div className="p-6">
          {mode === 'delete' ? (
            <div className="space-y-4">
              <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-center">
                <div className="text-5xl mb-3">⚠️</div>
                <p className="text-lg font-bold text-red-800">Delete Pool</p>
                <p className="text-sm text-red-600 mt-2">Are you sure you want to delete <strong>{formData.prize_name}</strong>?</p>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Type <strong>"DELETE"</strong> to confirm</label>
                <input type="text" value={deleteConfirm} onChange={(e) => setDeleteConfirm(e.target.value)} placeholder="DELETE" className="w-full border rounded-lg px-4 py-2 focus:ring-2 focus:ring-red-500 text-center font-bold" />
              </div>
              <div className="flex gap-3">
                <button onClick={onClose} className="flex-1 bg-gray-200 hover:bg-gray-300 text-gray-700 py-2 rounded-lg font-semibold">Cancel</button>
                <button onClick={handleSubmit} disabled={loading} className="flex-1 bg-red-600 hover:bg-red-700 text-white py-2 rounded-lg font-semibold">Delete</button>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Prize Name *</label>
                <input type="text" name="prize_name" value={formData.prize_name} onChange={handleChange} placeholder="e.g., iPhone 15 Pro Max" className="w-full border rounded-lg px-4 py-2 focus:ring-2 focus:ring-red-500" />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Exact prize description *</label>
                <input type="text" name="prize_description" value={formData.prize_description} onChange={handleChange} placeholder="Exact product model, condition and specifications" className="w-full border rounded-lg px-4 py-2" />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Description</label>
                <textarea name="description" value={formData.description} onChange={handleChange} rows="3" placeholder="Describe the prize and pool rules..." className="w-full border rounded-lg px-4 py-2 focus:ring-2 focus:ring-red-500" />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Category</label>
                <select name="category" value={formData.category} onChange={handleChange} className="w-full border rounded-lg px-4 py-2 focus:ring-2 focus:ring-red-500">
                  {categories.map(cat => (<option key={cat.value} value={cat.value}>{cat.label}</option>))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Target Amount (ETB) *</label>
                  <input type="number" name="target_amount" value={formData.target_amount} onChange={handleChange} placeholder="10000" className="w-full border rounded-lg px-4 py-2 focus:ring-2 focus:ring-red-500" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Entry Fee (ETB)</label>
                  <input type="number" name="entry_fee" value={formData.entry_fee} onChange={handleChange} placeholder="10" className="w-full border rounded-lg px-4 py-2 focus:ring-2 focus:ring-red-500" />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-4">
                <div><label className="block text-sm font-medium text-gray-700 mb-1">Cash equivalent (ETB)</label><input type="number" name="cash_equivalent_value" value={formData.cash_equivalent_value} onChange={handleChange} className="w-full border rounded-lg px-4 py-2" placeholder="Defaults to prize value"/></div>
                <div><label className="block text-sm font-medium text-gray-700 mb-1">Fulfillment date</label><input type="date" name="prize_fulfillment_date" value={formData.prize_fulfillment_date} onChange={handleChange} min={new Date().toISOString().slice(0,10)} className="w-full border rounded-lg px-4 py-2"/></div>
                <div><label className="block text-sm font-medium text-gray-700 mb-1">Number of winners</label><input type="number" min="1" max="100" name="number_of_winners" value={formData.number_of_winners} onChange={handleChange} className="w-full border rounded-lg px-4 py-2"/></div>
              </div>
              <div className="border rounded-lg p-3"><label className="block text-sm font-medium text-gray-700 mb-2">Pool banner *</label><ThreeDBannerUpload city={formData.city || 'national'} poolType="regular" existingBannerUrl={formData.banner_url} onBannerUploaded={url=>setFormData(prev=>({...prev,banner_url:url}))}/></div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Start Date</label>
                  <input type="datetime-local" name="start_date" value={formData.start_date} onChange={handleChange} className="w-full border rounded-lg px-4 py-2 focus:ring-2 focus:ring-red-500" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">End Date *</label>
                  <input type="datetime-local" name="end_date" value={formData.end_date} onChange={handleChange} className="w-full border rounded-lg px-4 py-2 focus:ring-2 focus:ring-red-500" />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Pool Image</label>
                <input type="file" accept="image/*" onChange={handleImageUpload} disabled={uploading} className="w-full border rounded-lg px-4 py-2" />
                {uploading && <p className="text-sm text-gray-500 mt-1">Uploading...</p>}
                {formData.image_url && <div className="mt-2"><img src={formData.image_url} alt="Preview" className="w-32 h-32 object-cover rounded-lg border" /></div>}
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="flex items-center gap-3">
                  <input type="checkbox" name="is_featured" checked={formData.is_featured} onChange={handleChange} className="w-5 h-5 text-red-600 rounded focus:ring-red-500" />
                  <label className="text-sm font-medium text-gray-700">⭐ Feature on homepage</label>
                </div>
                {mode === 'edit' && (
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Status</label>
                    <select name="status" value={formData.status} onChange={handleChange} className="w-full border rounded-lg px-4 py-2 focus:ring-2 focus:ring-red-500">
                      <option value="active">🟢 Active</option>
                      <option value="paused">🟡 Paused</option>
                      <option value="completed">🔴 Completed</option>
                    </select>
                  </div>
                )}
              </div>
              <div className="bg-gradient-to-r from-yellow-50 to-orange-50 border border-yellow-200 rounded-xl p-4">
                <p className="font-semibold text-yellow-800 mb-1">Pool financial terms</p>
                <p className="text-sm text-yellow-700">20% gross commission is added on top of the winner prize; charity receives 2% of that commission. Eligible agent referral shares are allocated only after verified contributions.</p>
              </div>
              <div className="flex gap-3">
                <button onClick={onClose} className="flex-1 bg-gray-200 hover:bg-gray-300 text-gray-700 py-2 rounded-lg font-semibold">Cancel</button>
                <button onClick={handleSubmit} disabled={loading || uploading} className="flex-1 bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-700 hover:to-rose-700 text-white py-2 rounded-lg font-semibold">
                  {loading ? 'Creating...' : (mode === 'create' ? '✨ Create Pool' : '💾 Save Changes')}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
