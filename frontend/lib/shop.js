// Public shop discovery helpers. All seat, ticket, and payment writes use authenticated server APIs.
import { supabase } from './supabase';

export const getShopByUsername = async username => {
  try {
    const { data, error } = await supabase
      .from('shops')
      .select('id,owner_id,shop_name,shop_username,description,prize_type,prize_value,prize_description,city,category,shop_image_url,banner_url,status,total_participants,total_winners,rating,offer_type,contribution_amount,total_seats,number_of_winners,cash_equivalent_value,prize_fulfillment_date,customer_commission_rate,platform_fee_amount,platform_fee_due,platform_fee_status,offers_paused,bank_name,bank_account,bank_account_name,telebirr_number,payment_instructions')
      .eq('shop_username', username)
      .eq('status', 'active')
      .single();
    if (error) throw error;
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error.message };
  }
};

export const shareShopLink = shopUsername => {
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || (typeof window !== 'undefined' ? window.location.origin : '');
  return `${baseUrl}/shops/${shopUsername}`;
};
