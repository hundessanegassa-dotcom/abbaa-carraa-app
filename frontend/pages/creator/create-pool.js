// pages/creator/create-pool.js
import { useState, useEffect } from 'react';
import { supabase } from '../../lib/supabase';
import { useRouter } from 'next/router';
import Head from 'next/head';
import toast from 'react-hot-toast';
import DashboardLayout from '../../components/DashboardLayout';
import LoadingSpinner from '../../components/LoadingSpinner';
import NoSSR from '../../components/NoSSR';

export default function CreatePool() {
    const router = useRouter();
    const [language, setLanguage] = useState('am');
    const [user, setUser] = useState(null);
    const [profile, setProfile] = useState(null);
    const [creator, setCreator] = useState(null);
    const [commissionRates, setCommissionRates] = useState({ total: 20, creator: 10, platform: 10 });
    const [loading, setLoading] = useState(true);
    const [submitting, setSubmitting] = useState(false);
    const [formData, setFormData] = useState({
        prize_name: '',
        description: '',
        target_amount: '',
        entry_fee: '',
        start_date: '',
        end_date: '',
        draw_date: '',
        category: 'general',
        prize_image: null,
        image_preview: null,
        custom_bank_name: '',
        custom_bank_account: '',
        custom_telebirr_number: '',
        terms_accepted: false
    });

    useEffect(() => {
        const savedLang = localStorage.getItem('appLanguage');
        if (savedLang === 'am' || savedLang === 'en') {
            setLanguage(savedLang);
        }
        checkUser();
    }, []);

    const toggleLanguage = () => {
        const newLang = 'am';
        setLanguage(newLang);
        localStorage.setItem('appLanguage', newLang);
    };

    const checkUser = async () => {
        setLoading(true);
        try {
            const { data: { user } } = await supabase.auth.getUser();
            if (!user) {
                router.push('/login');
                return;
            }
            setUser(user);
            const { data: { session } } = await supabase.auth.getSession();
            if (session?.access_token) {
                const accessResponse = await fetch('/api/pools/create', {
                    headers: { Authorization: 'Bearer ' + session.access_token }
                });
                if (accessResponse.ok) {
                    const access = await accessResponse.json();
                    if (access.commissionRates) setCommissionRates(access.commissionRates);
                }
            }

            // Check if user is a creator
            const { data: creatorData, error: creatorError } = await supabase
                .from('pool_creators')
                .select('*')
                .eq('user_id', user.id)
                .maybeSingle();

            if (creatorError) {
                console.error('Error checking creator:', creatorError);
            }

            if (!creatorData) {
                toast.error('Please register as a creator first');
                router.push('/creator/apply');
                return;
            }
            if (!['approved', 'verified'].includes(String(creatorData.verification_status || '').toLowerCase())) {
                toast.error('Your creator account must be approved before creating a pool');
                router.push('/creator/pending');
                return;
            }

            setCreator(creatorData);

            const { data: profileData } = await supabase
                .from('profiles')
                .select('*')
                .eq('id', user.id)
                .maybeSingle();
            setProfile(profileData);

        } catch (error) {
            console.error('Error checking user:', error);
            toast.error('Failed to load user data');
        } finally {
            setLoading(false);
        }
    };

    const handleInputChange = (e) => {
        const { name, value, type, checked, files } = e.target;
        if (type === 'file') {
            const file = files[0];
            if (file) {
                setFormData(prev => ({
                    ...prev,
                    prize_image: file,
                    image_preview: URL.createObjectURL(file)
                }));
            }
        } else if (type === 'checkbox') {
            setFormData(prev => ({ ...prev, [name]: checked }));
        } else {
            setFormData(prev => ({ ...prev, [name]: value }));
        }
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        setSubmitting(true);

        try {
            // Validate form
            if (!formData.prize_name || !formData.target_amount || !formData.entry_fee) {
                toast.error('Please fill in all required fields');
                setSubmitting(false);
                return;
            }

            if (!formData.terms_accepted) {
                toast.error('You must accept the terms');
                setSubmitting(false);
                return;
            }

            // Upload image if provided
            let imageUrl = null;
            if (formData.prize_image) {
                const fileExt = formData.prize_image.name.split('.').pop();
                const fileName = `${Date.now()}.${fileExt}`;
                const { error: uploadError } = await supabase.storage
                    .from('pool-images')
                    .upload(`community-pools/${fileName}`, formData.prize_image);

                if (!uploadError) {
                    const { data: { publicUrl } } = supabase.storage
                        .from('pool-images')
                        .getPublicUrl(`community-pools/${fileName}`);
                    imageUrl = publicUrl;
                }
            }

            // Snapshot the Super Admin's saved commission split on this pool.
            // Charity is separate: 2% of the actual verified participant contributions.
            const prize = Number(formData.target_amount);
            const entryFee = Number(formData.entry_fee);
            const totalRate = Number(commissionRates.total);
            const creatorRate = Number(commissionRates.creator);
            const platformRate = Number(commissionRates.platform);
            if (![prize, entryFee, totalRate, creatorRate, platformRate].every(Number.isFinite)
                || prize <= 0 || entryFee <= 0 || totalRate < 0 || totalRate > 100
                || creatorRate < 0 || platformRate < 0
                || Math.abs(creatorRate + platformRate - totalRate) > 0.001) {
                throw new Error('The saved pool commission settings or pool amounts are invalid.');
            }
            const grossCommission = Math.round(prize * totalRate) / 100;
            const requiredCollection = Math.round(((prize + grossCommission) / 0.98) * 100) / 100;
            const totalSeats = Math.ceil(requiredCollection / entryFee);
            const plannedCollection = Math.round(totalSeats * entryFee * 100) / 100;
            const charityAmount = Math.round(plannedCollection * 0.02 * 100) / 100;
            const creatorCommission = Math.round(prize * creatorRate) / 100;
            const platformCommission = Math.round((grossCommission - creatorCommission) * 100) / 100;
            const fulfillmentDate = String(formData.draw_date || formData.end_date || '').slice(0, 10);
            if (!fulfillmentDate || fulfillmentDate < new Date().toISOString().slice(0, 10)) {
                throw new Error('Choose a future prize fulfillment date.');
            }
            if (!imageUrl) {
                throw new Error('Upload a prize image before submitting your pool.');
            }
            const poolData = {
                name: formData.prize_name,
                prize_name: formData.prize_name,
                prize_description: formData.description || formData.prize_name,
                description: formData.description,
                target_amount: prize,
                required_collection: requiredCollection,
                gross_commission_amount: grossCommission,
                creator_commission_rate: creatorRate,
                platform_commission_rate: platformRate,
                creator_commission_amount: creatorCommission,
                platform_commission_amount: platformCommission,
                charity_amount: charityAmount,
                net_commission_amount: grossCommission,
                cash_equivalent_value: prize,
                prize_fulfillment_date: fulfillmentDate,
                contribution_amount: entryFee,
                entry_fee: entryFee,
                total_seats: totalSeats,
                number_of_winners: 1,
                prize_structure: [{
                    prize_amount: prize,
                    cash_equivalent_value: prize,
                    prize_description: formData.description || formData.prize_name
                }],
                image_url: imageUrl,
                banner_url: imageUrl,
                category: formData.category,
                status: 'pending',
                lifecycle_status: 'pending_approval',
                is_featured: false,
                current_amount: 0,
                created_by: user.id,
                admin_commission_rate: totalRate,
                start_date: formData.start_date || new Date().toISOString(),
                end_date: formData.end_date,
                bank_name: formData.custom_bank_name || creatorData.bank_name || null,
                bank_account: formData.custom_bank_account || creatorData.bank_account_number || null,
                telebirr_account: formData.custom_telebirr_number || creatorData.telebirr_number || null
            };

            const { data: pool, error: poolError } = await supabase
                .from('pools')
                .insert(poolData)
                .select()
                .single();

            if (poolError) {
                console.error('Pool creation error:', poolError);
                toast.error('Failed to create pool');
                setSubmitting(false);
                return;
            }

            // Log activity
            await supabase
                .from('pool_activity_logs')
                .insert({
                    pool_id: pool.id,
                    creator_id: creator.id,
                    action: 'created',
                    details: { 
                        prize_name: formData.prize_name,
                        target_amount: formData.target_amount,
                        entry_fee: formData.entry_fee
                    }
                });

            // Add to approval queue
            await supabase
                .from('pool_approval_queue')
                .insert({
                    pool_id: pool.id,
                    creator_id: creator.id,
                    status: 'pending'
                });

            toast.success('✅ Pool created! Submitted for admin approval');

            router.push('/creator/dashboard');

        } catch (error) {
            console.error('Error creating pool:', error);
            toast.error('Failed to create pool');
        } finally {
            setSubmitting(false);
        }
    };

    if (loading) {
        return <LoadingSpinner fullPage message={'Loading...'} />;
    }

    return (
        <NoSSR>
            <>
                <Head>
                    <title>{'Create New Pool'} - Abbaa Carraa</title>
                </Head>

                <DashboardLayout
                    title={'🚀 Create New Prize Pool'}
                    subtitle={'Create your own pool and earn the creator share saved in its commission terms'}
                    icon="🚀"
                    bgGradient="from-green-600 to-teal-500"
                    user={user}
                    profile={profile}
                    language={language}
                    toggleLanguage={toggleLanguage}
                >
                    <div className="max-w-3xl mx-auto">
                        <div className="bg-white rounded-2xl shadow-xl p-6 md:p-8">
                            {/* Info Banner */}
                            <div className="bg-gradient-to-r from-green-50 to-teal-50 rounded-xl p-4 mb-6 border border-green-200">
                                <div className="flex items-start gap-3">
                                    <span className="text-2xl">💡</span>
                                    <div>
                                        <h4 className="font-bold text-green-800">
                                            {'How It Works'}
                                        </h4>
                                        <ul className="text-sm text-green-700 space-y-1 mt-1">
                                            <li>✅ {'Create your pool - set prize, entry fee, and seats'}</li>
                                            <li>✅ {'People join - participants buy seats'}</li>
                                            <li>✅ {'10% creator share of the configured pool commission (added on top of the prize)'}</li>
                                            <li>✅ {'Draw the winner - select the winner of your pool'}</li>
                                        </ul>
                                    </div>
                                </div>
                            </div>

                            <form onSubmit={handleSubmit} className="space-y-6">
                                {/* Prize Name */}
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">
                                        {'🏆 Prize Name'} *
                                    </label>
                                    <input
                                        type="text"
                                        name="prize_name"
                                        value={formData.prize_name}
                                        onChange={handleInputChange}
                                        placeholder={'Example: New Car'}
                                        className="w-full border rounded-lg px-4 py-2 focus:ring-2 focus:ring-green-500"
                                        required
                                    />
                                </div>

                                {/* Description */}
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">
                                        {'📝 Description'}
                                    </label>
                                    <textarea
                                        name="description"
                                        value={formData.description}
                                        onChange={handleInputChange}
                                        rows="3"
                                        placeholder={'Describe the prize...'}
                                        className="w-full border rounded-lg px-4 py-2 focus:ring-2 focus:ring-green-500"
                                    />
                                </div>

                                {/* Target Amount & Entry Fee */}
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 mb-1">
                                            {'💰 Prize Amount (ETB)'} *
                                        </label>
                                        <input
                                            type="number"
                                            name="target_amount"
                                            value={formData.target_amount}
                                            onChange={handleInputChange}
                                            placeholder="50000"
                                            className="w-full border rounded-lg px-4 py-2 focus:ring-2 focus:ring-green-500"
                                            required
                                            min="100"
                                            step="100"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 mb-1">
                                            {'🎫 Entry Fee (ETB)'} *
                                        </label>
                                        <input
                                            type="number"
                                            name="entry_fee"
                                            value={formData.entry_fee}
                                            onChange={handleInputChange}
                                            placeholder="100"
                                            className="w-full border rounded-lg px-4 py-2 focus:ring-2 focus:ring-green-500"
                                            required
                                            min="10"
                                            step="10"
                                        />
                                        <p className="text-xs text-gray-400 mt-1">
                                            {`Approximately ${formData.target_amount && formData.entry_fee ? Math.floor(parseFloat(formData.target_amount) * 1.2 / parseFloat(formData.entry_fee)) : '?'} seats`}
                                        </p>
                                    </div>
                                </div>

                                {/* Dates */}
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 mb-1">
                                            {'📅 Start Date'}
                                        </label>
                                        <input
                                            type="datetime-local"
                                            name="start_date"
                                            value={formData.start_date}
                                            onChange={handleInputChange}
                                            className="w-full border rounded-lg px-4 py-2 focus:ring-2 focus:ring-green-500"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 mb-1">
                                            {'📅 End Date'}
                                        </label>
                                        <input
                                            type="datetime-local"
                                            name="end_date"
                                            value={formData.end_date}
                                            onChange={handleInputChange}
                                            className="w-full border rounded-lg px-4 py-2 focus:ring-2 focus:ring-green-500"
                                        />
                                    </div>
                                </div>

                                {/* Draw Date */}
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">
                                        {'🎯 Draw Date'}
                                    </label>
                                    <input
                                        type="datetime-local"
                                        name="draw_date"
                                        value={formData.draw_date}
                                        onChange={handleInputChange}
                                        className="w-full border rounded-lg px-4 py-2 focus:ring-2 focus:ring-green-500"
                                    />
                                </div>

                                {/* Prize Image */}
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">
                                        {'🖼️ Prize Image'}
                                    </label>
                                    <div className="flex items-center gap-4">
                                        <input
                                            type="file"
                                            name="prize_image"
                                            accept="image/*"
                                            onChange={handleInputChange}
                                            className="flex-1 border rounded-lg px-4 py-2 focus:ring-2 focus:ring-green-500"
                                        />
                                        {formData.image_preview && (
                                            <div className="w-16 h-16 rounded-lg overflow-hidden border">
                                                <img src={formData.image_preview} alt="Preview" className="w-full h-full object-cover" />
                                            </div>
                                        )}
                                    </div>
                                    <p className="text-xs text-gray-400 mt-1">
                                        {'Max 5MB (JPEG, PNG)'}
                                    </p>
                                </div>

                                {/* Category */}
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">
                                        {'📂 Category'}
                                    </label>
                                    <select
                                        name="category"
                                        value={formData.category}
                                        onChange={handleInputChange}
                                        className="w-full border rounded-lg px-4 py-2 focus:ring-2 focus:ring-green-500"
                                    >
                                        <option value="general">{'General'}</option>
                                        <option value="cars">{'Cars'}</option>
                                        <option value="houses">{'Houses'}</option>
                                        <option value="electronics">{'Electronics'}</option>
                                        <option value="machinery">{'Machinery'}</option>
                                        <option value="cash">{'Cash'}</option>
                                    </select>
                                </div>

                                {/* Custom Payment Configurations */}
                                <div className="border-t border-gray-200 pt-6">
                                    <h3 className="text-lg font-bold text-gray-900 mb-4 flex items-center gap-2">
                                        <span>🏦</span> {'Your Custom Payment Accounts (Optional)'}
                                    </h3>
                                    <p className="text-xs text-gray-500 mb-4">
                                        {'If left blank, contributions go to the official PrizeHub Ethiopia accounts. If provided, members will pay directly to your custom details.'}
                                    </p>
                                    <div className="space-y-4">
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                            <div>
                                                <label className="block text-sm font-medium text-gray-700 mb-1">
                                                    {'Bank Name'}
                                                </label>
                                                <input
                                                    type="text"
                                                    name="custom_bank_name"
                                                    value={formData.custom_bank_name}
                                                    onChange={handleInputChange}
                                                    placeholder="e.g. Commercial Bank of Ethiopia (CBE) / CBE Birr"
                                                    className="w-full border rounded-lg px-4 py-2 focus:ring-2 focus:ring-green-500"
                                                />
                                            </div>
                                            <div>
                                                <label className="block text-sm font-medium text-gray-700 mb-1">
                                                    {'Bank Account / CBE Birr Number'}
                                                </label>
                                                <input
                                                    type="text"
                                                    name="custom_bank_account"
                                                    value={formData.custom_bank_account}
                                                    onChange={handleInputChange}
                                                    placeholder="e.g. 1000123456789"
                                                    className="w-full border rounded-lg px-4 py-2 focus:ring-2 focus:ring-green-500"
                                                />
                                            </div>
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 mb-1">
                                                {'Custom Telebirr Mobile Number'}
                                            </label>
                                            <input
                                                type="text"
                                                name="custom_telebirr_number"
                                                value={formData.custom_telebirr_number}
                                                onChange={handleInputChange}
                                                placeholder="e.g. 0912345678"
                                                className="w-full border rounded-lg px-4 py-2 focus:ring-2 focus:ring-green-500"
                                            />
                                        </div>
                                    </div>
                                </div>

                                {/* Terms */}
                                <div className="bg-gray-50 rounded-xl p-4">
                                    <div className="flex items-start gap-3">
                                        <input
                                            type="checkbox"
                                            name="terms_accepted"
                                            checked={formData.terms_accepted}
                                            onChange={handleInputChange}
                                            className="mt-1"
                                        />
                                        <div>
                                            <label className="text-sm text-gray-700 font-medium">
                                                {'I accept the terms'}
                                            </label>
                                            <p className="text-xs text-gray-500">
                                                {'I agree that the configured pool commission is added on top of the advertised prize, and that 2% of every verified participant contribution is allocated to charity. No additional 2% tax is charged.'}
                                            </p>
                                        </div>
                                    </div>
                                </div>

                                {/* Submit */}
                                <button
                                    type="submit"
                                    disabled={submitting}
                                    className="w-full bg-gradient-to-r from-green-600 to-teal-600 hover:from-green-700 hover:to-teal-700 text-white py-3 rounded-xl font-bold text-lg transition transform hover:scale-[1.02] disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                    {submitting ? (
                                        <div className="flex items-center justify-center gap-2">
                                            <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white"></div>
                                            {'Processing...'}
                                        </div>
                                    ) : (
                                        '🚀 Create Pool'
                                    )}
                                </button>
                            </form>
                        </div>
                    </div>
                </DashboardLayout>
            </>
        </NoSSR>
    );
}
