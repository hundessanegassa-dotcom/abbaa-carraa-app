import { useState } from 'react';
import { supabase } from '../lib/supabase';
import toast from 'react-hot-toast';

export default function ShopImageUpload({ currentUrl, onUploaded }) {
  const [preview, setPreview] = useState(currentUrl || '');
  const [uploading, setUploading] = useState(false);

  const handleUpload = async event => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      toast.error('Choose a JPG, PNG, or WEBP image');
      event.target.value = '';
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error('Shop prize image must be 10 MB or smaller');
      event.target.value = '';
      return;
    }
    setUploading(true);
    try {
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError || !user) throw new Error('Sign in before uploading a shop picture');
      const extension = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
      const path = user.id + '/shops/prize-images/' + crypto.randomUUID() + '.' + extension;
      const { error } = await supabase.storage.from('shop-banners').upload(path, file, {
        cacheControl: '3600', upsert: false, contentType: file.type
      });
      if (error) throw error;
      const { data } = supabase.storage.from('shop-banners').getPublicUrl(path);
      if (!data?.publicUrl) throw new Error('The uploaded picture URL could not be created');
      setPreview(data.publicUrl);
      onUploaded?.(data.publicUrl);
      toast.success('Shop picture uploaded');
    } catch (error) {
      console.error('Shop picture upload failed:', error);
      toast.error(error.message || 'Shop picture upload failed');
    } finally {
      setUploading(false);
      event.target.value = '';
    }
  };

  return (
    <div className="space-y-2">
      <label className="block text-sm font-semibold text-gray-700">Shop prize / product picture *</label>
      {preview ? <img src={preview} alt="Shop prize preview" className="w-40 h-40 object-cover rounded-xl border" /> : (
        <div className="w-40 h-40 rounded-xl border-2 border-dashed border-gray-300 flex items-center justify-center text-center text-xs text-gray-500 p-3">Upload a clear picture of the prize or product</div>
      )}
      <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleUpload} disabled={uploading} className="block w-full text-sm" />
      <p className="text-xs text-gray-500">{uploading ? 'Uploading…' : 'JPG, PNG or WEBP • maximum 10 MB'}</p>
    </div>
  );
}
