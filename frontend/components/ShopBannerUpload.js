import { useState } from 'react';
import { supabase } from '../lib/supabase';
import toast from 'react-hot-toast';

export default function ShopBannerUpload({ onUploaded, currentUrl }) {
  const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState(currentUrl || '');

  const handleUpload = async event => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      toast.error('Choose a JPG, PNG, or WEBP image');
      event.target.value = '';
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error('Banner must be 5 MB or smaller');
      event.target.value = '';
      return;
    }
    setUploading(true);
    try {
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError || !user) throw new Error('Sign in before uploading a banner');
      const extension = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
      const path = user.id + '/' + crypto.randomUUID() + '.' + extension;
      const { error } = await supabase.storage.from('shop-banners').upload(path, file, {
        cacheControl: '3600', upsert: false, contentType: file.type
      });
      if (error) throw error;
      const { data } = supabase.storage.from('shop-banners').getPublicUrl(path);
      if (!data?.publicUrl) throw new Error('The uploaded banner URL could not be created');
      const check = await fetch(data.publicUrl, { method: 'HEAD', cache: 'no-store' });
      if (!check.ok) throw new Error('The banner uploaded but could not be verified. Please retry.');
      setPreview(data.publicUrl);
      onUploaded?.(data.publicUrl);
      toast.success('Shop banner uploaded');
    } catch (error) {
      console.error('Shop banner upload failed:', error);
      toast.error(error.message || 'Banner upload failed');
    } finally {
      setUploading(false);
      event.target.value = '';
    }
  };

  return (
    <div className="space-y-2">
      <label className="block text-sm font-semibold text-gray-700">Shop offer banner *</label>
      {preview ? <img src={preview} alt="Shop banner preview" className="w-full aspect-[16/5] object-cover rounded-xl border" /> : (
        <div className="w-full aspect-[16/5] rounded-xl border-2 border-dashed border-gray-300 flex items-center justify-center text-sm text-gray-500">Upload a wide banner image</div>
      )}
      <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleUpload} disabled={uploading} className="block w-full text-sm" />
      <p className="text-xs text-gray-500">{uploading ? 'Uploading…' : 'JPG, PNG or WEBP • maximum 5 MB'}</p>
    </div>
  );
}
