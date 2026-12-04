// pages/admin/dashboard.js - COMPLETE WITH THEATER STYLE SEATS FOR CITY VIP & MERKATO VIP + CREATOR APPLICATIONS
import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import ThreeDBannerUpload from '../../components/ThreeDBannerUpload';
import { supabase } from '../../lib/supabase';
import toast from 'react-hot-toast';
import BackButton from '../../components/BackButton';
import AdminLayout from '../../components/admin/AdminLayout';
import CityVipModal from '../../components/admin/CityVipModal';
import MerkatoVipModal from '../../components/admin/MerkatoVipModal';
import RegularPoolModal from '../../components/admin/RegularPoolModal';

export default function AdminDashboard() {
  const router = useRouter();
  const isMounted = useRef(true);
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('overview');
  const [isAdmin, setIsAdmin] = useState(false);
  
  // ============================================
  // CREATOR APPLICATIONS STATE
  // ============================================
  const [creatorApplications, setCreatorApplications] = useState([]);
  const [creatorStats, setCreatorStats] = useState({
    pending: 0,
    approved: 0,
    rejected: 0,
    total: 0
  });
  const [selectedCreatorApp, setSelectedCreatorApp] = useState(null);
  const [showCreatorDetailModal, setShowCreatorDetailModal] = useState(false);
  const [processingCreator, setProcessingCreator] = useState(false);
  
  // Stats
  const [stats, setStats] = useState({
    total_users: 0, total_agents: 0, total_vendors: 0, total_organizations: 0,
    total_pools: 0, active_pools: 0, completed_pools: 0, pending_pools: 0,
    total_volume: 0, total_commission_paid: 0, pending_commission: 0,
    charity_total: 0, lives_impacted: 0, platform_revenue: 0,
    pending_creator_applications: 0
  });
  
  // Merkato VIP Stats
  const [merkatoStats, setMerkatoStats] = useState({
    total_participants: 0, daily_participants: 0, weekly_participants: 0, monthly_participants: 0,
    total_collected: 0, total_paid_out: 0, pending_draws: 0, pending_verification: 0
  });
  
  // City VIP States
  const [cityVipPools, setCityVipPools] = useState([]);
  const [cityVipParticipants, setCityVipParticipants] = useState([]);
  const [selectedCityFilter, setSelectedCityFilter] = useState('all');
  const [cityVipWinners, setCityVipWinners] = useState([]);
  const [drawingCityWinner, setDrawingCityWinner] = useState(false);
  const [showCityDrawModal, setShowCityDrawModal] = useState(false);
  const [selectedCityPool, setSelectedCityPool] = useState(null);
  const [cityVipConfigs, setCityVipConfigs] = useState([]);
  
  // Seat View States (Theater Style)
  const [showSeatView, setShowSeatView] = useState(false);
  const [selectedSeatViewParticipant, setSelectedSeatViewParticipant] = useState(null);
  const [seatViewType, setSeatViewType] = useState('city');
  
  // UNIFIED MODAL STATES
  const [cityModalMode, setCityModalMode] = useState(null);
  const [selectedCityData, setSelectedCityData] = useState(null);
  const [merkatoModalMode, setMerkatoModalMode] = useState(null);
  const [selectedMerkatoData, setSelectedMerkatoData] = useState(null);
  const [regularModalMode, setRegularModalMode] = useState(null);
  const [selectedRegularData, setSelectedRegularData] = useState(null);
  
  // Admin's personal pools
  const [myPools, setMyPools] = useState([]);
  const [myStats, setMyStats] = useState({
    total_pools: 0, active_pools: 0, completed_pools: 0,
    total_raised: 0, total_commission: 0, pending_commission: 0
  });
  
  // Pending approvals
  const [pendingAgents, setPendingAgents] = useState([]);
  const [pendingVendors, setPendingVendors] = useState([]);
  const [pendingOrganizations, setPendingOrganizations] = useState([]);
  const [withdrawalRequests, setWithdrawalRequests] = useState([]);
  
  // Bank Transfers
  const [bankTransfers, setBankTransfers] = useState([]);
  const [pendingBankTransfers, setPendingBankTransfers] = useState(0);
  const [notifications, setNotifications] = useState([]);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  
  // Management data
  const [users, setUsers] = useState([]);
  const [allPools, setAllPools] = useState([]);
  const [featuredPools, setFeaturedPools] = useState([]);
  const [charityTransactions, setCharityTransactions] = useState([]);
  const [disputes, setDisputes] = useState([]);
  const [recentActivity, setRecentActivity] = useState([]);
  
  // Regular Pool specific
  const [regularParticipants, setRegularParticipants] = useState([]);
  const [regularPoolStats, setRegularPoolStats] = useState({
    total_participants: 0,
    pending_verification: 0,
    total_collected: 0
  });
  
  // Merkato VIP specific
  const [merkatoPools, setMerkatoPools] = useState([]);
  const [merkatoParticipants, setMerkatoParticipants] = useState([]);
  const [merkatoWinners, setMerkatoWinners] = useState([]);
  const [showMerkatoModal, setShowMerkatoModal] = useState(false);
  const [newMerkatoPool, setNewMerkatoPool] = useState({ tier: 'daily', contribution_amount: 500, prize_amount: 1000000, draw_time: '20:00' });
  
  // Edit Merkato Pool
  const [editingMerkatoPool, setEditingMerkatoPool] = useState(null);
  const [showEditMerkatoModal, setShowEditMerkatoModal] = useState(false);
  const [editMerkatoData, setEditMerkatoData] = useState({ id: '', tier: '', name: '', contribution_amount: 0, prize_amount: 0, draw_time: '', status: '' });
  
  // Announcement modal
  const [showAnnouncementModal, setShowAnnouncementModal] = useState(false);
  const [newAnnouncement, setNewAnnouncement] = useState({ title: '', message: '', target_audience: 'all' });
  
  const [commissionPrograms, setCommissionPrograms] = useState({
    regular: { total: 20, creator: 10, platform: 10 },
    merkato_vip: { total: 20, creator: 0, platform: 20 },
    city_vip: { total: 20, creator: 0, platform: 20 }
  });
  const [commissionSettingsLoading, setCommissionSettingsLoading] = useState(false);
  const [commissionSettingsSaving, setCommissionSettingsSaving] = useState(false);

  // Pool creation modal
  const [showPoolModal, setShowPoolModal] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [newPool, setNewPool] = useState({
    prize_name: '', prize_description: '', description: '', target_amount: '', cash_equivalent_value: '',
    prize_fulfillment_date: '', number_of_winners: 1, entry_fee: '10', ticket_price: '5', banner_url: '',
    start_date: new Date().toISOString().slice(0, 16), end_date: '', image_url: '', is_featured: true,
    category: 'regular', city: ''
  });

  // Document viewer modal
  const [viewingDocument, setViewingDocument] = useState(null);
  const [showDocumentModal, setShowDocumentModal] = useState(false);
  const openApplicationDocument = async (documentUrl, bucket) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error('Please sign in again.');
      const isObjectPath = bucket && typeof documentUrl === 'string' && !documentUrl.startsWith('http://') && !documentUrl.startsWith('https://');
      const requestBody = isObjectPath ? { bucket, path: documentUrl } : { documentUrl };
      const response = await fetch('/api/admin/document-url', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`
        },
        body: JSON.stringify(requestBody)
      });
      const result = await response.json();
      if (!response.ok || !result.signedUrl) throw new Error(result.error || 'Document unavailable.');
      setViewingDocument(result.signedUrl);
      setShowDocumentModal(true);
    } catch (error) {
      toast.error(error.message || 'Unable to open document.');
    }
  };


  const tierConfig = {
    daily: { name: 'Daily Millionaire', contribution: 500, frequency: 'weekly', frequency: 'daily', winnerCount: 1, icon: '⭐', slogan: 'Make ONE participant a MILLIONAIRE Today!' },
    weekly: { name: 'Weekly Mega Winner', contribution: 2500, frequency: 'weekly', frequency: 'weekly', winnerCount: 1, icon: '🏆', slogan: 'Make ONE participant a MILLIONAIRE This Week!' },
    monthly: { name: 'Monthly Legend', contribution: 5000, prize: 40000000, frequency: 'monthly', winnerCount: 1, icon: '👑', slogan: 'Make ONE participant a MILLIONAIRE This Month!' }
  };

  // Cleanup
  useEffect(() => { 
    return () => { isMounted.current = false; }; 
  }, []);

  // Check admin on mount
  useEffect(() => { 
    checkAdmin(); 
  }, []);

  // Real-time notification subscription
  useEffect(() => {
    if (!user) return;
    
    const subscription = supabase
      .channel('admin_notifications')
      .on('postgres_changes', { 
        event: 'INSERT', 
        schema: 'public', 
        table: 'admin_notifications' 
      }, (payload) => {
        if (isMounted.current) {
          setNotifications(prev => [payload.new, ...prev]);
          setUnreadNotifications(prev => prev + 1);
          toast.info(payload.new.title);
        }
      })
      .subscribe();
    
    return () => { subscription.unsubscribe(); };
  }, [user]);

  async function checkAdmin() {
    try {
      // Use the server-authorized workspace list for the admin decision.
      // The browser's direct SELECT on admins may be blocked by RLS, which
      // previously caused valid admins to be redirected to the individual dashboard.
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      if (!session?.user) { router.replace('/login'); return; }
      if (!isMounted.current) return;
      setUser(session.user);

      const [profileResult, workspaceResponse] = await Promise.all([
        supabase.from('profiles').select('*').eq('id', session.user.id).maybeSingle(),
        fetch('/api/workspaces', {
          headers: { Authorization: 'Bearer ' + session.access_token },
          cache: 'no-store'
        })
      ]);
      if (profileResult.error) throw profileResult.error;
      const workspaceResult = await workspaceResponse.json();
      if (!workspaceResponse.ok) throw new Error(workspaceResult.error || 'Unable to verify workspace access');
      if (!workspaceResult.roles?.some(item => item.role === 'admin' && item.href === '/admin/dashboard')) {
        router.replace('/workspace');
        return;
      }
      if (!isMounted.current) return;
      setProfile(profileResult.data || null);
      setIsAdmin(true);

      // Show the admin shell immediately. Load dashboard sections in parallel
      // so slow secondary panels do not hold the entire page behind a spinner.
      setLoading(false);
      void Promise.all([
        loadAllData(),
        loadNotifications(),
        loadCreatorApplications(),
        loadCommissionSettings()
      ]);
    } catch (error) {
      console.error('Admin check error:', error);
      toast.error(error.message || 'Unable to verify administrator access');
      if (isMounted.current) setLoading(false);
    }
  }

  // ============================================
  // CREATOR APPLICATIONS FUNCTIONS
  // ============================================
  async function loadCreatorApplications() {
    try {
      const { data, error } = await supabase
        .from('pool_creators')
        .select('*, profiles:user_id(id, full_name, email, phone)')
        .order('created_at', { ascending: false });

      if (error) {
        console.error('Error loading creator applications:', error);
        return;
      }

      const apps = data || [];
      const pending = apps.filter(a => a.verification_status === 'pending').length;
      const approved = apps.filter(a => a.verification_status === 'approved').length;
      const rejected = apps.filter(a => a.verification_status === 'rejected').length;

      if (isMounted.current) {
        setCreatorApplications(apps);
        setCreatorStats({ pending, approved, rejected, total: apps.length });
        setStats(prev => ({ ...prev, pending_creator_applications: pending }));
      }
    } catch (error) {
      console.error('Error loading creator applications:', error);
    }
  }

  async function handleApproveCreator(applicationId) {
    if (!confirm('Approve this creator application?')) return;
    
    setProcessingCreator(true);
    const toastId = toast.loading('Approving creator application...');
    
    try {
      const { error } = await supabase
        .from('pool_creators')
        .update({
          verification_status: 'approved',
          verified_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        })
        .eq('id', applicationId);

      if (error) throw error;

      // Get creator info for notification
      const { data: creator } = await supabase
        .from('pool_creators')
        .select('user_id, business_name, full_name')
        .eq('id', applicationId)
        .single();

      if (creator) {
        await supabase
          .from('notifications')
          .insert({
            user_id: creator.user_id,
            title: '🎉 Your Creator Application is Approved!',
            message: `Congratulations ${creator.full_name || 'Creator'}! Your application to become a pool creator has been approved. You can now create your own prize pools and earn commission!`,
            type: 'creator_approval',
            link_url: '/creator/dashboard',
            created_at: new Date().toISOString()
          });

        await supabase
          .from('admin_notifications')
          .insert({
            title: `✅ Creator Approved: ${creator.business_name || creator.full_name}`,
            message: `Creator application has been approved by ${user?.email}`,
            type: 'creator_approved'
          });
      }

      toast.success('✅ Creator application approved!', { id: toastId });
      await loadCreatorApplications();
      await loadStats();
    } catch (error) {
      console.error('Approval error:', error);
      toast.error('Failed to approve application', { id: toastId });
    } finally {
      setProcessingCreator(false);
    }
  }

  async function handleRejectCreator(applicationId) {
    const reason = prompt('Please enter the reason for rejection:');
    if (reason === null) return;
    
    setProcessingCreator(true);
    const toastId = toast.loading('Rejecting creator application...');
    
    try {
      const { error } = await supabase
        .from('pool_creators')
        .update({
          verification_status: 'rejected',
          rejection_reason: reason,
          rejected_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        })
        .eq('id', applicationId);

      if (error) throw error;

      const { data: creator } = await supabase
        .from('pool_creators')
        .select('user_id, business_name, full_name')
        .eq('id', applicationId)
        .single();

      if (creator) {
        await supabase
          .from('notifications')
          .insert({
            user_id: creator.user_id,
            title: '📝 Creator Application Update',
            message: `Dear ${creator.full_name || 'Creator'}, your application to become a pool creator has been reviewed. ${reason ? `Reason: ${reason}` : 'Please contact support for more details.'}`,
            type: 'creator_rejection',
            link_url: '/become-creator',
            created_at: new Date().toISOString()
          });
      }

      toast.success('❌ Creator application rejected', { id: toastId });
      await loadCreatorApplications();
      await loadStats();
    } catch (error) {
      console.error('Rejection error:', error);
      toast.error('Failed to reject application', { id: toastId });
    } finally {
      setProcessingCreator(false);
    }
  }

  async function loadNotifications() {
    try {
      const { data } = await supabase
        .from('admin_notifications')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(50);
      
      if (isMounted.current) {
        setNotifications(data || []);
        setUnreadNotifications(data?.filter(n => !n.read).length || 0);
      }
    } catch (error) { 
      console.error('Error loading notifications:', error); 
    }
  }

  async function markNotificationRead(id) {
    try {
      await supabase
        .from('admin_notifications')
        .update({ read: true })
        .eq('id', id);
      loadNotifications();
    } catch (error) { 
      console.error('Error marking notification read:', error); 
    }
  }

  async function loadCommissionSettings() {
    setCommissionSettingsLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error('Please sign in again.');
      const response = await fetch('/api/admin/commission-settings', {
        headers: { Authorization: 'Bearer ' + session.access_token },
        cache: 'no-store'
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Unable to load commission settings');
      setCommissionPrograms(result.programs);
    } catch (error) {
      console.error('Commission settings load failed:', error);
      toast.error(error.message || 'Unable to load commission settings');
    } finally {
      setCommissionSettingsLoading(false);
    }
  }

  function updateCommissionSetting(program, field, value) {
    setCommissionPrograms(current => {
      const next = { ...current, [program]: { ...current[program] } };
      const numeric = value === '' ? 0 : Number(value);
      if (!Number.isFinite(numeric)) return current;
      if (field === 'total') {
        next[program].total = Math.max(0, Math.min(100, numeric));
        if (program !== 'regular') next[program].creator = 0;
        else next[program].creator = Math.min(next[program].creator, next[program].total);
      } else {
        next[program].creator = Math.max(0, Math.min(next[program].total, numeric));
      }
      if (program !== 'regular') next[program].creator = 0;
      next[program].platform = Math.round((next[program].total - next[program].creator) * 100) / 100;
      return next;
    });
  }

  async function saveCommissionSettings() {
    setCommissionSettingsSaving(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error('Please sign in again.');
      const response = await fetch('/api/admin/commission-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
        body: JSON.stringify({ programs: commissionPrograms })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Unable to save commission settings');
      setCommissionPrograms(result.programs);
      toast.success('Commission settings saved. New pools will use these rates.');
    } catch (error) {
      toast.error(error.message || 'Unable to save commission settings');
    } finally {
      setCommissionSettingsSaving(false);
    }
  }

  async function loadAllData() {
    try {
      await Promise.all([
        loadStats(),
        loadPendingApprovals(),
        loadMyPools(),
        loadUsers(),
        loadAllPools(),
        loadFeaturedPools(),
        loadWithdrawalRequests(),
        loadBankTransfers(),
        loadCharityData(),
        loadDisputes(),
        loadRecentActivity(),
        loadMerkatoData(),
        loadRegularPoolData(),
        loadCityVipData(),
        loadCityVipWinners(),
        loadCityVipConfigs()
      ]);
    } catch (error) {
      console.error('Error loading data:', error);
      toast.error('Some data failed to load. Refreshing...');
    }
  }

  async function loadStats() {
    try {
      const [
        { count: userCount },
        { data: agentsData },
        { data: vendorsData },
        { data: orgsData },
        { data: pools },
        { data: contributions },
        { data: commissions },
        { data: poolCommissionLedger },
        { data: charityLedger }
      ] = await Promise.all([
        supabase.from('profiles').select('*', { count: 'exact', head: true }),
        supabase.from('agents').select('*').eq('is_approved', true),
        supabase.from('vendors').select('*'),
        supabase.from('organizations').select('*'),
        supabase.from('pools').select('*'),
        supabase.from('contributions').select('amount, status'),
        supabase.from('commissions').select('commission_amount, status'),
        supabase.from('pool_commission_ledger').select('platform_commission_amount'),
        supabase.from('charity_transactions').select('amount, status')
      ]);
      
      const total_volume = contributions?.filter(c => c.status === 'completed').reduce((sum, c) => sum + (c.amount || 0), 0) || 0;
      const total_commission_paid = commissions?.filter(c => c.status === 'paid').reduce((sum, c) => sum + c.commission_amount, 0) || 0;
      const pending_commission = commissions?.filter(c => c.status === 'pending').reduce((sum, c) => sum + c.commission_amount, 0) || 0;
      const platform_revenue = (poolCommissionLedger || []).reduce((sum, row) => sum + Number(row.platform_commission_amount || 0), 0);
      const charity_total = (charityLedger || []).filter(row => row.status !== 'cancelled')
        .reduce((sum, row) => sum + Number(row.amount || 0), 0);
      
      if (!isMounted.current) return;
      setStats(prev => ({
        ...prev,
        total_users: userCount || 0,
        total_agents: agentsData?.length || 0,
        total_vendors: vendorsData?.length || 0,
        total_organizations: orgsData?.length || 0,
        total_pools: pools?.length || 0,
        active_pools: pools?.filter(p => p.status === 'active').length || 0,
        completed_pools: pools?.filter(p => p.status === 'completed').length || 0,
        pending_pools: pools?.filter(p => p.status === 'pending').length || 0,
        total_volume,
        total_commission_paid,
        pending_commission,
        charity_total,
        lives_impacted: Math.floor(charity_total / 100),
        platform_revenue
      }));
    } catch (error) { 
      console.error('Stats loading error:', error); 
    }
  }

  // ============================================
  // CITY VIP FUNCTIONS - FIXED
  // ============================================

  async function loadCityVipConfigs() {
    try {
      const { data: configs, error } = await supabase
        .from('city_vip_config')
        .select('*')
        .order('created_at', { ascending: false });
      
      if (error) {
        console.error('City VIP configs error:', error);
        if (isMounted.current) setCityVipConfigs([]);
        return;
      }
      
      if (isMounted.current) setCityVipConfigs(configs || []);
    } catch (error) { 
      console.error('Error loading city VIP configs:', error);
      if (isMounted.current) setCityVipConfigs([]);
    }
  }

  async function configureTelegramWebhook() {
    try {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session?.access_token) throw new Error('Please sign in again');
      const response = await fetch('/api/admin/telegram/setup-webhook', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + session.access_token }
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || 'Telegram setup failed');
      toast.success('Telegram webhook configured successfully');
    } catch (error) {
      console.error('Telegram webhook setup failed:', error);
      toast.error(error.message || 'Telegram webhook setup failed');
    }
  }

  async function loadAdminPaymentList(type) {
    const { data: { session }, error: sessionError } = await supabase.auth.getSession();
    if (sessionError || !session?.access_token) throw new Error('Please sign in again');
    const response = await fetch('/api/admin/payments/list?type=' + encodeURIComponent(type), {
      headers: { Authorization: 'Bearer ' + session.access_token }
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not load payment review records');
    return result.data || [];
  }

  async function loadCityVipData() {
    try {
      const participants = await loadAdminPaymentList('city');
      if (!isMounted.current) return;
      setCityVipParticipants(participants || []);
      
      const uniqueCities = [...new Set(participants?.map(p => p.city).filter(Boolean))];
      const cityPools = uniqueCities.map(city => ({
        id: `city-${city}`, 
        city: city, 
        name: `${city} VIP`,
        total_participants: participants?.filter(p => p.city === city).length || 0,
        total_collected: participants?.filter(p => p.city === city).reduce((sum, p) => sum + (p.contribution_amount || 0), 0) || 0,
        pending_verification: participants?.filter(p => p.city === city && p.payment_status === 'pending_verification').length || 0,
        verified_participants: participants?.filter(p => p.city === city && p.payment_status === 'verified').length || 0,
        active: true
      }));
      setCityVipPools(cityPools);
    } catch (error) { 
      console.error('Error loading City VIP data:', error);
      if (isMounted.current) {
        setCityVipParticipants([]);
        setCityVipPools([]);
      }
    }
  }

  async function loadCityVipWinners() {
    try {
      const { data: winners, error } = await supabase
        .from('merkato_vip_draws')
        .select('*')
        .eq('pool_type', 'city')
        .order('drawn_at', { ascending: false })
        .limit(20);
      
      if (error) {
        console.error('City VIP winners error:', error);
        if (isMounted.current) setCityVipWinners([]);
        return;
      }
      
      if (isMounted.current) setCityVipWinners(winners || []);
    } catch (error) { 
      console.error('Error loading city winners:', error);
      if (isMounted.current) setCityVipWinners([]);
    }
  }

  async function drawCityVipWinner(cityName, poolType) {
    if (!confirm(`Draw winner for ${cityName} VIP ${poolType} pool? This action cannot be undone.`)) return;
    setDrawingCityWinner(true);
    const toastId = toast.loading(`Drawing ${cityName} ${poolType} winner...`);
    
    try {
      const { data: participants, error: participantsError } = await supabase
        .from('city_vip_participants')
        .select('*')
        .eq('city', cityName)
        .eq('pool_type', poolType)
        .eq('payment_status', 'verified')
        .neq('is_winner', true);
      
      if (participantsError) {
        console.error('Participants query error:', participantsError);
        toast.error(`Failed to fetch participants: ${participantsError.message}`, { id: toastId });
        setDrawingCityWinner(false);
        return;
      }
      
      if (!participants || participants.length === 0) { 
        toast.error(`No verified participants in ${cityName} VIP ${poolType} pool`, { id: toastId });
        setDrawingCityWinner(false);
        return; 
      }
      
      const randomIndex = Math.floor(Math.random() * participants.length);
      const winner = participants[randomIndex];
      const prizeAmount = poolType === 'daily' ? 1000000 : poolType === 'weekly' ? 10000000 : 40000000;
      
      await supabase
        .from('city_vip_participants')
        .update({ is_winner: true, winner_drawn_at: new Date().toISOString(), status: 'winner' })
        .eq('id', winner.id);
      
      await supabase
        .from('merkato_vip_draws')
        .insert({ 
          pool_id: `city-${cityName}-${poolType}`, 
          pool_type: 'city', 
          city: cityName, 
          drawn_at: new Date().toISOString(), 
          winner_id: winner.user_id, 
          winner_email: winner.user_email, 
          winner_name: winner.user_name, 
          prize_amount: prizeAmount, 
          ticket_number: winner.ticket_number, 
          random_seed: Math.random().toString(), 
          verification_hash: btoa(`${cityName}-${winner.user_id}-${Date.now()}`), 
          drawn_by: user?.id 
        });
      
      await supabase
        .from('notifications')
        .insert({ 
          user_id: winner.user_id, 
          title: '🎉 Congratulations! You Won!', 
          message: `You have won ${prizeAmount.toLocaleString()} ETB in the ${cityName} City VIP ${poolType} pool!`, 
          type: 'winner', 
          link_url: `/dashboard`, 
          created_at: new Date().toISOString() 
        });
      
      await supabase
        .from('admin_notifications')
        .insert({
          title: `🏆 City VIP Winner! ${winner.user_name || winner.user_email}`,
          message: `${cityName} ${poolType} winner: ${prizeAmount.toLocaleString()} ETB`,
          type: 'winner'
        });
      
      toast.success(`🎉 ${winner.user_name || winner.user_email} wins ${prizeAmount.toLocaleString()} ETB!`, { id: toastId });
      await loadCityVipData();
      await loadCityVipWinners();
      
      setSelectedCityPool({ city: cityName, poolType: poolType, winner: winner, prize: prizeAmount });
      setShowCityDrawModal(true);
      
    } catch (error) { 
      console.error('Draw error:', error);
      toast.error('Failed to draw winner', { id: toastId });
    } finally { 
      setDrawingCityWinner(false); 
    }
  }

  async function verifyPayment(tableName, participantId, approved) {
    const programType = {
      regular_pool_participants: 'regular',
      city_vip_participants: 'city',
      merkato_vip_participants: 'merkato'
    }[tableName];

    if (!programType || !participantId) {
      toast.error('Invalid payment review request');
      return;
    }
    if (!confirm(approved ? 'Approve this payment?' : 'Reject this payment?')) return;

    const toastId = toast.loading(approved ? 'Approving payment...' : 'Rejecting payment...');
    try {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session?.access_token) throw new Error('Please sign in again');

      const response = await fetch('/api/admin/payments/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + session.access_token
        },
        body: JSON.stringify({ tableName: programType, participantId, approved })
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.error || 'Payment review failed');
      }

      toast.success(approved ? 'Payment approved successfully' : 'Payment rejected successfully', { id: toastId });
      await Promise.all([loadRegularPoolData(), loadCityVipData(), loadMerkatoData()]);
    } catch (error) {
      console.error('Payment review failed:', error);
      toast.error(error.message || 'Failed to review payment', { id: toastId });
    }
  }

  async function verifyCityVipPayment(participantId, approved) {
    return verifyPayment('city_vip_participants', participantId, approved);
  }
  // ============================================
  // MERKATO VIP FUNCTIONS - FIXED
  // ============================================

  async function loadMerkatoData() {
    try {
      const [{ data: pools, error: poolsError }, participants, { data: winners, error: winnersError }] = await Promise.all([
        supabase.from('merkato_vip_pools').select('*').order('created_at', { ascending: false }),
        loadAdminPaymentList('merkato'),
        supabase.from('merkato_vip_pools').select('*').eq('status', 'completed').not('winner_id', 'is', null)
      ]);

      if (poolsError) console.error('Merkato pools error:', poolsError);
      if (winnersError) console.error('Merkato winners error:', winnersError);
      
      if (!isMounted.current) return;
      setMerkatoPools(pools || []);
      setMerkatoParticipants(participants || []);
      setMerkatoWinners(winners || []);
      
      const dailyParticipants = participants?.filter(p => p.tier === 'daily' && p.payment_status === 'verified')?.length || 0;
      const weeklyParticipants = participants?.filter(p => p.tier === 'weekly' && p.payment_status === 'verified')?.length || 0;
      const monthlyParticipants = participants?.filter(p => p.tier === 'monthly' && p.payment_status === 'verified')?.length || 0;
      const totalCollected = participants?.filter(p => p.payment_status === 'verified').reduce((sum, p) => sum + (p.contribution_amount || 0), 0) || 0;
      const totalPaidOut = winners?.reduce((sum, w) => sum + (w.prize_amount || 0), 0) || 0;
      const pendingDraws = pools?.filter(p => p.status === 'active' && new Date(p.draw_time) <= new Date())?.length || 0;
      const pendingVerification = participants?.filter(p => p.payment_status === 'pending_verification')?.length || 0;
      
      setMerkatoStats({ 
        total_participants: participants?.length || 0, 
        daily_participants: dailyParticipants, 
        weekly_participants: weeklyParticipants, 
        monthly_participants: monthlyParticipants, 
        total_collected: totalCollected, 
        total_paid_out: totalPaidOut, 
        pending_draws: pendingDraws, 
        pending_verification: pendingVerification 
      });
    } catch (error) { 
      console.error('Error loading Merkato data:', error);
      if (isMounted.current) {
        setMerkatoPools([]);
        setMerkatoParticipants([]);
        setMerkatoWinners([]);
      }
    }
  }

  async function loadRegularPoolData() {
    try {
      const participants = await loadAdminPaymentList('regular');
      
      if (!isMounted.current) return;
      setRegularParticipants(participants || []);
      
      const pendingVerification = participants?.filter(p => p.payment_status === 'pending_verification')?.length || 0;
      const totalCollected = participants?.filter(p => p.payment_status === 'verified').reduce((sum, p) => sum + (p.contribution_amount || 0), 0) || 0;
      
      setRegularPoolStats({
        total_participants: participants?.length || 0,
        pending_verification: pendingVerification,
        total_collected: totalCollected
      });
    } catch (error) {
      console.error('Error loading regular pool data:', error);
      if (isMounted.current) {
        setRegularParticipants([]);
        setRegularPoolStats({ total_participants: 0, pending_verification: 0, total_collected: 0 });
      }
    }
  }

  // ============================================
  // SEAT VIEW MODAL (THEATER STYLE)
  // ============================================

  const openSeatView = (participant, type) => {
    setSelectedSeatViewParticipant(participant);
    setSeatViewType(type);
    setShowSeatView(true);
  };

  const SeatViewModal = () => {
    if (!showSeatView || !selectedSeatViewParticipant) return null;
    
    const seats = selectedSeatViewParticipant.seat_numbers || [];
    const poolType = selectedSeatViewParticipant.pool_type || selectedSeatViewParticipant.tier || 'daily';
    const totalSeats = selectedSeatViewParticipant.city
      ? (['silver', 'gold'].includes(poolType) ? 1200 : 2400)
      : (poolType === 'daily' ? 2400 : poolType === 'weekly' ? 4800 : 9600);
    const participantName = selectedSeatViewParticipant.user_name || 'Unknown';
    const participantEmail = selectedSeatViewParticipant.user_email || 'No email';
    const amount = selectedSeatViewParticipant.contribution_amount || 0;
    const city = selectedSeatViewParticipant.city || 'Merkato';
    const typeLabel = seatViewType === 'city' ? 'City VIP' : 'Merkato VIP';
    
    // Generate seat grid (theater style)
    const seatsPerRow = 20;
    const rows = Math.ceil(totalSeats / seatsPerRow);
    const seatRows = [];
    for (let row = 0; row < rows; row++) {
      const startSeat = row * seatsPerRow + 1;
      const endSeat = Math.min(startSeat + seatsPerRow - 1, totalSeats);
      const rowSeats = [];
      for (let seat = startSeat; seat <= endSeat; seat++) {
        rowSeats.push(seat);
      }
      seatRows.push(rowSeats);
    }

    const isSeatSelected = (seatNum) => seats.includes(seatNum);

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70" onClick={() => setShowSeatView(false)}>
        <div className="bg-white rounded-2xl max-w-6xl w-full max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
          <div className="sticky top-0 bg-white border-b p-5 flex justify-between items-center">
            <div>
              <h2 className="text-xl font-bold flex items-center gap-2">
                <span>🎭</span> {typeLabel} - Seat View
                <span className="text-sm font-normal text-gray-500 ml-2">
                  {city} • {poolType}
                </span>
              </h2>
              <p className="text-sm text-gray-500">
                {participantName} • {participantEmail} • {seats.length} seats • ETB {amount.toLocaleString()}
              </p>
            </div>
            <button onClick={() => setShowSeatView(false)} className="text-gray-500 hover:text-gray-700 text-2xl">×</button>
          </div>
          
          <div className="p-6">
            {/* Legend */}
            <div className="flex flex-wrap gap-4 mb-4 pb-4 border-b">
              <div className="flex items-center gap-2">
                <div className="w-5 h-5 bg-emerald-500 rounded"></div>
                <span className="text-sm">Selected Seats ({seats.length})</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-5 h-5 bg-gray-200 border border-gray-300 rounded"></div>
                <span className="text-sm">Available</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-5 h-5 bg-red-400 rounded"></div>
                <span className="text-sm">Taken</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-5 h-5 bg-yellow-400 rounded animate-pulse"></div>
                <span className="text-sm">Reserved</span>
              </div>
            </div>

            {/* Screen */}
            <div className="text-center mb-6">
              <div className="inline-block bg-gray-800 text-white text-xs px-6 py-1 rounded-full">🎬 SCREEN</div>
              <div className="w-full h-1 bg-gray-300 mt-2"></div>
            </div>

            {/* Seat Grid */}
            <div className="space-y-1.5 max-h-[50vh] overflow-y-auto p-2">
              {seatRows.map((rowSeats, rowIndex) => (
                <div key={rowIndex} className="flex flex-wrap items-center gap-1">
                  <div className="w-8 text-[10px] font-mono font-semibold text-gray-400 text-right">
                    {String.fromCharCode(65 + rowIndex)}
                  </div>
                  <div className="flex flex-wrap gap-1 flex-1">
                    {rowSeats.map(seatNum => {
                      const isSelected = isSeatSelected(seatNum);
                      const bgColor = isSelected ? 'bg-emerald-500 border-emerald-600' : 'bg-gray-200 border-gray-300';
                      const textColor = isSelected ? 'text-white' : 'text-gray-700';
                      const size = selectedSeatViewParticipant.seat_numbers?.length > 50 ? 'w-5 h-5 text-[8px]' : 'w-7 h-7 text-xs';
                      return (
                        <div
                          key={seatNum}
                          className={`${size} rounded flex items-center justify-center font-mono border ${bgColor} ${textColor}`}
                          title={`Row ${String.fromCharCode(65 + rowIndex)}, Seat ${seatNum}`}
                        >
                          {seatNum}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            {/* Summary */}
            <div className="mt-4 pt-4 border-t grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="bg-gray-50 rounded-lg p-3 text-center">
                <p className="text-xs text-gray-500">Total Seats</p>
                <p className="font-bold text-lg">{totalSeats.toLocaleString()}</p>
              </div>
              <div className="bg-emerald-50 rounded-lg p-3 text-center">
                <p className="text-xs text-gray-500">Selected Seats</p>
                <p className="font-bold text-lg text-emerald-600">{seats.length}</p>
              </div>
              <div className="bg-gray-50 rounded-lg p-3 text-center">
                <p className="text-xs text-gray-500">Amount Paid</p>
                <p className="font-bold text-lg">ETB {amount.toLocaleString()}</p>
              </div>
              <div className="bg-blue-50 rounded-lg p-3 text-center">
                <p className="text-xs text-gray-500">Status</p>
                <p className={`font-bold text-lg ${selectedSeatViewParticipant.payment_status === 'verified' ? 'text-green-600' : 'text-yellow-600'}`}>
                  {selectedSeatViewParticipant.payment_status === 'verified' ? '✅ Verified' : '⏳ Pending'}
                </p>
              </div>
            </div>

            <div className="mt-4 text-center">
              <button
                onClick={() => setShowSeatView(false)}
                className="bg-gray-600 hover:bg-gray-700 text-white px-6 py-2 rounded-lg font-semibold transition"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  };

  // ============================================
  // BANK TRANSFERS - FIXED
  // ============================================

  async function loadBankTransfers() {
    try {
      const { data, error } = await supabase
        .from('bank_transfers')
        .select('*')
        .eq('status', 'pending')
        .order('created_at', { ascending: false });

      if (error) {
        console.error('Bank transfers error:', error);
        if (isMounted.current) {
          setBankTransfers([]);
          setPendingBankTransfers(0);
        }
        return;
      }

      const transfersWithProfiles = await Promise.all((data || []).map(async (transfer) => {
        let profile = null;
        let pool = null;
        
        if (transfer.user_id) {
          const { data: profileData } = await supabase
            .from('profiles')
            .select('id, full_name, email, phone')
            .eq('id', transfer.user_id)
            .maybeSingle();
          profile = profileData;
        }
        
        if (transfer.pool_id) {
          const { data: poolData } = await supabase
            .from('pools')
            .select('id, prize_name, target_amount')
            .eq('id', transfer.pool_id)
            .maybeSingle();
          pool = poolData;
        }
        
        return { ...transfer, profiles: profile, pools: pool };
      }));

      if (isMounted.current) {
        setBankTransfers(transfersWithProfiles || []);
        setPendingBankTransfers(transfersWithProfiles?.length || 0);
      }
    } catch (error) {
      console.error('Error loading bank transfers:', error);
      if (isMounted.current) {
        setBankTransfers([]);
        setPendingBankTransfers(0);
      }
    }
  }

  async function verifyBankTransfer(transferId, userId, poolId, amount, seatNumbers, approved) {
    if (!confirm(approved ? 'Approve this payment and confirm seats?' : 'Reject this payment?')) return;
    
    const toastId = toast.loading(approved ? 'Approving payment...' : 'Rejecting payment...');
    
    try {
      if (approved) {
        await supabase
          .from('bank_transfers')
          .update({ status: 'verified', verified_at: new Date().toISOString(), verified_by: user?.id })
          .eq('id', transferId);
        
        if (seatNumbers && seatNumbers.length > 0) {
          await supabase
            .from('pool_seats')
            .update({ status: 'taken', user_id: userId })
            .in('seat_number', seatNumbers)
            .eq('pool_id', poolId);
        }
        
        await supabase
          .from('contributions')
          .insert({ 
            user_id: userId, 
            pool_id: poolId, 
            amount: amount, 
            status: 'completed', 
            payment_method: 'bank_transfer', 
            seat_numbers: seatNumbers, 
            created_at: new Date().toISOString() 
          });
        
        const { data: pool } = await supabase
          .from('pools')
          .select('current_amount')
          .eq('id', poolId)
          .single();
        
        await supabase
          .from('pools')
          .update({ current_amount: (pool?.current_amount || 0) + amount })
          .eq('id', poolId);
        
        toast.success('✅ Payment approved! Seats confirmed.', { id: toastId });
      } else {
        await supabase
          .from('bank_transfers')
          .update({ status: 'rejected', rejected_at: new Date().toISOString() })
          .eq('id', transferId);
        
        if (seatNumbers && seatNumbers.length > 0) {
          await supabase
            .from('pool_seats')
            .update({ status: 'available', user_id: null })
            .in('seat_number', seatNumbers)
            .eq('pool_id', poolId);
        }
        
        toast.success('❌ Payment rejected. Seats released.', { id: toastId });
      }
      await loadBankTransfers();
      await loadStats();
    } catch (error) { 
      console.error('Verification error:', error);
      toast.error('Failed to process payment', { id: toastId });
    }
  }

  // ============================================
  // PENDING APPROVALS - FIXED
  // ============================================

  async function loadPendingApprovals() {
    try {
      const [{ data: agents, error: agentsError }, { data: vendors, error: vendorsError }, { data: organizations, error: orgsError }] = await Promise.all([
        supabase.from('agents').select('*').eq('is_approved', false).order('created_at', { ascending: false }),
        supabase.from('vendors').select('*, profiles!user_id(full_name, email)').eq('verified', false).order('created_at', { ascending: false }),
        supabase.from('organizations').select('*, profiles!user_id(full_name, email)').eq('verified', false).order('created_at', { ascending: false })
      ]);
      
      if (agentsError) console.error('Agents error:', agentsError);
      if (vendorsError) console.error('Vendors error:', vendorsError);
      if (orgsError) console.error('Organizations error:', orgsError);
      
      if (agents && agents.length > 0) {
        const agentsWithProfiles = await Promise.all(agents.map(async (agent) => {
          const { data: profile } = await supabase
            .from('profiles')
            .select('full_name, email')
            .eq('id', agent.user_id)
            .maybeSingle();
          return { ...agent, profile };
        }));
        if (isMounted.current) setPendingAgents(agentsWithProfiles || []);
      } else { 
        if (isMounted.current) setPendingAgents([]); 
      }
      
      if (isMounted.current) {
        setPendingVendors(vendors || []);
        setPendingOrganizations(organizations || []);
      }
    } catch (error) { 
      console.error('Error loading pending approvals:', error);
      if (isMounted.current) {
        setPendingAgents([]);
        setPendingVendors([]);
        setPendingOrganizations([]);
      }
    }
  }

  // ============================================
  // OTHER FUNCTIONS (Keep existing)
  // ============================================

  async function loadMyPools() {
    try {
      const { data: pools, error } = await supabase
        .from('pools')
        .select('*')
        .eq('created_by', user?.id)
        .order('created_at', { ascending: false });
      
      if (error) {
        console.error('My pools error:', error);
        if (isMounted.current) setMyPools([]);
        return;
      }
      
      if (!isMounted.current) return;
      setMyPools(pools || []);
      
      const totalRaised = pools?.reduce((sum, p) => sum + (p.current_amount || 0), 0) || 0;
      const { data: commissions } = await supabase
        .from('commissions')
        .select('commission_amount, status')
        .eq('agent_id', user?.id);
      
      const totalCommission = commissions?.reduce((sum, c) => sum + c.commission_amount, 0) || 0;
      const pendingCommission = commissions?.filter(c => c.status === 'pending').reduce((sum, c) => sum + c.commission_amount, 0) || 0;
      
      setMyStats({ 
        total_pools: pools?.length || 0, 
        active_pools: pools?.filter(p => p.status === 'active')?.length || 0, 
        completed_pools: pools?.filter(p => p.status === 'completed')?.length || 0, 
        total_raised: totalRaised, 
        total_commission: totalCommission, 
        pending_commission: pendingCommission 
      });
    } catch (error) { 
      console.error('Error loading my pools:', error);
      if (isMounted.current) setMyPools([]);
    }
  }

  async function loadUsers() {
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100);
      
      if (error) {
        console.error('Users error:', error);
        if (isMounted.current) setUsers([]);
        return;
      }
      
      if (isMounted.current) setUsers(data || []);
    } catch (error) { 
      console.error('Error loading users:', error);
      if (isMounted.current) setUsers([]);
    }
  }

  async function loadAllPools() {
    try {
      const { data: poolsData, error: poolsError } = await supabase
        .from('pools')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100);

      if (poolsError) {
        console.error('Pools query error:', poolsError);
        if (poolsError.code === '42P01') {
          console.log('Pools table may not exist yet');
          if (isMounted.current) setAllPools([]);
          return;
        }
        if (isMounted.current) setAllPools([]);
        return;
      }

      let poolsWithCreators = [];
      if (poolsData && poolsData.length > 0) {
        const creatorIds = [...new Set(poolsData.map(p => p.created_by).filter(Boolean))];
        let profilesMap = {};
        if (creatorIds.length > 0) {
          const { data: profilesData, error: profilesError } = await supabase
            .from('profiles')
            .select('id, full_name')
            .in('id', creatorIds);
          
          if (!profilesError && profilesData) {
            profilesMap = profilesData.reduce((acc, p) => {
              acc[p.id] = p;
              return acc;
            }, {});
          }
        }

        poolsWithCreators = poolsData.map(pool => ({
          ...pool,
          profiles: pool.created_by ? profilesMap[pool.created_by] || null : null
        }));
      }

      if (isMounted.current) {
        setAllPools(poolsWithCreators || []);
      }
    } catch (error) {
      console.error('Error loading all pools:', error);
      if (isMounted.current) setAllPools([]);
    }
  }

  async function loadFeaturedPools() {
    try {
      const { data, error } = await supabase
        .from('pools')
        .select('*')
        .eq('is_featured', true)
        .eq('status', 'active')
        .order('created_at', { ascending: false })
        .limit(10);
      
      if (error) {
        console.error('Featured pools error:', error);
        if (isMounted.current) setFeaturedPools([]);
        return;
      }
      
      if (isMounted.current) setFeaturedPools(data || []);
    } catch (error) { 
      console.error('Error loading featured pools:', error);
      if (isMounted.current) setFeaturedPools([]);
    }
  }

  async function loadWithdrawalRequests() {
    try {
      const { data, error } = await supabase
        .from('withdrawals')
        .select('*, agents!agent_id(full_name, email)')
        .eq('status', 'pending')
        .order('requested_at', { ascending: false });
      
      if (error) {
        console.error('Withdrawals error:', error);
        if (isMounted.current) setWithdrawalRequests([]);
        return;
      }
      
      if (isMounted.current) setWithdrawalRequests(data || []);
    } catch (error) { 
      console.error('Error loading withdrawals:', error);
      if (isMounted.current) setWithdrawalRequests([]);
    }
  }

  async function loadDisputes() {
    try {
      const { data, error } = await supabase
        .from('disputes')
        .select('*, pool:pools(prize_name), user:profiles(full_name)')
        .eq('status', 'pending');
      
      if (error) {
        console.error('Disputes error:', error);
        if (isMounted.current) setDisputes([]);
        return;
      }
      
      if (isMounted.current) setDisputes(data || []);
    } catch (error) { 
      console.error('Error loading disputes:', error);
      if (isMounted.current) setDisputes([]);
    }
  }

  async function loadRecentActivity() {
    try {
      const [{ data: recentUsers }, { data: recentPools }, { data: recentAgents }] = await Promise.all([
        supabase.from('profiles').select('full_name, email, created_at').order('created_at', { ascending: false }).limit(3),
        supabase.from('pools').select('prize_name, status, created_at').order('created_at', { ascending: false }).limit(3),
        supabase.from('agents').select('full_name, business_name, created_at').eq('is_approved', false).order('created_at', { ascending: false }).limit(3)
      ]);
      
      const activities = [];
      (recentUsers || []).forEach(u => { 
        activities.push({ action: `New user registered: ${u.full_name || u.email}`, date: u.created_at, icon: '👤' }); 
      });
      (recentPools || []).forEach(p => { 
        activities.push({ action: `New pool created: "${p.prize_name}" (${p.status})`, date: p.created_at, icon: '🏊' }); 
      });
      (recentAgents || []).forEach(a => { 
        activities.push({ action: `New agent application: ${a.full_name} - ${a.business_name}`, date: a.created_at, icon: '🤝' }); 
      });
      
      activities.sort((a, b) => new Date(b.date) - new Date(a.date));
      if (isMounted.current) setRecentActivity(activities.slice(0, 5));
    } catch (error) { 
      console.error('Error loading recent activity:', error);
      if (isMounted.current) setRecentActivity([]);
    }
  }

  async function loadCharityData() {
    try {
      const { data, error } = await supabase
        .from('charity_transactions')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(20);
      
      if (error) {
        console.error('Charity data error:', error);
        if (isMounted.current) setCharityTransactions([]);
        return;
      }
      
      if (isMounted.current) setCharityTransactions(data || []);
    } catch (error) { 
      console.error('Error loading charity data:', error);
      if (isMounted.current) setCharityTransactions([]);
    }
  }

  // ============================================
  // ACTION FUNCTIONS
  // ============================================

  async function verifyAgent(agentId, approved, rejectionReason = null) {
    try {
      const { data: agent } = await supabase
        .from('agents')
        .select('user_id, full_name, email')
        .eq('id', agentId)
        .maybeSingle();
      
      if (approved) {
        await supabase
          .from('agents')
          .update({ 
            is_approved: true, 
            approved_at: new Date().toISOString(), 
            approved_by: user?.id, 
            status: 'active' 
          })
          .eq('id', agentId);
        
        if (agent) {
          await supabase
            .from('notifications')
            .insert({ 
              user_id: agent.user_id, 
              title: '🎉 Agent Application Approved!', 
              message: `Congratulations ${agent.full_name}! Your agent application has been approved.`, 
              type: 'agent_approval', 
              created_at: new Date().toISOString() 
            });
        }
        toast.success('Agent approved successfully');
      } else {
        await supabase
          .from('agents')
          .update({ 
            is_approved: false, 
            status: 'rejected', 
            rejection_reason: rejectionReason, 
            rejected_at: new Date().toISOString() 
          })
          .eq('id', agentId);
        
        if (agent) {
          await supabase
            .from('notifications')
            .insert({ 
              user_id: agent.user_id, 
              title: 'Agent Application Update', 
              message: `Dear ${agent.full_name}, your agent application has been reviewed. ${rejectionReason ? `Reason: ${rejectionReason}` : 'Please contact support.'}`, 
              type: 'agent_rejection', 
              created_at: new Date().toISOString() 
            });
        }
        toast.success('Agent rejected');
      }
      await loadPendingApprovals();
      await loadStats();
    } catch (error) { 
      console.error('Agent approval error:', error); 
      toast.error('Failed to process agent application'); 
    }
  }

  async function verifyVendor(vendorId, approved, rejectionReason = null) {
    try {
      const { data: vendor } = await supabase
        .from('vendors')
        .select('user_id, business_name')
        .eq('id', vendorId)
        .maybeSingle();
      
      if (approved) {
        await supabase
          .from('vendors')
          .update({ 
            verified: true, 
            verified_at: new Date().toISOString(), 
            verified_by: user?.id, 
            status: 'active' 
          })
          .eq('id', vendorId);
        
        await supabase
          .from('profiles')
          .update({ role: 'vendor', user_type: 'vendor' })
          .eq('id', vendor.user_id);
        
        await supabase
          .from('notifications')
          .insert({ 
            user_id: vendor.user_id, 
            title: '🎉 Vendor Application Approved!', 
            message: `Congratulations! Your vendor application for "${vendor.business_name}" has been approved.`, 
            type: 'vendor_approval', 
            created_at: new Date().toISOString() 
          });
        
        toast.success('Vendor approved successfully');
      } else {
        await supabase
          .from('vendors')
          .update({ 
            verified: false, 
            status: 'rejected', 
            rejection_reason: rejectionReason, 
            rejected_at: new Date().toISOString() 
          })
          .eq('id', vendorId);
        
        await supabase
          .from('notifications')
          .insert({ 
            user_id: vendor.user_id, 
            title: 'Vendor Application Update', 
            message: `Your vendor application for "${vendor.business_name}" has been reviewed. ${rejectionReason ? `Reason: ${rejectionReason}` : 'Please contact support.'}`, 
            type: 'vendor_rejection', 
            created_at: new Date().toISOString() 
          });
        
        toast.success('Vendor rejected');
      }
      await loadPendingApprovals();
      await loadStats();
    } catch (error) { 
      console.error('Vendor approval error:', error); 
      toast.error('Failed to process vendor application'); 
    }
  }

  async function verifyOrganization(orgId, approved, rejectionReason = null) {
    try {
      const { data: org } = await supabase
        .from('organizations')
        .select('user_id, business_name')
        .eq('id', orgId)
        .maybeSingle();
      
      if (approved) {
        await supabase
          .from('organizations')
          .update({ 
            verified: true, 
            verified_at: new Date().toISOString(), 
            verified_by: user?.id, 
            status: 'active' 
          })
          .eq('id', orgId);
        
        await supabase
          .from('profiles')
          .update({ role: 'organization', user_type: 'organization' })
          .eq('id', org.user_id);
        
        await supabase
          .from('notifications')
          .insert({ 
            user_id: org.user_id, 
            title: '🎉 Organization Application Approved!', 
            message: `Congratulations! Your organization "${org.business_name}" has been approved.`, 
            type: 'organization_approval', 
            created_at: new Date().toISOString() 
          });
        
        toast.success('Organization approved successfully');
      } else {
        await supabase
          .from('organizations')
          .update({ 
            verified: false, 
            status: 'rejected', 
            rejection_reason: rejectionReason, 
            rejected_at: new Date().toISOString() 
          })
          .eq('id', orgId);
        
        await supabase
          .from('notifications')
          .insert({ 
            user_id: org.user_id, 
            title: 'Organization Application Update', 
            message: `Your organization application for "${org.business_name}" has been reviewed. ${rejectionReason ? `Reason: ${rejectionReason}` : 'Please contact support.'}`, 
            type: 'organization_rejection', 
            created_at: new Date().toISOString() 
          });
        
        toast.success('Organization rejected');
      }
      await loadPendingApprovals();
      await loadStats();
    } catch (error) { 
      console.error('Organization approval error:', error); 
      toast.error('Failed to process organization application'); 
    }
  }

  async function processWithdrawal(requestId, approved) {
    if (!confirm(approved ? 'Approve and pay this withdrawal?' : 'Reject this withdrawal request?')) return;
    try {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session?.access_token) throw new Error('Please sign in again');
      const response = await fetch('/api/admin/withdrawals/process', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + session.access_token
        },
        body: JSON.stringify({ withdrawalId: requestId, approved })
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || 'Withdrawal processing failed');
      toast.success(approved ? 'Withdrawal approved and commissions settled' : 'Withdrawal rejected; balance released');
      await loadWithdrawalRequests();
    } catch (error) {
      console.error('Withdrawal processing failed:', error);
      toast.error(error.message || 'Failed to process withdrawal');
    }
  }

  async function resolveDispute(disputeId, resolution) {
    try {
      await supabase
        .from('disputes')
        .update({ status: 'resolved', resolved_at: new Date().toISOString(), resolution_notes: resolution })
        .eq('id', disputeId);
      
      toast.success('Dispute resolved');
      loadDisputes();
    } catch (error) { 
      toast.error('Failed to resolve dispute'); 
    }
  }

  async function updateUserRole(userId, newRole) {
    try {
      await supabase
        .from('profiles')
        .update({ role: newRole, user_type: newRole })
        .eq('id', userId);
      
      toast.success('User role updated');
      loadUsers();
      loadStats();
    } catch (error) { 
      toast.error('Failed to update user role'); 
    }
  }

  async function toggleUserBan(userId, isBanned) {
    try {
      await supabase
        .from('profiles')
        .update({ is_banned: !isBanned, banned_at: !isBanned ? new Date() : null })
        .eq('id', userId);
      
      toast.success(`User ${!isBanned ? 'banned' : 'unbanned'}`);
      loadUsers();
    } catch (error) { 
      toast.error('Failed to toggle user ban'); 
    }
  }

  async function togglePoolStatus(poolId, currentStatus) {
    const newStatus = currentStatus === 'active' ? 'paused' : 'active';
    try {
      await supabase
        .from('pools')
        .update({ status: newStatus })
        .eq('id', poolId);
      
      toast.success(`Pool ${newStatus === 'active' ? 'activated' : 'paused'}`);
      loadAllPools();
      loadStats();
    } catch (error) { 
      toast.error('Failed to update pool status'); 
    }
  }

  async function toggleFeaturedPool(poolId, isFeatured) {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error('Please sign in again');
      const response = await fetch('/api/pools/feature', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
        body: JSON.stringify({ poolId, featured: !isFeatured, featureNote: 'Featured by Platform Admin' })
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || 'Feature update failed');
      toast.success(`Pool ${!isFeatured ? 'featured' : 'removed'}`);
      loadAllPools();
      loadFeaturedPools();
    } catch (error) {
      console.error('Pool feature update failed:', error);
      toast.error(error.message || 'Failed to update featured status');
    }
  }

  async function deletePool(poolId) {
    if (!confirm('Are you sure? This cannot be undone.')) return;
    try {
      await supabase
        .from('pools')
        .delete()
        .eq('id', poolId);
      
      toast.success('Pool deleted');
      loadAllPools();
      loadStats();
      loadMyPools();
    } catch (error) { 
      toast.error('Failed to delete pool'); 
    }
  }

  async function createMerkatoPool() {
    if (!newMerkatoPool.tier) { 
      toast.error('Please select a tier'); 
      return; 
    }
    
    const config = tierConfig[newMerkatoPool.tier];
    setLoading(true);
    try {
      const { data: existingActive, error: existingError } = await supabase
        .from('merkato_vip_pools')
        .select('id')
        .eq('tier', newMerkatoPool.tier)
        .eq('status', 'active')
        .limit(1);
      if (existingError) throw existingError;
      if (existingActive?.length) {
        throw new Error('An active pool already exists for this tier. Pause or complete it before creating another one.');
      }

      const rates = commissionPrograms.merkato_vip || { total: 20, creator: 0, platform: 20 };
      const totalRate = Number(rates.total);
      const creatorRate = 0;
      const platformRate = totalRate;
      if (!Number.isFinite(totalRate) || totalRate < 0 || totalRate > 100) {
        throw new Error('Merkato VIP commission settings are invalid.');
      }
      const grossCommission = Math.round(config.prize * totalRate) / 100;
      const requiredCollection = (config.prize + grossCommission) / 0.98;
      const totalSeats = Math.ceil(requiredCollection / config.contribution);

      let drawDate = new Date();
      if (newMerkatoPool.tier === 'daily') {
        drawDate.setDate(drawDate.getDate() + 1);
      } else if (newMerkatoPool.tier === 'weekly') {
        drawDate.setDate(drawDate.getDate() + (7 - drawDate.getDay()));
      } else {
        drawDate.setMonth(drawDate.getMonth() + 1);
        drawDate.setDate(1);
      }
      
      const [hours, minutes] = newMerkatoPool.draw_time.split(':');
      drawDate.setHours(parseInt(hours), parseInt(minutes), 0, 0);
      
      const { error: insertError } = await supabase
        .from('merkato_vip_pools')
        .insert({
          tier: newMerkatoPool.tier,
          name: config.name,
          contribution_amount: config.contribution,
          prize_amount: config.prize,
          total_seats: totalSeats,
          commission_total_rate: totalRate,
          commission_creator_rate: creatorRate,
          commission_platform_rate: platformRate,
          winner_count: config.winnerCount,
          draw_time: drawDate.toISOString(),
          draw_frequency: newMerkatoPool.tier,
          status: 'active'
        });
      if (insertError) throw insertError;
      
      toast.success(`${config.name} pool created successfully!`);
      setShowMerkatoModal(false);
      setNewMerkatoPool({ tier: 'daily', contribution_amount: 500, prize_amount: 1000000, draw_time: '20:00' });
      await loadMerkatoData();
    } catch (error) { 
      console.error('Create Merkato pool error:', error); 
      toast.error('Failed to create pool'); 
    } finally { 
      setLoading(false); 
    }
  }

  async function updateMerkatoPool() {
    if (!editMerkatoData.id) { 
      toast.error('No pool selected'); 
      return; 
    }
    
    setLoading(true);
    try {
      await supabase
        .from('merkato_vip_pools')
        .update({ 
          contribution_amount: editMerkatoData.contribution_amount, 
          prize_amount: editMerkatoData.prize_amount, 
          draw_time: editMerkatoData.draw_time, 
          name: editMerkatoData.name, 
          updated_at: new Date().toISOString() 
        })
        .eq('id', editMerkatoData.id);
      
      toast.success('Merkato pool updated successfully!');
      setShowEditMerkatoModal(false);
      setEditingMerkatoPool(null);
      await loadMerkatoData();
    } catch (error) { 
      console.error('Update Merkato pool error:', error); 
      toast.error('Failed to update pool'); 
    } finally { 
      setLoading(false); 
    }
  }

  async function createAnnouncement() {
    const title = newAnnouncement.title.trim();
    const message = newAnnouncement.message.trim();
    if (!title || !message) {
      toast.error('Please enter both an announcement title and message.');
      return;
    }

    try {
      const { data, error } = await supabase
        .from('announcements')
        .insert({
          title,
          message,
          type: 'info',
          target_audience: newAnnouncement.target_audience || 'all',
          created_by: user?.id || null,
          is_active: true
        })
        .select('id')
        .single();

      if (error) throw error;
      if (!data?.id) throw new Error('The announcement was not confirmed as saved.');

      toast.success('Announcement published. It should now appear on the homepage for the selected audience.');
      setShowAnnouncementModal(false);
      setNewAnnouncement({ title: '', message: '', target_audience: 'all' });
    } catch (error) {
      console.error('Announcement creation failed:', error);
      toast.error(error.message || 'Failed to publish announcement. Please try again.');
    }
  }

  async function handlePoolImageUpload(e) {
    const file = e.target.files[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) { 
      toast.error('Please upload an image file'); 
      return; 
    }
    if (file.size > 5 * 1024 * 1024) { 
      toast.error('Image must be less than 5MB'); 
      return; 
    }
    
    setUploading(true);
    const fileExt = file.name.split('.').pop();
    const fileName = `pool-${Date.now()}.${fileExt}`;
    const filePath = `pools/${fileName}`;
    
    const { error } = await supabase.storage
      .from('pool-images')
      .upload(filePath, file);
    
    if (error) { 
      console.error('Upload error:', error); 
      toast.error('Upload failed.'); 
      setUploading(false); 
      return; 
    }
    
    const { data: { publicUrl } } = supabase.storage
      .from('pool-images')
      .getPublicUrl(filePath);
    
    if (isMounted.current) { 
      setNewPool({ ...newPool, image_url: publicUrl }); 
      setUploading(false); 
    }
    toast.success('Image uploaded');
  }

  async function createAdminPool() {
    if (!newPool.prize_name || !newPool.prize_description || !newPool.target_amount || !newPool.end_date ||
        !newPool.banner_url || !newPool.prize_fulfillment_date) {
      toast.error('Complete the prize, banner, cash-equivalent and fulfillment details');
      return;
    }
    setLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error('Please sign in again');
      const response = await fetch('/api/pools/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
        body: JSON.stringify({
          prize_name: newPool.prize_name,
          prize_description: newPool.prize_description,
          description: newPool.description,
          target_amount: Number(newPool.target_amount),
          contribution_amount: Number(newPool.entry_fee),
          cash_equivalent_value: Number(newPool.cash_equivalent_value || newPool.target_amount),
          prize_fulfillment_date: newPool.prize_fulfillment_date,
          number_of_winners: Number(newPool.number_of_winners || 1),
          category: newPool.category || 'regular',
          city: newPool.city,
          image_url: newPool.image_url,
          banner_url: newPool.banner_url,
          end_date: newPool.end_date.slice(0,10)
        })
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || 'Pool creation failed');
      if (newPool.is_featured) {
        const featureResponse = await fetch('/api/pools/feature', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
          body: JSON.stringify({ poolId: result.pool.id, featured: true, featureNote: 'Created and featured by Platform Admin' })
        });
        if (!featureResponse.ok) toast.error('Pool created, but feature placement could not be saved');
      }
      toast.success('Pool created with published prize and financial terms');
      setShowPoolModal(false);
      setNewPool({
        prize_name: '', prize_description: '', description: '', target_amount: '', cash_equivalent_value: '',
        prize_fulfillment_date: '', number_of_winners: 1, entry_fee: '10', ticket_price: '5', banner_url: '',
        start_date: new Date().toISOString().slice(0, 16), end_date: '', image_url: '', is_featured: true,
        category: 'regular', city: ''
      });
      loadAllPools(); loadFeaturedPools(); loadStats(); loadMyPools(); loadRecentActivity();
    } catch (error) {
      console.error('Admin pool creation failed:', error);
      toast.error(error.message || 'Failed to create pool');
    } finally {
      setLoading(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-red-600"></div>
      </div>
    );
  }

  const totalPending = (pendingBankTransfers || 0) + 
    (cityVipParticipants?.filter(p => p.payment_status === 'pending_verification')?.length || 0) +
    (merkatoParticipants?.filter(p => p.payment_status === 'pending_verification')?.length || 0) +
    (regularParticipants?.filter(p => p.payment_status === 'pending_verification')?.length || 0) +
    (pendingAgents?.length || 0) +
    (pendingVendors?.length || 0) +
    (pendingOrganizations?.length || 0) +
    (disputes?.length || 0) +
    (withdrawalRequests?.length || 0) +
    (creatorStats.pending || 0);

  return (
    <AdminLayout
      title="Admin Command Center"
      subtitle={`${totalPending} items pending review`}
      icon="👑"
      user={user}
      profile={profile}
      activeTab={activeTab}
      show3D={false}
    >
      <div className="mb-4 flex flex-wrap justify-end gap-2">
        <button type="button" onClick={() => router.push('/admin/shop-payments')} className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800">
          Shop Ticket Payments
        </button>
        <button type="button" onClick={() => router.push('/admin/shop-fees')} className="rounded-lg bg-amber-700 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-800">
          Shop Platform Fees
        </button>
        <button
          type="button"
          onClick={configureTelegramWebhook}
          className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700"
        >
          Configure Telegram Login
        </button>
      </div>
      {/* Quick Stats - Pending Items Summary */}
      <div className="grid grid-cols-2 md:grid-cols-5 lg:grid-cols-6 gap-3 mb-6">
        <div className="bg-yellow-50 rounded-xl p-3 text-center border border-yellow-200">
          <p className="text-2xl font-bold text-yellow-600">{pendingBankTransfers || 0}</p>
          <p className="text-xs text-gray-500">🏦 Bank Transfers</p>
        </div>
        <div className="bg-purple-50 rounded-xl p-3 text-center border border-purple-200">
          <p className="text-2xl font-bold text-purple-600">
            {(cityVipParticipants?.filter(p => p.payment_status === 'pending_verification')?.length || 0) +
             (merkatoParticipants?.filter(p => p.payment_status === 'pending_verification')?.length || 0) +
             (regularParticipants?.filter(p => p.payment_status === 'pending_verification')?.length || 0)}
          </p>
          <p className="text-xs text-gray-500">💳 Pending Payments</p>
        </div>
        <div className="bg-blue-50 rounded-xl p-3 text-center border border-blue-200">
          <p className="text-2xl font-bold text-blue-600">
            {(pendingAgents?.length || 0) + (pendingVendors?.length || 0) + (pendingOrganizations?.length || 0)}
          </p>
          <p className="text-xs text-gray-500">📝 Approvals</p>
        </div>
        <div className="bg-pink-50 rounded-xl p-3 text-center border border-pink-200">
          <p className="text-2xl font-bold text-pink-600">{creatorStats.pending || 0}</p>
          <p className="text-xs text-gray-500">👑 Creator Apps</p>
        </div>
        <div className="bg-red-50 rounded-xl p-3 text-center border border-red-200">
          <p className="text-2xl font-bold text-red-600">{disputes?.length || 0}</p>
          <p className="text-xs text-gray-500">⚖️ Disputes</p>
        </div>
        <div className="bg-orange-50 rounded-xl p-3 text-center border border-orange-200">
          <p className="text-2xl font-bold text-orange-600">{withdrawalRequests?.length || 0}</p>
          <p className="text-xs text-gray-500">💰 Withdrawals</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="border-b bg-white sticky top-0 z-10 overflow-x-auto">
        <div className="flex gap-1 min-w-max">
          <button onClick={() => setActiveTab('overview')} className={`px-4 py-3 font-semibold ${activeTab === 'overview' ? 'border-b-2 border-red-600 text-red-600' : 'text-gray-500'}`}>📊 Overview</button>
          <button onClick={() => setActiveTab('my-pools')} className={`px-4 py-3 font-semibold ${activeTab === 'my-pools' ? 'border-b-2 border-red-600 text-red-600' : 'text-gray-500'}`}>🎯 My Pools (20%)</button>
          <button onClick={() => setActiveTab('merkato')} className={`px-4 py-3 font-semibold ${activeTab === 'merkato' ? 'border-b-2 border-yellow-600 text-yellow-600' : 'text-gray-500'}`}>🏪 Merkato VIP</button>
          <button onClick={() => setActiveTab('city-vip')} className={`px-4 py-3 font-semibold ${activeTab === 'city-vip' ? 'border-b-2 border-gray-600 text-gray-600' : 'text-gray-500'}`}>🏙️ City VIP</button>
          <button onClick={() => setActiveTab('regular')} className={`px-4 py-3 font-semibold ${activeTab === 'regular' ? 'border-b-2 border-green-600 text-green-600' : 'text-gray-500'}`}>🎯 Regular Pools</button>
          <button onClick={() => setActiveTab('users')} className={`px-4 py-3 font-semibold ${activeTab === 'users' ? 'border-b-2 border-red-600 text-red-600' : 'text-gray-500'}`}>👥 Users</button>
          <button onClick={() => setActiveTab('pools')} className={`px-4 py-3 font-semibold ${activeTab === 'pools' ? 'border-b-2 border-red-600 text-red-600' : 'text-gray-500'}`}>🌊 All Pools</button>
          <button onClick={() => setActiveTab('approvals')} className={`px-4 py-3 font-semibold ${activeTab === 'approvals' ? 'border-b-2 border-red-600 text-red-600' : 'text-gray-500'}`}>📝 Approvals</button>
          <button onClick={() => setActiveTab('creator-applications')} className={`px-4 py-3 font-semibold ${activeTab === 'creator-applications' ? 'border-b-2 border-pink-600 text-pink-600' : 'text-gray-500'}`}>👑 Creator Apps</button>
          <button onClick={() => setActiveTab('withdrawals')} className={`px-4 py-3 font-semibold ${activeTab === 'withdrawals' ? 'border-b-2 border-red-600 text-red-600' : 'text-gray-500'}`}>💰 Withdrawals</button>
          <button onClick={() => setActiveTab('bank-transfers')} className={`px-4 py-3 font-semibold ${activeTab === 'bank-transfers' ? 'border-b-2 border-yellow-600 text-yellow-600' : 'text-gray-500'}`}>🏦 Bank Transfers</button>
          <button onClick={() => setActiveTab('finance')} className={`px-4 py-3 font-semibold ${activeTab === 'finance' ? 'border-b-2 border-red-600 text-red-600' : 'text-gray-500'}`}>💰 Finance</button>
          <button onClick={() => setActiveTab('disputes')} className={`px-4 py-3 font-semibold ${activeTab === 'disputes' ? 'border-b-2 border-red-600 text-red-600' : 'text-gray-500'}`}>⚖️ Disputes</button>
          <button onClick={() => setActiveTab('settings')} className={`px-4 py-3 font-semibold ${activeTab === 'settings' ? 'border-b-2 border-red-600 text-red-600' : 'text-gray-500'}`}>⚙️ Settings</button>
        </div>
      </div>

      <div className="py-6">
        {/* Overview Tab */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-3">
              <div className="bg-white rounded-xl p-3 text-center shadow-sm"><p className="text-2xl font-bold text-blue-600">{stats.total_users}</p><p className="text-xs text-gray-500">Users</p></div>
              <div className="bg-white rounded-xl p-3 text-center shadow-sm"><p className="text-2xl font-bold text-yellow-600">{stats.total_agents}</p><p className="text-xs text-gray-500">Agents</p></div>
              <div className="bg-white rounded-xl p-3 text-center shadow-sm"><p className="text-2xl font-bold text-purple-600">{stats.total_vendors}</p><p className="text-xs text-gray-500">Vendors</p></div>
              <div className="bg-white rounded-xl p-3 text-center shadow-sm"><p className="text-2xl font-bold text-cyan-600">{stats.total_organizations}</p><p className="text-xs text-gray-500">Orgs</p></div>
              <div className="bg-white rounded-xl p-3 text-center shadow-sm"><p className="text-2xl font-bold text-green-600">{stats.total_pools}</p><p className="text-xs text-gray-500">Pools</p></div>
              <div className="bg-white rounded-xl p-3 text-center shadow-sm"><p className="text-2xl font-bold text-emerald-600">{stats.active_pools}</p><p className="text-xs text-gray-500">Active</p></div>
              <div className="bg-white rounded-xl p-3 text-center shadow-sm"><p className="text-2xl font-bold text-orange-600">{stats.pending_pools}</p><p className="text-xs text-gray-500">Pending</p></div>
              <div className="bg-gradient-to-r from-red-500 to-pink-500 rounded-xl p-3 text-center text-white shadow-sm"><p className="text-2xl font-bold">{stats.lives_impacted}</p><p className="text-xs">Lives Saved</p></div>
            </div>
            
            <div className="grid md:grid-cols-3 gap-6">
              <div className="bg-white rounded-xl shadow-md p-6">
                <h3 className="font-bold text-lg mb-4">💰 Financial Summary</h3>
                <div className="space-y-3">
                  <div className="flex justify-between border-b pb-2"><span className="text-gray-600">Total Volume:</span><span className="font-bold">ETB {stats.total_volume.toLocaleString()}</span></div>
                  <div className="flex justify-between border-b pb-2"><span className="text-gray-600">Platform Revenue (10%):</span><span className="font-bold text-blue-600">ETB {stats.platform_revenue.toLocaleString()}</span></div>
                  <div className="flex justify-between border-b pb-2"><span className="text-gray-600">Commission Paid:</span><span className="font-bold text-yellow-600">ETB {stats.total_commission_paid.toLocaleString()}</span></div>
                  <div className="flex justify-between"><span className="text-gray-600">Charity Fund (2%):</span><span className="font-bold text-pink-600">ETB {Math.floor(stats.charity_total).toLocaleString()}</span></div>
                </div>
              </div>
              
              <div className="bg-white rounded-xl shadow-md p-6">
                <h3 className="font-bold text-lg mb-4">👑 Admin's Personal Stats (20%)</h3>
                <div className="grid grid-cols-3 gap-4 text-center">
                  <div><p className="text-2xl font-bold text-red-600">{myStats.total_pools}</p><p className="text-xs text-gray-500">My Pools</p></div>
                  <div><p className="text-2xl font-bold text-green-600">{myStats.active_pools}</p><p className="text-xs text-gray-500">Active</p></div>
                  <div><p className="text-2xl font-bold text-yellow-600">ETB {myStats.total_commission.toLocaleString()}</p><p className="text-xs text-gray-500">Commission</p></div>
                </div>
              </div>
              
              <div className="bg-gradient-to-r from-yellow-500 to-orange-600 rounded-xl shadow-md p-6 text-white">
                <h3 className="font-bold text-lg mb-4">🏪 Merkato VIP Program</h3>
                <div className="grid grid-cols-2 gap-3 text-center">
                  <div><p className="text-2xl font-bold">{merkatoStats.total_participants}</p><p className="text-xs opacity-90">Participants</p></div>
                  <div><p className="text-2xl font-bold">ETB {(merkatoStats.total_collected / 1000000).toFixed(1)}M</p><p className="text-xs opacity-90">Collected</p></div>
                  <div><p className="text-2xl font-bold">{merkatoStats.pending_verification}</p><p className="text-xs opacity-90">Pending Verify</p></div>
                  <div><p className="text-2xl font-bold">{merkatoStats.pending_draws}</p><p className="text-xs opacity-90">Pending Draws</p></div>
                </div>
              </div>
            </div>

            <div className="bg-white rounded-xl shadow-md p-6">
              <h3 className="font-bold text-lg mb-3">📋 Recent Platform Activity</h3>
              <div className="space-y-2">
                {recentActivity.length === 0 ? (
                  <p className="text-gray-400 text-center py-4">No recent activity</p>
                ) : (
                  recentActivity.map((activity, idx) => (
                    <div key={idx} className="flex items-center gap-3 p-2 border-b border-gray-100">
                      <span className="text-xl">{activity.icon}</span>
                      <div className="flex-1">
                        <p className="text-sm text-gray-700">{activity.action}</p>
                        <p className="text-xs text-gray-400">{new Date(activity.date).toLocaleString()}</p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* My Pools Tab */}
        {activeTab === 'my-pools' && (
          <div className="bg-white rounded-xl shadow-md overflow-hidden">
            <div className="px-6 py-4 bg-gray-50 border-b flex justify-between items-center">
              <h2 className="font-bold text-lg">💰 My Personal Pools (20% Commission)</h2>
              <button onClick={() => setRegularModalMode('create')} className="bg-red-600 text-white px-4 py-1 rounded-full text-sm">+ Create</button>
            </div>
            <div className="p-6">
              {myPools.length === 0 ? (
                <div className="text-center py-8">
                  <p className="text-gray-400">No pools created yet</p>
                  <button onClick={() => setRegularModalMode('create')} className="mt-2 text-red-600">Create your first pool →</button>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead className="bg-gray-50">
                      <tr>
                        <th className="px-4 py-3 text-left">Prize</th>
                        <th className="px-4 py-3 text-left">Target</th>
                        <th className="px-4 py-3 text-left">Raised</th>
                        <th className="px-4 py-3 text-left">Your 20%</th>
                        <th className="px-4 py-3 text-left">Status</th>
                        <th className="px-4 py-3 text-left">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {myPools.map(pool => (
                        <tr key={pool.id} className="border-b hover:bg-gray-50">
                          <td className="px-4 py-3 font-medium">{pool.prize_name}</td>
                          <td className="px-4 py-3">ETB {pool.target_amount?.toLocaleString()}</td>
                          <td className="px-4 py-3">ETB {pool.current_amount?.toLocaleString()}</td>
                          <td className="px-4 py-3 font-bold text-green-600">ETB {((pool.target_amount || 0) * 0.20).toLocaleString()}</td>
                          <td className="px-4 py-3"><span className={`px-2 py-1 rounded-full text-xs ${pool.status === 'active' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-700'}`}>{pool.status}</span></td>
                          <td className="px-4 py-3"><Link href={`/pools/${pool.id}`} className="text-red-600 text-sm hover:underline">View</Link></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Merkato VIP Tab with Seat View */}
        {activeTab === 'merkato' && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
              <div className="bg-gradient-to-r from-yellow-500 to-orange-600 rounded-xl p-4 text-white text-center"><p className="text-2xl font-bold">{merkatoStats.total_participants}</p><p className="text-sm opacity-90">Total Participants</p></div>
              <div className="bg-gradient-to-r from-purple-500 to-pink-600 rounded-xl p-4 text-white text-center"><p className="text-2xl font-bold">ETB {(merkatoStats.total_collected / 1000000).toFixed(1)}M</p><p className="text-sm opacity-90">Total Collected</p></div>
              <div className="bg-gradient-to-r from-green-500 to-teal-600 rounded-xl p-4 text-white text-center"><p className="text-2xl font-bold">ETB {(merkatoStats.total_paid_out / 1000000).toFixed(1)}M</p><p className="text-sm opacity-90">Paid Out</p></div>
              <div className="bg-gradient-to-r from-red-500 to-rose-600 rounded-xl p-4 text-white text-center"><p className="text-2xl font-bold">{merkatoStats.pending_draws}</p><p className="text-sm opacity-90">Pending Draws</p></div>
              <div className="bg-gradient-to-r from-blue-500 to-cyan-600 rounded-xl p-4 text-white text-center"><p className="text-2xl font-bold">{merkatoStats.pending_verification}</p><p className="text-sm opacity-90">Pending Verify</p></div>
            </div>

            <div className="bg-white rounded-xl shadow-md overflow-hidden">
              <div className="px-6 py-4 bg-gray-50 border-b flex justify-between items-center">
                <h2 className="font-bold text-lg">🏪 Merkato VIP Pools</h2>
                <button onClick={() => setShowMerkatoModal(true)} className="bg-yellow-600 text-white px-4 py-1 rounded-full text-sm">+ Create Pool</button>
              </div>
              <div className="p-4">
                {merkatoPools.length === 0 ? (
                  <p className="text-gray-400 text-center py-8">No Merkato pools created yet</p>
                ) : (
                  <div className="space-y-3">
                    {merkatoPools.map(pool => {
                      const colors = pool.tier === 'daily' ? 'from-yellow-500 to-orange-600' : pool.tier === 'weekly' ? 'from-purple-500 to-pink-600' : 'from-green-600 to-teal-700';
                      const icon = pool.tier === 'daily' ? '⭐' : pool.tier === 'weekly' ? '🏆' : '👑';
                      return (
                        <div key={pool.id} className={`bg-gradient-to-r ${colors} rounded-lg p-4 text-white`}>
                          <div className="flex justify-between items-center flex-wrap gap-3">
                            <div className="flex items-center gap-3">
                              <span className="text-3xl">{icon}</span>
                              <div>
                                <div className="font-bold text-lg">{pool.name}</div>
                                <div className="text-xs opacity-90">{pool.tier === 'daily' ? 'Daily (1M)' : pool.tier === 'weekly' ? 'Weekly (10M)' : 'Monthly (40M)'}</div>
                              </div>
                            </div>
                            <div className="grid grid-cols-3 gap-4 text-center text-sm">
                              <div><p className="text-xs opacity-75">Entry Fee</p><p className="font-bold">ETB {pool.contribution_amount?.toLocaleString()}</p></div>
                              <div><p className="text-xs opacity-75">Prize</p><p className="font-bold">ETB {pool.prize_amount?.toLocaleString()}</p></div>
                              <div><p className="text-xs opacity-75">Total Seats</p><p className="font-bold">{Number(pool.total_seats || 0).toLocaleString()}</p></div>
                            </div>
                            <div className="flex gap-2">
                              <button onClick={() => { setSelectedMerkatoData(pool); setMerkatoModalMode('edit'); }} className="bg-white/20 hover:bg-white/30 text-white px-3 py-1 rounded-lg text-sm transition">✏️ Edit</button>
                              <Link href={`/admin/draw-winner?pool=${pool.id}`} className="bg-purple-600 text-white px-3 py-1 rounded text-sm">Draw Winner</Link>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Merkato VIP Participants with Seat View */}
            <div className="bg-white rounded-xl shadow-md overflow-hidden">
              <div className="px-6 py-4 bg-gray-50 border-b flex justify-between items-center">
                <h2 className="font-bold text-lg">👥 Merkato VIP Participants</h2>
                <div className="flex gap-2">
                  <span className="bg-yellow-100 text-yellow-800 px-3 py-1 rounded-full text-sm font-semibold">
                    {merkatoParticipants?.filter(p => p.payment_status === 'pending_verification')?.length || 0} Pending
                  </span>
                  <button onClick={loadMerkatoData} className="bg-blue-600 text-white px-3 py-1 rounded-lg text-sm hover:bg-blue-700">🔄 Refresh</button>
                </div>
              </div>
              <div className="p-4">
                {merkatoParticipants.length === 0 ? (
                  <div className="text-center py-12">
                    <div className="text-5xl mb-3">🏪</div>
                    <p className="text-gray-500">No Merkato VIP participants yet</p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {merkatoParticipants.slice(0, 20).map((participant) => (
                      <div key={participant.id} className={`border rounded-lg p-4 ${participant.payment_status === 'verified' ? 'border-green-200 bg-green-50/30' : participant.payment_status === 'pending_verification' ? 'border-yellow-200 bg-yellow-50/30' : 'border-gray-200'}`}>
                        <div className="flex flex-wrap justify-between items-start gap-4">
                          <div className="space-y-1 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-2xl">🏪</span>
                              <span className="font-semibold">{participant.user_name || 'Anonymous'}</span>
                              <span className={`text-xs px-2 py-0.5 rounded-full ${participant.payment_status === 'verified' ? 'bg-green-100 text-green-700' : participant.payment_status === 'pending_verification' ? 'bg-yellow-100 text-yellow-700' : 'bg-gray-100 text-gray-700'}`}>
                                {participant.payment_status === 'verified' ? '✓ Verified' : participant.payment_status === 'pending_verification' ? '⏳ Pending' : 'Pending Payment'}
                              </span>
                              <span className="text-xs bg-purple-100 text-purple-700 px-2 py-0.5 rounded-full capitalize">{participant.tier}</span>
                            </div>
                            <p className="text-sm text-gray-500">{participant.user_email}</p>
                            <p className="text-sm">🎟️ Seats: <span className="font-mono font-semibold">{participant.seat_numbers?.join(', ') || 'N/A'}</span></p>
                            <p className="text-sm font-bold text-green-600">💰 ETB {participant.contribution_amount?.toLocaleString()}</p>
                            <p className="text-xs text-gray-400">🎫 Ticket: {participant.ticket_number}</p>
                            <p className="text-xs text-gray-400">📅 Submitted: {new Date(participant.created_at).toLocaleString()}</p>
                          </div>
                          <div className="flex flex-col gap-2">
                            {participant.payment_proof_url && (
                              <button onClick={() => openApplicationDocument(participant.payment_proof_url, 'payment-proofs')} className="bg-blue-600 text-white px-3 py-1 rounded text-sm hover:bg-blue-700">📸 View Proof</button>
                            )}
                            <button
                              onClick={() => openSeatView(participant, 'merkato')}
                              className="bg-purple-600 hover:bg-purple-700 text-white px-3 py-1 rounded text-sm transition flex items-center gap-1"
                            >
                              🎭 View Seats
                            </button>
                            {participant.payment_status === 'pending_verification' && (
                              <div className="flex gap-2">
                                <button onClick={() => {
                                  const tableName = 'merkato_vip_participants';
                                  verifyPayment(tableName, participant.id, true);
                                }} className="bg-green-600 text-white px-3 py-1 rounded text-sm hover:bg-green-700">✅ Approve</button>
                                <button onClick={() => {
                                  const tableName = 'merkato_vip_participants';
                                  verifyPayment(tableName, participant.id, false);
                                }} className="bg-red-600 text-white px-3 py-1 rounded text-sm hover:bg-red-700">❌ Reject</button>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                    {merkatoParticipants.length > 20 && (
                      <p className="text-center text-sm text-gray-400">Showing first 20 of {merkatoParticipants.length} participants</p>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* City VIP Tab with Seat View */}
        {activeTab === 'city-vip' && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4">
              <div className="bg-gradient-to-r from-gray-700 to-gray-900 rounded-xl p-4 text-white text-center"><p className="text-2xl font-bold">{cityVipParticipants.length}</p><p className="text-sm opacity-90">Total Participants</p></div>
              <div className="bg-gradient-to-r from-gray-700 to-gray-900 rounded-xl p-4 text-white text-center"><p className="text-2xl font-bold">{cityVipPools.length}</p><p className="text-sm opacity-90">Active Cities</p></div>
              <div className="bg-gradient-to-r from-gray-700 to-gray-900 rounded-xl p-4 text-white text-center"><p className="text-2xl font-bold">ETB {cityVipParticipants.reduce((sum, p) => sum + (p.contribution_amount || 0), 0).toLocaleString()}</p><p className="text-sm opacity-90">Total Collected</p></div>
              <div className="bg-gradient-to-r from-yellow-600 to-orange-600 rounded-xl p-4 text-white text-center"><p className="text-2xl font-bold">{cityVipParticipants.filter(p => p.payment_status === 'pending_verification').length}</p><p className="text-sm opacity-90">Pending Verify</p></div>
              <div className="bg-gradient-to-r from-blue-600 to-cyan-600 rounded-xl p-4 text-white text-center"><p className="text-2xl font-bold">{cityVipParticipants.filter(p => p.pool_type === 'daily' && p.payment_status === 'verified').length}</p><p className="text-sm opacity-90">Daily</p></div>
              <div className="bg-gradient-to-r from-purple-600 to-pink-600 rounded-xl p-4 text-white text-center"><p className="text-2xl font-bold">{cityVipParticipants.filter(p => p.pool_type === 'monthly' && p.payment_status === 'verified').length}</p><p className="text-sm opacity-90">Monthly</p></div>
            </div>

            <div className="bg-white rounded-xl shadow-md p-4 flex justify-between items-center flex-wrap gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Filter by City</label>
                <select value={selectedCityFilter} onChange={(e) => setSelectedCityFilter(e.target.value)} className="w-full md:w-64 border rounded-lg px-3 py-2">
                  <option value="all">All Cities ({cityVipParticipants.length})</option>
                  {cityVipPools.map(pool => (
                    <option key={pool.city} value={pool.city}>{pool.city} ({pool.total_participants} participants)</option>
                  ))}
                </select>
              </div>
              <button onClick={() => setCityModalMode('create')} className="bg-green-600 text-white px-4 py-2 rounded-lg text-sm hover:bg-green-700 transition">➕ Create New City VIP</button>
            </div>

            <div className="bg-white rounded-xl shadow-md overflow-hidden">
              <div className="px-6 py-4 bg-gray-50 border-b"><h2 className="font-bold text-lg">🏙️ City VIP Participants</h2></div>
              <div className="p-4">
                {cityVipParticipants.length === 0 ? (
                  <div className="text-center py-12"><div className="text-5xl mb-3">🏙️</div><p className="text-gray-400">No City VIP participants yet</p></div>
                ) : (
                  <div className="space-y-4">
                    {cityVipParticipants.filter(p => selectedCityFilter === 'all' || p.city === selectedCityFilter).slice(0, 20).map((participant) => {
                      const isVerified = participant.payment_status === 'verified';
                      const isPending = participant.payment_status === 'pending_verification';
                      return (
                        <div key={participant.id} className={`border rounded-lg p-4 ${isVerified ? 'border-green-200 bg-green-50/30' : isPending ? 'border-yellow-200 bg-yellow-50/30' : 'border-gray-200'}`}>
                          <div className="flex flex-wrap justify-between items-start gap-4">
                            <div className="space-y-1 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-2xl">🏙️</span>
                                <span className="font-semibold">{participant.city || 'Unknown City'}</span>
                                <span className="text-sm text-gray-500 capitalize">{participant.pool_type} Pool</span>
                                {isVerified ? <span className="bg-green-100 text-green-700 text-xs px-2 py-0.5 rounded-full">✓ Verified</span> : isPending ? <span className="bg-yellow-100 text-yellow-700 text-xs px-2 py-0.5 rounded-full">⏳ Pending</span> : <span className="bg-gray-100 text-gray-700 text-xs px-2 py-0.5 rounded-full">Pending Payment</span>}
                              </div>
                              <p className="text-sm font-medium">{participant.user_name}</p>
                              <p className="text-sm text-gray-500">{participant.user_email}</p>
                              <p className="text-sm">🎟️ Seats: <span className="font-mono font-semibold">{participant.seat_numbers?.join(', ') || 'N/A'}</span></p>
                              <p className="text-sm font-bold text-green-600">💰 ETB {participant.contribution_amount?.toLocaleString()}</p>
                              <p className="text-xs text-gray-400">🎫 Ticket: {participant.ticket_number}</p>
                              <p className="text-xs text-gray-400">📅 Submitted: {new Date(participant.created_at).toLocaleString()}</p>
                            </div>
                            <div className="flex flex-col gap-2">
                              {participant.payment_proof_url && (
                                <button onClick={() => openApplicationDocument(participant.payment_proof_url, 'payment-proofs')} className="bg-blue-600 text-white px-3 py-1 rounded text-sm hover:bg-blue-700">📸 View Proof</button>
                              )}
                              <button
                                onClick={() => openSeatView(participant, 'city')}
                                className="bg-purple-600 hover:bg-purple-700 text-white px-3 py-1 rounded text-sm transition flex items-center gap-1"
                              >
                                🎭 View Seats
                              </button>
                              {isPending && (
                                <div className="flex gap-2">
                                  <button onClick={() => verifyCityVipPayment(participant.id, true)} className="bg-green-600 text-white px-3 py-1 rounded text-sm hover:bg-green-700">✅ Approve</button>
                                  <button onClick={() => verifyCityVipPayment(participant.id, false)} className="bg-red-600 text-white px-3 py-1 rounded text-sm hover:bg-red-700">❌ Reject</button>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                    {cityVipParticipants.filter(p => selectedCityFilter === 'all' || p.city === selectedCityFilter).length > 20 && (
                      <p className="text-center text-sm text-gray-400">Showing first 20 of {cityVipParticipants.filter(p => selectedCityFilter === 'all' || p.city === selectedCityFilter).length} participants</p>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {cityVipPools.map(pool => (
                <div key={pool.city} className="bg-white rounded-xl shadow-md p-4 border-l-4 border-gray-500">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-3">
                      <span className="text-3xl">🏙️</span>
                      <div>
                        <h3 className="font-bold text-lg">{pool.city}</h3>
                        <p className="text-xs text-gray-500">City VIP Program</p>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <button onClick={() => { const cityConfig = cityVipConfigs.find(c => c.city_id === pool.city.toLowerCase().replace(/\s/g, '-')); setSelectedCityData(cityConfig || pool); setCityModalMode('edit'); }} className="bg-blue-600 text-white px-2 py-1 rounded text-xs hover:bg-blue-700">✏️ Edit</button>
                      <button onClick={() => { const cityConfig = cityVipConfigs.find(c => c.city_id === pool.city.toLowerCase().replace(/\s/g, '-')); setSelectedCityData(cityConfig || pool); setCityModalMode('delete'); }} className="bg-red-600 text-white px-2 py-1 rounded text-xs hover:bg-red-700">🗑️ Delete</button>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <div className="flex justify-between text-sm"><span className="text-gray-500">Participants:</span><span className="font-semibold">{pool.total_participants}</span></div>
                    <div className="flex justify-between text-sm"><span className="text-gray-500">Verified:</span><span className="font-semibold text-green-600">{pool.verified_participants || 0}</span></div>
                    <div className="flex justify-between text-sm"><span className="text-gray-500">Pending Verify:</span><span className="font-semibold text-yellow-600">{pool.pending_verification}</span></div>
                    <div className="flex justify-between text-sm"><span className="text-gray-500">Total Collected:</span><span className="font-semibold text-green-600">ETB {pool.total_collected.toLocaleString()}</span></div>
                  </div>
                  <div className="mt-3 pt-3 border-t flex gap-2">
                    <button onClick={() => drawCityVipWinner(pool.city, 'daily')} disabled={drawingCityWinner || (pool.verified_participants || 0) === 0} className="flex-1 bg-yellow-600 text-white px-2 py-1 rounded text-xs hover:bg-yellow-700 disabled:opacity-50">⭐ Daily Draw</button>
                    <button onClick={() => drawCityVipWinner(pool.city, 'weekly')} disabled={drawingCityWinner || (pool.verified_participants || 0) === 0} className="flex-1 bg-purple-600 text-white px-2 py-1 rounded text-xs hover:bg-purple-700 disabled:opacity-50">🏆 Weekly Draw</button>
                    <button onClick={() => drawCityVipWinner(pool.city, 'monthly')} disabled={drawingCityWinner || (pool.verified_participants || 0) === 0} className="flex-1 bg-green-600 text-white px-2 py-1 rounded text-xs hover:bg-green-700 disabled:opacity-50">👑 Monthly Draw</button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Regular Pools Tab */}
        {activeTab === 'regular' && (
          <div className="bg-white rounded-xl shadow-md overflow-hidden">
            <div className="px-6 py-4 bg-gray-50 border-b flex justify-between items-center">
              <h2 className="font-bold text-lg">🎯 Regular Pool Participants</h2>
              <div className="flex gap-2">
                <span className={`px-3 py-1 rounded-full text-sm font-semibold ${regularPoolStats.pending_verification > 0 ? 'bg-yellow-100 text-yellow-800' : 'bg-green-100 text-green-800'}`}>
                  {regularPoolStats.pending_verification} Pending
                </span>
                <button onClick={loadRegularPoolData} className="bg-blue-600 text-white px-3 py-1 rounded-lg text-sm hover:bg-blue-700">🔄 Refresh</button>
              </div>
            </div>
            <div className="p-4">
              {regularParticipants.length === 0 ? (
                <div className="text-center py-12">
                  <div className="text-5xl mb-3">🎯</div>
                  <p className="text-gray-500">No regular pool participants yet</p>
                </div>
              ) : (
                <div className="space-y-4">
                  {regularParticipants.filter(p => p.payment_status === 'pending_verification' || p.payment_status === 'verified').slice(0, 20).map((participant) => (
                    <div key={participant.id} className={`border rounded-lg p-4 ${participant.payment_status === 'verified' ? 'border-green-200 bg-green-50/30' : 'border-yellow-200 bg-yellow-50/30'}`}>
                      <div className="flex flex-wrap justify-between items-start gap-4">
                        <div className="space-y-1 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-2xl">🎯</span>
                            <span className="font-semibold">{participant.user_name || 'Anonymous'}</span>
                            <span className={`text-xs px-2 py-0.5 rounded-full ${participant.payment_status === 'verified' ? 'bg-green-100 text-green-700' : 'bg-yellow-100 text-yellow-700'}`}>
                              {participant.payment_status === 'verified' ? '✓ Verified' : '⏳ Pending'}
                            </span>
                          </div>
                          <p className="text-sm text-gray-500">{participant.user_email}</p>
                          <p className="text-sm">🎯 Pool: <span className="font-medium">{participant.pool_name || 'Regular Pool'}</span></p>
                          <p className="text-sm">🎟️ Seats: <span className="font-mono font-semibold">{participant.seat_numbers?.join(', ') || 'N/A'}</span></p>
                          <p className="text-sm font-bold text-green-600">💰 ETB {participant.contribution_amount?.toLocaleString()}</p>
                          <p className="text-xs text-gray-400">🎫 Ticket: {participant.ticket_number}</p>
                          <p className="text-xs text-gray-400">📅 Submitted: {new Date(participant.created_at).toLocaleString()}</p>
                        </div>
                        <div className="flex flex-col gap-2">
                          {participant.payment_proof_url && (
                            <button onClick={() => openApplicationDocument(participant.payment_proof_url, 'payment-proofs')} className="bg-blue-600 text-white px-3 py-1 rounded text-sm hover:bg-blue-700">📸 View Proof</button>
                          )}
                          {participant.payment_status === 'pending_verification' && (
                            <div className="flex gap-2">
                              <button onClick={() => {
                                const tableName = 'regular_pool_participants';
                                verifyPayment(tableName, participant.id, true);
                              }} className="bg-green-600 text-white px-4 py-2 rounded-lg text-sm hover:bg-green-700">✅ Approve</button>
                              <button onClick={() => {
                                const tableName = 'regular_pool_participants';
                                verifyPayment(tableName, participant.id, false);
                              }} className="bg-red-600 text-white px-4 py-2 rounded-lg text-sm hover:bg-red-700">❌ Reject</button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                  {regularParticipants.filter(p => p.payment_status === 'pending_verification' || p.payment_status === 'verified').length > 20 && (
                    <p className="text-center text-sm text-gray-400">Showing first 20 of {regularParticipants.filter(p => p.payment_status === 'pending_verification' || p.payment_status === 'verified').length} participants</p>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Approvals Tab */}
        {activeTab === 'approvals' && (
          <div className="space-y-6">
            <div className="bg-white rounded-xl shadow-md p-6">
              <div className="flex justify-between items-center mb-4">
                <h3 className="font-bold text-lg">🤝 Pending Agent Applications ({pendingAgents.length})</h3>
                <span className="text-xs text-gray-500">Requires Digital ID & Business License</span>
              </div>
              {pendingAgents.length === 0 ? (
                <p className="text-gray-400 text-center py-4">No pending agent applications</p>
              ) : (
                <div className="space-y-4">
                  {pendingAgents.map(agent => (
                    <div key={agent.id} className="border rounded-lg p-4 hover:shadow-md transition">
                      <div className="flex justify-between items-start flex-wrap gap-4">
                        <div className="space-y-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-2xl">🤝</span>
                            <div>
                              <p className="font-semibold text-lg">{agent.full_name}</p>
                              <p className="text-sm text-gray-500">{agent.email}</p>
                            </div>
                          </div>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-sm">
                            <p><span className="text-gray-500">Business:</span> {agent.business_name || 'N/A'}</p>
                            <p><span className="text-gray-500">Phone:</span> {agent.phone || 'N/A'}</p>
                            <p><span className="text-gray-500">TIN Number:</span> {agent.tin_number || 'N/A'}</p>
                            <p><span className="text-gray-500">Business Address:</span> {agent.business_address || 'N/A'}</p>
                            <p><span className="text-gray-500">Applied:</span> {new Date(agent.created_at).toLocaleDateString()}</p>
                          </div>
                          <div className="flex gap-2 mt-2">
                            {agent.digital_id_url && (
                              <button onClick={() => { openApplicationDocument(agent.digital_id_url); }} className="bg-blue-600 text-white px-3 py-1 rounded text-xs hover:bg-blue-700">📄 View Digital ID</button>
                            )}
                            {agent.business_license_url && (
                              <button onClick={() => { openApplicationDocument(agent.business_license_url); }} className="bg-purple-600 text-white px-3 py-1 rounded text-xs hover:bg-purple-700">📜 View Business License</button>
                            )}
                          </div>
                        </div>
                        <div className="flex gap-2">
                          <button onClick={() => verifyAgent(agent.id, true)} className="bg-green-600 text-white px-4 py-2 rounded-lg text-sm hover:bg-green-700">✅ Approve</button>
                          <button onClick={() => { const reason = prompt('Enter rejection reason (optional):'); verifyAgent(agent.id, false, reason); }} className="bg-red-600 text-white px-4 py-2 rounded-lg text-sm hover:bg-red-700">❌ Reject</button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white rounded-xl shadow-md p-6">
              <div className="flex justify-between items-center mb-4">
                <h3 className="font-bold text-lg">🏪 Pending Vendor Applications ({pendingVendors.length})</h3>
                <span className="text-xs text-gray-500">Requires Business License</span>
              </div>
              {pendingVendors.length === 0 ? (
                <p className="text-gray-400 text-center py-4">No pending vendor applications</p>
              ) : (
                <div className="space-y-4">
                  {pendingVendors.map(vendor => (
                    <div key={vendor.id} className="border rounded-lg p-4 hover:shadow-md transition">
                      <div className="flex justify-between items-start flex-wrap gap-4">
                        <div className="space-y-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-2xl">🏪</span>
                            <div>
                              <p className="font-semibold text-lg">{vendor.business_name}</p>
                              <p className="text-sm text-gray-500">{vendor.profiles?.email}</p>
                            </div>
                          </div>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-sm">
                            <p><span className="text-gray-500">Business Type:</span> {vendor.business_type || 'N/A'}</p>
                            <p><span className="text-gray-500">TIN:</span> {vendor.tin || 'N/A'}</p>
                            <p><span className="text-gray-500">Phone:</span> {vendor.phone || 'N/A'}</p>
                            <p><span className="text-gray-500">Address:</span> {vendor.address || 'N/A'}</p>
                            <p><span className="text-gray-500">Applied:</span> {new Date(vendor.created_at).toLocaleDateString()}</p>
                          </div>
                          {vendor.business_license_url && (
                            <button onClick={() => { openApplicationDocument(vendor.business_license_url); }} className="bg-purple-600 text-white px-3 py-1 rounded text-xs hover:bg-purple-700">📜 View Business License</button>
                          )}
                        </div>
                        <div className="flex gap-2">
                          <button onClick={() => verifyVendor(vendor.id, true)} className="bg-green-600 text-white px-4 py-2 rounded-lg text-sm hover:bg-green-700">✅ Approve</button>
                          <button onClick={() => { const reason = prompt('Enter rejection reason (optional):'); verifyVendor(vendor.id, false, reason); }} className="bg-red-600 text-white px-4 py-2 rounded-lg text-sm hover:bg-red-700">❌ Reject</button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white rounded-xl shadow-md p-6">
              <div className="flex justify-between items-center mb-4">
                <h3 className="font-bold text-lg">🏢 Pending Organization Applications ({pendingOrganizations.length})</h3>
                <span className="text-xs text-gray-500">Requires Registration Document</span>
              </div>
              {pendingOrganizations.length === 0 ? (
                <p className="text-gray-400 text-center py-4">No pending organization applications</p>
              ) : (
                <div className="space-y-4">
                  {pendingOrganizations.map(org => (
                    <div key={org.id} className="border rounded-lg p-4 hover:shadow-md transition">
                      <div className="flex justify-between items-start flex-wrap gap-4">
                        <div className="space-y-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-2xl">🏢</span>
                            <div>
                              <p className="font-semibold text-lg">{org.business_name}</p>
                              <p className="text-sm text-gray-500">{org.profiles?.email}</p>
                            </div>
                          </div>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-sm">
                            <p><span className="text-gray-500">Organization Type:</span> {org.organization_type || 'N/A'}</p>
                            <p><span className="text-gray-500">Registration No:</span> {org.registration_number || 'N/A'}</p>
                            <p><span className="text-gray-500">TIN:</span> {org.tin || 'N/A'}</p>
                            <p><span className="text-gray-500">Phone:</span> {org.phone || 'N/A'}</p>
                            <p><span className="text-gray-500">Address:</span> {org.address || 'N/A'}</p>
                            <p><span className="text-gray-500">Applied:</span> {new Date(org.created_at).toLocaleDateString()}</p>
                          </div>
                          {org.registration_document_url && (
                            <button onClick={() => { openApplicationDocument(org.registration_document_url); }} className="bg-blue-600 text-white px-3 py-1 rounded text-xs hover:bg-blue-700">📄 View Registration Document</button>
                          )}
                        </div>
                        <div className="flex gap-2">
                          <button onClick={() => verifyOrganization(org.id, true)} className="bg-green-600 text-white px-4 py-2 rounded-lg text-sm hover:bg-green-700">✅ Approve</button>
                          <button onClick={() => { const reason = prompt('Enter rejection reason (optional):'); verifyOrganization(org.id, false, reason); }} className="bg-red-600 text-white px-4 py-2 rounded-lg text-sm hover:bg-red-700">❌ Reject</button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Creator Applications Tab */}
        {activeTab === 'creator-applications' && (
          <div className="space-y-6">
            {/* Creator Stats */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div className="bg-white rounded-xl p-4 shadow-sm border">
                <p className="text-2xl font-bold text-gray-800">{creatorStats.total}</p>
                <p className="text-sm text-gray-500">📋 Total Applications</p>
              </div>
              <div className="bg-yellow-50 rounded-xl p-4 shadow-sm border border-yellow-200">
                <p className="text-2xl font-bold text-yellow-600">{creatorStats.pending}</p>
                <p className="text-sm text-yellow-600">⏳ Pending Review</p>
              </div>
              <div className="bg-green-50 rounded-xl p-4 shadow-sm border border-green-200">
                <p className="text-2xl font-bold text-green-600">{creatorStats.approved}</p>
                <p className="text-sm text-green-600">✅ Approved</p>
              </div>
              <div className="bg-red-50 rounded-xl p-4 shadow-sm border border-red-200">
                <p className="text-2xl font-bold text-red-600">{creatorStats.rejected}</p>
                <p className="text-sm text-red-600">❌ Rejected</p>
              </div>
            </div>

            {/* Creator Applications List */}
            <div className="bg-white rounded-xl shadow-sm border overflow-hidden">
              <div className="px-6 py-4 bg-gray-50 border-b flex justify-between items-center">
                <h2 className="font-bold text-lg">👑 Creator Applications</h2>
                <button onClick={loadCreatorApplications} className="bg-blue-600 hover:bg-blue-700 text-white px-3 py-1 rounded-lg text-sm transition">🔄 Refresh</button>
              </div>
              {creatorApplications.length === 0 ? (
                <div className="text-center py-12">
                  <div className="text-6xl mb-3">📭</div>
                  <p className="text-gray-500 text-lg">No creator applications found</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead className="bg-gray-50 border-b">
                      <tr>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Applicant</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Business</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Pool Settings</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Status</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Applied</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {creatorApplications.map((app) => (
                        <tr key={app.id} className="hover:bg-gray-50 transition">
                          <td className="px-4 py-3">
                            <div>
                              <p className="font-semibold text-gray-800">{app.full_name || app.profiles?.full_name || 'N/A'}</p>
                              <p className="text-xs text-gray-500">{app.email || app.profiles?.email}</p>
                              <p className="text-xs text-gray-400">{app.phone || app.profiles?.phone}</p>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div>
                              <p className="font-medium text-gray-700">{app.business_name || 'N/A'}</p>
                              <p className="text-xs text-gray-400">{app.city || app.location || 'No location'}</p>
                              <p className="text-xs text-gray-400 capitalize">{app.business_type || 'individual'}</p>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="text-sm">
                              <p><span className="text-gray-500">Prize:</span> <span className="font-medium">ETB {app.default_prize_amount?.toLocaleString() || 'N/A'}</span></p>
                              <p><span className="text-gray-500">Entry Fee:</span> <span className="font-medium">ETB {app.default_entry_fee?.toLocaleString() || 'N/A'}</span></p>
                              <p><span className="text-gray-500">Seats:</span> <span className="font-medium">{app.default_total_seats?.toLocaleString() || 'N/A'}</span></p>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            {app.verification_status === 'pending' && (
                              <span className="bg-yellow-100 text-yellow-800 px-3 py-1 rounded-full text-xs font-medium border border-yellow-200">⏳ Pending</span>
                            )}
                            {app.verification_status === 'approved' && (
                              <span className="bg-green-100 text-green-800 px-3 py-1 rounded-full text-xs font-medium border border-green-200">✅ Approved</span>
                            )}
                            {app.verification_status === 'rejected' && (
                              <span className="bg-red-100 text-red-800 px-3 py-1 rounded-full text-xs font-medium border border-red-200">❌ Rejected</span>
                            )}
                            {app.rejection_reason && (
                              <p className="text-xs text-red-500 mt-1 max-w-[150px] truncate" title={app.rejection_reason}>
                                Reason: {app.rejection_reason}
                              </p>
                            )}
                          </td>
                          <td className="px-4 py-3 text-sm text-gray-500">
                            {new Date(app.created_at).toLocaleDateString()}
                            <br />
                            <span className="text-xs text-gray-400">{new Date(app.created_at).toLocaleTimeString()}</span>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-col gap-1.5">
                              <button
                                onClick={() => {
                                  setSelectedCreatorApp(app);
                                  setShowCreatorDetailModal(true);
                                }}
                                className="bg-blue-600 hover:bg-blue-700 text-white px-3 py-1 rounded text-xs font-medium transition"
                              >
                                👁️ View Details
                              </button>
                              {app.verification_status === 'pending' && (
                                <div className="flex gap-1">
                                  <button
                                    onClick={() => handleApproveCreator(app.id)}
                                    disabled={processingCreator}
                                    className="flex-1 bg-green-600 hover:bg-green-700 text-white px-2 py-1 rounded text-xs font-medium transition disabled:opacity-50"
                                  >
                                    ✅ Approve
                                  </button>
                                  <button
                                    onClick={() => handleRejectCreator(app.id)}
                                    disabled={processingCreator}
                                    className="flex-1 bg-red-600 hover:bg-red-700 text-white px-2 py-1 rounded text-xs font-medium transition disabled:opacity-50"
                                  >
                                    ❌ Reject
                                  </button>
                                </div>
                              )}
                              {app.shop_banner_url && (
                                <button
                                  onClick={() => { setViewingDocument(app.shop_banner_url); setShowDocumentModal(true); }}
                                  className="bg-purple-600 hover:bg-purple-700 text-white px-3 py-1 rounded text-xs font-medium transition"
                                >
                                  🏪 View Banner
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {creatorApplications.length > 0 && (
                <div className="px-4 py-3 bg-gray-50 border-t text-sm text-gray-500">
                  Showing {creatorApplications.length} applications
                </div>
              )}
            </div>
          </div>
        )}

        {/* Withdrawals Tab */}
        {activeTab === 'withdrawals' && (
          <div className="bg-white rounded-xl shadow-md overflow-hidden p-6">
            <h3 className="font-bold text-lg mb-4">💰 Withdrawal Requests ({withdrawalRequests.length})</h3>
            {withdrawalRequests.length === 0 ? (
              <p className="text-gray-400 text-center py-8">No pending withdrawal requests</p>
            ) : (
              withdrawalRequests.map(w => (
                <div key={w.id} className="flex justify-between items-center border-b py-3">
                  <div>
                    <p className="font-medium">{w.agents?.full_name || 'Agent'}</p>
                    <p className="text-sm">ETB {w.amount?.toLocaleString()} - {w.payment_method === 'telebirr' ? 'Telebirr' : 'Bank Transfer'}</p>
                    <p className="text-xs text-gray-500">Account: {w.account_number || w.account_phone}</p>
                    <p className="text-xs text-gray-400">Requested: {new Date(w.requested_at).toLocaleString()}</p>
                  </div>
                  <div>
                    <button onClick={() => processWithdrawal(w.id, true)} className="bg-green-600 text-white px-4 py-1 rounded text-sm mr-2">Approve</button>
                    <button onClick={() => processWithdrawal(w.id, false)} className="bg-red-600 text-white px-4 py-1 rounded text-sm">Reject</button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* Bank Transfers Tab */}
        {activeTab === 'bank-transfers' && (
          <div className="bg-white rounded-xl shadow-md overflow-hidden">
            <div className="px-6 py-4 bg-gray-50 border-b flex justify-between items-center">
              <h2 className="font-bold text-lg">🏦 Bank Transfer Verification</h2>
              <div className="flex gap-2">
                <span className="bg-yellow-100 text-yellow-800 px-3 py-1 rounded-full text-sm font-semibold">
                  {pendingBankTransfers} Pending
                </span>
                <button onClick={loadBankTransfers} className="bg-blue-600 hover:bg-blue-700 text-white px-3 py-1 rounded-lg text-sm transition">🔄 Refresh</button>
              </div>
            </div>
            <div className="p-4">
              {bankTransfers.length === 0 ? (
                <div className="text-center py-12">
                  <div className="text-5xl mb-3">✅</div>
                  <p className="text-gray-500 font-medium">No pending bank transfers</p>
                  <p className="text-sm text-gray-400 mt-1">All transfers have been processed</p>
                </div>
              ) : (
                <div className="space-y-4">
                  {bankTransfers.map((transfer) => (
                    <div key={transfer.id} className="border rounded-lg p-4 hover:shadow-md transition bg-white">
                      <div className="flex flex-wrap justify-between items-start gap-4">
                        <div className="space-y-2 flex-1 min-w-[200px]">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-lg">{transfer.profiles?.full_name || 'Unknown User'}</span>
                            <span className="bg-yellow-100 text-yellow-800 text-xs px-2 py-0.5 rounded-full">⏳ Pending</span>
                          </div>
                          <p className="text-sm text-gray-500">{transfer.profiles?.email || 'No email'}</p>
                          
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-sm">
                            <p><span className="text-gray-500">💰 Amount:</span> <span className="font-bold text-green-600">ETB {transfer.amount?.toLocaleString()}</span></p>
                            <p><span className="text-gray-500">🎯 Pool:</span> {transfer.pools?.prize_name || 'N/A'}</p>
                            <p><span className="text-gray-500">🎟️ Seats:</span> <span className="font-mono">{transfer.seat_numbers?.join(', ') || 'N/A'}</span></p>
                            <p><span className="text-gray-500">🔖 Reference:</span> {transfer.reference || 'N/A'}</p>
                          </div>
                          
                          <p className="text-xs text-gray-400">Submitted: {new Date(transfer.created_at).toLocaleString()}</p>
                        </div>
                        
                        <div className="flex flex-col gap-2">
                          {transfer.proof_image && (
                            <button onClick={() => window.open(transfer.proof_image, '_blank')} className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg text-sm transition flex items-center gap-2">📸 View Proof</button>
                          )}
                        </div>
                      </div>
                      
                      <div className="flex flex-wrap gap-3 mt-4 pt-3 border-t">
                        <button onClick={() => verifyBankTransfer(transfer.id, transfer.user_id, transfer.pool_id, transfer.amount, transfer.seat_numbers, true)} className="flex-1 min-w-[100px] bg-green-600 hover:bg-green-700 text-white py-2.5 rounded-lg font-semibold transition flex items-center justify-center gap-2">✅ Approve & Confirm</button>
                        <button onClick={() => verifyBankTransfer(transfer.id, transfer.user_id, transfer.pool_id, transfer.amount, transfer.seat_numbers, false)} className="flex-1 min-w-[100px] bg-red-600 hover:bg-red-700 text-white py-2.5 rounded-lg font-semibold transition flex items-center justify-center gap-2">❌ Reject</button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Users Tab */}
        {activeTab === 'users' && (
          <div className="bg-white rounded-xl shadow-md overflow-hidden">
            <div className="px-6 py-4 bg-gray-50 border-b"><h2 className="font-bold text-lg">👥 User Management</h2></div>
            <div className="overflow-x-auto p-4">
              <table className="w-full">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-4 py-3 text-left">Name</th>
                    <th className="px-4 py-3 text-left">Email</th>
                    <th className="px-4 py-3 text-left">Role</th>
                    <th className="px-4 py-3 text-left">Status</th>
                    <th className="px-4 py-3 text-left">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map(u => (
                    <tr key={u.id} className="border-b hover:bg-gray-50">
                      <td className="px-4 py-3">{u.full_name || 'N/A'}</td>
                      <td className="px-4 py-3">{u.email}</td>
                      <td className="px-4 py-3">
                        <select onChange={(e) => updateUserRole(u.id, e.target.value)} defaultValue={u.role || 'individual'} className="border rounded px-2 py-1 text-sm">
                          <option value="individual">Individual</option>
                          <option value="agent">Agent</option>
                          <option value="vendor">Vendor</option>
                          <option value="organization">Organization</option>
                          <option value="admin">Admin</option>
                        </select>
                       </td>
                      <td className="px-4 py-3">
                        {u.is_banned ? <span className="text-red-600 font-medium">Banned</span> : <span className="text-green-600">Active</span>}
                      </td>
                      <td className="px-4 py-3">
                        <button onClick={() => toggleUserBan(u.id, u.is_banned)} className={`px-3 py-1 rounded text-xs ${u.is_banned ? 'bg-green-600 text-white' : 'bg-red-600 text-white'}`}>
                          {u.is_banned ? 'Unban' : 'Ban'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* All Pools Tab */}
        {activeTab === 'pools' && (
          <div className="bg-white rounded-xl shadow-md overflow-hidden">
            <div className="px-6 py-4 bg-gray-50 border-b"><h2 className="font-bold text-lg">🌊 All Platform Pools</h2></div>
            <div className="overflow-x-auto p-4">
              <table className="w-full">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-4 py-3 text-left">Prize</th>
                    <th className="px-4 py-3 text-left">Creator</th>
                    <th className="px-4 py-3 text-left">Target</th>
                    <th className="px-4 py-3 text-left">Status</th>
                    <th className="px-4 py-3 text-left">Featured</th>
                    <th className="px-4 py-3 text-left">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {allPools.map(p => (
                    <tr key={p.id} className="border-b hover:bg-gray-50">
                      <td className="px-4 py-3 font-medium">{p.prize_name}</td>
                      <td className="px-4 py-3">{p.profiles?.full_name || 'Admin'}</td>
                      <td className="px-4 py-3">ETB {p.target_amount?.toLocaleString()}</td>
                      <td className="px-4 py-3"><span className={`px-2 py-1 rounded-full text-xs ${p.status === 'active' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-700'}`}>{p.status}</span></td>
                      <td className="px-4 py-3">{p.is_featured ? '⭐ Featured' : ''}</td>
                      <td className="px-4 py-3 flex gap-1 flex-wrap">
                        <button onClick={() => togglePoolStatus(p.id, p.status)} className="bg-yellow-600 text-white px-2 py-1 rounded text-xs">{p.status === 'active' ? 'Pause' : 'Activate'}</button>
                        <button onClick={() => toggleFeaturedPool(p.id, p.is_featured)} className="bg-blue-600 text-white px-2 py-1 rounded text-xs">{p.is_featured ? 'Unfeature' : 'Feature'}</button>
                        <button onClick={() => deletePool(p.id)} className="bg-red-600 text-white px-2 py-1 rounded text-xs">Delete</button>
                        <Link href={`/pools/${p.id}`} className="bg-gray-600 text-white px-2 py-1 rounded text-xs">View</Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Disputes Tab */}
        {activeTab === 'disputes' && (
          <div className="space-y-4">
            {disputes.length === 0 ? (
              <div className="bg-white rounded-xl p-8 text-center">
                <p className="text-gray-400">✅ No pending disputes</p>
              </div>
            ) : (
              disputes.map(d => (
                <div key={d.id} className="bg-white rounded-xl shadow-md p-6">
                  <p className="font-bold text-lg">Pool: {d.pool?.prize_name}</p>
                  <p className="text-gray-600">Filed by: {d.user?.full_name}</p>
                  <p className="mt-2">{d.description}</p>
                  <textarea id={`res-${d.id}`} placeholder="Enter resolution notes..." className="w-full border rounded-lg p-2 mt-3"></textarea>
                  <button onClick={() => resolveDispute(d.id, document.getElementById(`res-${d.id}`).value)} className="mt-2 bg-green-600 text-white px-4 py-2 rounded-lg">Resolve Dispute</button>
                </div>
              ))
            )}
          </div>
        )}

        {/* Settings Tab */}
        {activeTab === 'settings' && (
          <div className="space-y-6">
            <section className="bg-white rounded-xl shadow-md p-6">
              <div className="flex flex-wrap justify-between items-start gap-3 mb-2">
                <div>
                  <h2 className="font-bold text-xl">💰 Program Commission Settings</h2>
                  <p className="text-sm text-gray-600 mt-1">Set the total commission added on top of each advertised prize. Creator and platform shares are configurable separately.</p>
                </div>
                <button onClick={loadCommissionSettings} disabled={commissionSettingsLoading} className="text-sm text-blue-700 underline disabled:opacity-50">Refresh settings</button>
              </div>
              {commissionSettingsLoading ? <p className="text-sm text-gray-500 py-4">Loading commission settings…</p> : (
                <div className="space-y-4 mt-5">
                  {[
                    ['regular', 'Regular Pools'],
                    ['merkato_vip', 'Merkato VIP'],
                    ['city_vip', 'City VIP']
                  ].map(([key, label]) => (
                    <div key={key} className="rounded-xl border border-gray-200 p-4">
                      <h3 className="font-semibold text-gray-900 mb-3">{label}</h3>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <label className="text-sm text-gray-600">Total commission (%)
                          <input type="number" min="0" max="100" step="0.01" value={commissionPrograms[key].total} onChange={e => updateCommissionSetting(key, 'total', e.target.value)} className="mt-1 w-full rounded-lg border border-gray-300 p-2 text-gray-900" />
                        </label>
                        {key === 'regular' ? (
                          <label className="text-sm text-gray-600">Creator share (%)
                            <input type="number" min="0" max={commissionPrograms[key].total} step="0.01" value={commissionPrograms[key].creator} onChange={e => updateCommissionSetting(key, 'creator', e.target.value)} className="mt-1 w-full rounded-lg border border-gray-300 p-2 text-gray-900" />
                          </label>
                        ) : (
                          <div className="text-sm text-gray-600">Creator share (%)
                            <div className="mt-1 rounded-lg bg-gray-50 border border-gray-200 p-2 font-bold text-gray-900">0.00%</div>
                          </div>
                        )}
                        <div className="text-sm text-gray-600">Platform share (%)
                          <div className="mt-1 rounded-lg bg-gray-50 border border-gray-200 p-2 font-bold text-gray-900">{commissionPrograms[key].platform.toFixed(2)}%</div>
                        </div>
                      </div>
                      <p className="text-xs text-gray-500 mt-2">{key === 'regular' ? 'Creator share + platform share always equals total commission. Admin-created pools allocate the full commission to the platform.' : 'VIP pools are admin-managed; the full commission is allocated to the platform.'}</p>
                    </div>
                  ))}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                    <p className="text-xs text-gray-500">Changes apply only to newly created pools. Existing pool terms and ledger records remain unchanged.</p>
                    <button onClick={saveCommissionSettings} disabled={commissionSettingsSaving} className="bg-green-700 hover:bg-green-800 disabled:opacity-50 text-white font-semibold px-6 py-3 rounded-lg">
                      {commissionSettingsSaving ? 'Saving…' : 'Save Commission Settings'}
                    </button>
                  </div>
                </div>
              )}
            </section>
            <div className="bg-white rounded-xl shadow-md p-6">
              <h2 className="font-bold text-xl mb-4">⚙️ Platform Settings</h2>
              <button onClick={() => setShowAnnouncementModal(true)} className="bg-blue-600 text-white px-6 py-2 rounded-lg">📢 Create Announcement</button>
              <div className="mt-6 pt-6 border-t">
                <Link href="/admin/analytics" className="text-blue-600 hover:underline">📊 View Full Analytics →</Link>
              </div>
              <div className="mt-4">
                <Link href="/admin/logs" className="text-blue-600 hover:underline">📜 View System Logs →</Link>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Seat View Modal */}
      <SeatViewModal />

      {/* Creator Detail Modal */}
      {showCreatorDetailModal && selectedCreatorApp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[90vh] overflow-y-auto">
            <div className="sticky top-0 bg-white border-b p-5 flex justify-between items-center">
              <div>
                <h2 className="text-xl font-bold">📋 Creator Application Details</h2>
                <p className="text-sm text-gray-500">{selectedCreatorApp.business_name}</p>
              </div>
              <button onClick={() => { setShowCreatorDetailModal(false); setSelectedCreatorApp(null); }} className="text-gray-500 hover:text-gray-700 text-2xl">×</button>
            </div>
            <div className="p-6">
              {selectedCreatorApp.shop_banner_url && (
                <div className="mb-4 rounded-lg overflow-hidden border">
                  <img src={selectedCreatorApp.shop_banner_url} alt={selectedCreatorApp.business_name} className="w-full h-48 object-cover" />
                </div>
              )}

              <div className="grid grid-cols-2 gap-4">
                <div className="bg-gray-50 rounded-lg p-4">
                  <h3 className="font-bold text-gray-700 mb-2">👤 Personal Information</h3>
                  <div className="space-y-1 text-sm">
                    <p><span className="text-gray-500">Full Name:</span> <span className="font-medium">{selectedCreatorApp.full_name || selectedCreatorApp.profiles?.full_name || 'N/A'}</span></p>
                    <p><span className="text-gray-500">Email:</span> <span className="font-medium">{selectedCreatorApp.email || selectedCreatorApp.profiles?.email}</span></p>
                    <p><span className="text-gray-500">Phone:</span> <span className="font-medium">{selectedCreatorApp.phone || selectedCreatorApp.profiles?.phone}</span></p>
                    <p><span className="text-gray-500">Location:</span> <span className="font-medium">{selectedCreatorApp.location || 'N/A'}</span></p>
                    <p><span className="text-gray-500">City:</span> <span className="font-medium">{selectedCreatorApp.city || 'N/A'}</span></p>
                  </div>
                </div>

                <div className="bg-gray-50 rounded-lg p-4">
                  <h3 className="font-bold text-gray-700 mb-2">🏪 Business Information</h3>
                  <div className="space-y-1 text-sm">
                    <p><span className="text-gray-500">Business Name:</span> <span className="font-medium">{selectedCreatorApp.business_name}</span></p>
                    <p><span className="text-gray-500">Business Type:</span> <span className="font-medium capitalize">{selectedCreatorApp.business_type || 'Individual'}</span></p>
                    <p><span className="text-gray-500">Status:</span> {selectedCreatorApp.verification_status === 'pending' ? '⏳ Pending' : selectedCreatorApp.verification_status === 'approved' ? '✅ Approved' : '❌ Rejected'}</p>
                    {selectedCreatorApp.rejection_reason && (
                      <p><span className="text-gray-500">Rejection Reason:</span> <span className="text-red-600">{selectedCreatorApp.rejection_reason}</span></p>
                    )}
                    <p><span className="text-gray-500">Applied:</span> <span className="font-medium">{new Date(selectedCreatorApp.created_at).toLocaleString()}</span></p>
                  </div>
                </div>

                <div className="bg-gray-50 rounded-lg p-4 col-span-2">
                  <h3 className="font-bold text-gray-700 mb-2">🎯 Pool Settings</h3>
                  <div className="grid grid-cols-3 gap-4 text-center">
                    <div className="bg-white rounded-lg p-3 shadow-sm">
                      <p className="text-xs text-gray-500">Prize Amount</p>
                      <p className="font-bold text-green-600">ETB {selectedCreatorApp.default_prize_amount?.toLocaleString() || 'N/A'}</p>
                    </div>
                    <div className="bg-white rounded-lg p-3 shadow-sm">
                      <p className="text-xs text-gray-500">Entry Fee</p>
                      <p className="font-bold text-blue-600">ETB {selectedCreatorApp.default_entry_fee?.toLocaleString() || 'N/A'}</p>
                    </div>
                    <div className="bg-white rounded-lg p-3 shadow-sm">
                      <p className="text-xs text-gray-500">Total Seats</p>
                      <p className="font-bold text-purple-600">{selectedCreatorApp.default_total_seats?.toLocaleString() || 'N/A'}</p>
                    </div>
                  </div>
                </div>

                <div className="bg-gray-50 rounded-lg p-4 col-span-2">
                  <h3 className="font-bold text-gray-700 mb-2">💳 Payment Details</h3>
                  <div className="grid grid-cols-2 gap-3 text-sm">
                    <div><p className="text-gray-500">Bank Name</p><p className="font-medium">{selectedCreatorApp.bank_name || 'N/A'}</p></div>
                    <div><p className="text-gray-500">Bank Account Number</p><p className="font-medium">{selectedCreatorApp.bank_account_number || 'N/A'}</p></div>
                    <div><p className="text-gray-500">Account Holder</p><p className="font-medium">{selectedCreatorApp.bank_account_name || 'N/A'}</p></div>
                    <div><p className="text-gray-500">TeleBirr Number</p><p className="font-medium">{selectedCreatorApp.telebirr_number || 'N/A'}</p></div>
                  </div>
                </div>

                <div className="bg-gray-50 rounded-lg p-4 col-span-2">
                  <h3 className="font-bold text-gray-700 mb-2">📄 Documents</h3>
                  <div className="flex flex-wrap gap-3">
                    {selectedCreatorApp.digital_id_url && (
                      <button onClick={() => { openApplicationDocument(selectedCreatorApp.digital_id_url); }} className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg text-sm font-medium transition">🪪 View Digital ID</button>
                    )}
                    {selectedCreatorApp.business_license_url && (
                      <button onClick={() => { openApplicationDocument(selectedCreatorApp.business_license_url); }} className="bg-purple-600 hover:bg-purple-700 text-white px-4 py-2 rounded-lg text-sm font-medium transition">📜 View Business License</button>
                    )}
                    {selectedCreatorApp.shop_banner_url && (
                      <button onClick={() => { setViewingDocument(selectedCreatorApp.shop_banner_url); setShowDocumentModal(true); }} className="bg-green-600 hover:bg-green-700 text-white px-4 py-2 rounded-lg text-sm font-medium transition">🏪 View Shop Banner</button>
                    )}
                    {!selectedCreatorApp.digital_id_url && !selectedCreatorApp.business_license_url && !selectedCreatorApp.shop_banner_url && (
                      <p className="text-gray-400 text-sm">No documents uploaded</p>
                    )}
                  </div>
                </div>

                {selectedCreatorApp.bio && (
                  <div className="bg-gray-50 rounded-lg p-4 col-span-2">
                    <h3 className="font-bold text-gray-700 mb-2">📝 About</h3>
                    <p className="text-sm text-gray-600">{selectedCreatorApp.bio}</p>
                  </div>
                )}
              </div>

              {selectedCreatorApp.verification_status === 'pending' && (
                <div className="mt-6 pt-6 border-t flex gap-3">
                  <button onClick={() => { handleApproveCreator(selectedCreatorApp.id); setShowCreatorDetailModal(false); }} disabled={processingCreator} className="flex-1 bg-green-600 hover:bg-green-700 text-white py-3 rounded-xl font-semibold transition disabled:opacity-50">✅ Approve Application</button>
                  <button onClick={() => { handleRejectCreator(selectedCreatorApp.id); setShowCreatorDetailModal(false); }} disabled={processingCreator} className="flex-1 bg-red-600 hover:bg-red-700 text-white py-3 rounded-xl font-semibold transition disabled:opacity-50">❌ Reject Application</button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* City Draw Modal */}
      {showCityDrawModal && selectedCityPool && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="bg-white rounded-2xl max-w-md w-full p-6">
            <div className="text-center">
              <div className="text-6xl mb-3">🏆</div>
              <h2 className="text-2xl font-bold text-gray-800 mb-2">Winner Announced!</h2>
              <p className="text-gray-500 mb-4">{selectedCityPool.city} VIP {selectedCityPool.poolType} Pool</p>
              <div className="bg-gradient-to-r from-yellow-50 to-orange-50 rounded-xl p-4 mb-4">
                <p className="text-sm text-gray-500">Winner</p>
                <p className="text-xl font-bold text-gray-800">{selectedCityPool.winner?.user_name || selectedCityPool.winner?.user_email}</p>
                <p className="text-2xl font-bold text-green-600 mt-2">ETB {selectedCityPool.prize?.toLocaleString()}</p>
              </div>
              <div className="text-left text-sm space-y-2 mb-4">
                <p><span className="text-gray-500">Email:</span> {selectedCityPool.winner?.user_email}</p>
                <p><span className="text-gray-500">Ticket:</span> <span className="font-mono">{selectedCityPool.winner?.ticket_number}</span></p>
                <p><span className="text-gray-500">Seats:</span> {selectedCityPool.winner?.seat_numbers?.join(', ')}</p>
              </div>
              <button onClick={() => setShowCityDrawModal(false)} className="w-full bg-green-600 text-white py-2 rounded-lg font-semibold hover:bg-green-700">Close</button>
            </div>
          </div>
        </div>
      )}

      {/* UNIFIED MODALS */}
      <CityVipModal isOpen={cityModalMode !== null} onClose={() => { setCityModalMode(null); setSelectedCityData(null); }} onSuccess={() => { loadCityVipData(); loadCityVipConfigs(); loadStats(); }} mode={cityModalMode} cityData={selectedCityData} userId={user?.id} />
      <MerkatoVipModal isOpen={merkatoModalMode !== null} onClose={() => { setMerkatoModalMode(null); setSelectedMerkatoData(null); }} onSuccess={() => { loadMerkatoData(); loadStats(); }} mode={merkatoModalMode} poolData={selectedMerkatoData} userId={user?.id} />
      <RegularPoolModal isOpen={regularModalMode !== null} onClose={() => { setRegularModalMode(null); setSelectedRegularData(null); }} onSuccess={() => { loadAllPools(); loadFeaturedPools(); loadStats(); loadMyPools(); }} mode={regularModalMode} poolData={selectedRegularData} userId={user?.id} />

      {/* Keep existing modals */}
      {showPoolModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
            <div className="sticky top-0 bg-white border-b p-5 flex justify-between items-center">
              <h2 className="text-xl font-bold">✨ Create Featured Pool (20% Commission)</h2>
              <button onClick={() => setShowPoolModal(false)} className="text-gray-500 hover:text-gray-700 text-2xl">×</button>
            </div>
            <div className="p-6 space-y-5">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium mb-1">Category *</label>
                  <select
                    className="w-full border rounded-lg p-3"
                    value={newPool.category || 'regular'}
                    onChange={(e) => setNewPool({...newPool, category: e.target.value})}
                  >
                    <option value="regular">Regular Pool</option>
                    
                  </select>
                </div>
                {(newPool.category === 'city_vip') ? (
                  <div>
                    <label className="block text-sm font-medium mb-1">City Name *</label>
                    <input
                      type="text"
                      className="w-full border rounded-lg p-3"
                      placeholder="e.g., ambo, adama, gondar"
                      value={newPool.city || ''}
                      onChange={(e) => setNewPool({...newPool, city: e.target.value})}
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-sm font-medium mb-1">Status</label>
                    <input type="text" disabled className="w-full border rounded-lg p-3 bg-gray-50" value="Active" />
                  </div>
                )}
              </div>
              <div><label className="block text-sm font-medium mb-1">Prize Name *</label><input type="text" className="w-full border rounded-lg p-3" placeholder="e.g., iPhone 15 Pro Max" value={newPool.prize_name} onChange={(e) => setNewPool({...newPool, prize_name: e.target.value})} /></div>
              <div><label className="block text-sm font-medium mb-1">Prize description *</label><input type="text" className="w-full border rounded-lg p-3" value={newPool.prize_description} onChange={(e) => setNewPool({...newPool, prize_description: e.target.value})} placeholder="Exact model, condition and specifications" /></div>
              <div><label className="block text-sm font-medium mb-1">Pool description</label><textarea rows="3" className="w-full border rounded-lg p-3" placeholder="Describe the pool rules..." value={newPool.description} onChange={(e) => setNewPool({...newPool, description: e.target.value})} /></div>
              <div className="grid grid-cols-2 gap-4"><div><label className="block text-sm font-medium mb-1">Target Amount (ETB) *</label><input type="number" className="w-full border rounded-lg p-3" placeholder="10000" value={newPool.target_amount} onChange={(e) => setNewPool({...newPool, target_amount: e.target.value})} /></div><div><label className="block text-sm font-medium mb-1">Entry Fee (ETB)</label><input type="number" className="w-full border rounded-lg p-3" placeholder="10" value={newPool.entry_fee} onChange={(e) => setNewPool({...newPool, entry_fee: e.target.value})} /></div></div>
              <div className="grid grid-cols-3 gap-4">
                <div><label className="block text-sm font-medium mb-1">Cash equivalent (ETB) *</label><input type="number" min="0.01" className="w-full border rounded-lg p-3" value={newPool.cash_equivalent_value} onChange={e=>setNewPool({...newPool,cash_equivalent_value:e.target.value})} placeholder="Defaults to prize value"/></div>
                <div><label className="block text-sm font-medium mb-1">Fulfillment date *</label><input type="date" min={new Date().toISOString().slice(0,10)} className="w-full border rounded-lg p-3" value={newPool.prize_fulfillment_date} onChange={e=>setNewPool({...newPool,prize_fulfillment_date:e.target.value})}/></div>
                <div><label className="block text-sm font-medium mb-1">Number of winners</label><input type="number" min="1" max="100" className="w-full border rounded-lg p-3" value={newPool.number_of_winners} onChange={e=>setNewPool({...newPool,number_of_winners:Number(e.target.value)})}/></div>
              </div>
              <div className="border rounded-lg p-3"><label className="block text-sm font-medium mb-2">Pool banner *</label><ThreeDBannerUpload city={newPool.city || 'national'} poolType="regular" onBannerUploaded={url=>setNewPool(prev=>({...prev,banner_url:url}))} existingBannerUrl={newPool.banner_url}/></div>
              <div className="grid grid-cols-2 gap-4"><div><label className="block text-sm font-medium mb-1">Start Date</label><input type="datetime-local" className="w-full border rounded-lg p-3" value={newPool.start_date} onChange={(e) => setNewPool({...newPool, start_date: e.target.value})} /></div><div><label className="block text-sm font-medium mb-1">End Date *</label><input type="datetime-local" className="w-full border rounded-lg p-3" value={newPool.end_date} onChange={(e) => setNewPool({...newPool, end_date: e.target.value})} /></div></div>
              <div><label className="block text-sm font-medium mb-1">Pool Image</label><input type="file" accept="image/*" onChange={handlePoolImageUpload} disabled={uploading} className="w-full border rounded-lg p-2" />{uploading && <p className="text-sm text-gray-500 mt-1">Uploading...</p>}{newPool.image_url && <div className="mt-2"><img src={newPool.image_url} alt="Preview" className="w-32 h-32 object-cover rounded-lg" /></div>}</div>
              <div className="flex items-center gap-3"><input type="checkbox" id="is_featured" checked={newPool.is_featured} onChange={(e) => setNewPool({...newPool, is_featured: e.target.checked})} className="w-5 h-5" /><label htmlFor="is_featured" className="text-sm font-medium">⭐ Feature this pool on homepage</label></div>
              <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-4 text-sm"><p className="font-semibold text-yellow-800">Pool financial terms</p><p className="text-yellow-700 text-xs mt-1">The pool commission is added on top of the winner prize using the saved rate. A separate 2% of verified participant contributions is allocated to charity. Agent referral earnings are calculated separately after the applicable pool reaches its target.</p></div>
              <div className="flex gap-3 pt-4"><button onClick={createAdminPool} disabled={loading || uploading} className="flex-1 bg-gradient-to-r from-red-600 to-rose-600 text-white py-3 rounded-lg font-semibold hover:shadow-lg transition">{loading ? 'Creating...' : '✨ Create Featured Pool'}</button><button onClick={() => setShowPoolModal(false)} className="flex-1 border border-gray-300 py-3 rounded-lg hover:bg-gray-50">Cancel</button></div>
            </div>
          </div>
        </div>
      )}

      {showMerkatoModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-md w-full">
            <div className="sticky top-0 bg-white border-b p-5 flex justify-between items-center">
              <h2 className="text-xl font-bold">🏪 Create Merkato VIP Pool</h2>
              <button onClick={() => setShowMerkatoModal(false)} className="text-gray-500 hover:text-gray-700 text-2xl">×</button>
            </div>
            <div className="p-6 space-y-5">
              <div><label className="block text-sm font-medium mb-2">Select Tier</label>
                <div className="grid grid-cols-3 gap-3">
                  {Object.entries(tierConfig).map(([key, config]) => (
                    <button key={key} onClick={() => setNewMerkatoPool({...newMerkatoPool, tier: key, contribution_amount: config.contribution, prize_amount: config.prize})} className={`p-3 rounded-xl text-center transition ${newMerkatoPool.tier === key ? 'bg-gradient-to-r from-yellow-500 to-orange-600 text-white shadow-lg' : 'bg-gray-100 text-gray-700'}`}>
                      <div className="text-2xl">{config.icon}</div>
                      <div className="font-bold text-xs">{config.name}</div>
                      <div className="text-xs">{config.prize.toLocaleString()} ETB</div>
                    </button>
                  ))}
                </div>
              </div>
              <div className="bg-gray-50 rounded-lg p-4"><div className="flex justify-between mb-2"><span>Entry Fee:</span><span className="font-bold">{newMerkatoPool.contribution_amount.toLocaleString()} ETB</span></div><div className="flex justify-between mb-2"><span>Prize:</span><span className="font-bold text-green-600">{newMerkatoPool.prize_amount.toLocaleString()} ETB</span></div><div className="flex justify-between"><span>Winner:</span><span>1 Lucky Winner</span></div></div>
              <div><label className="block text-sm font-medium mb-2">Draw Time (Ethiopia Time)</label><input type="time" className="w-full border rounded-lg p-3" value={newMerkatoPool.draw_time} onChange={(e) => setNewMerkatoPool({...newMerkatoPool, draw_time: e.target.value})} /></div>
              <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-3 text-sm"><p className="font-semibold">📝 Pool Rules:</p><ul className="text-xs mt-1 space-y-1"><li>• Daily: 500 ETB entry → Win 1,000,000 ETB</li><li>• Weekly: 2,500 ETB entry → Win 10,000,000 ETB</li><li>• Monthly: 5,000 ETB entry → Win 40,000,000 ETB</li></ul></div>
              <div className="flex gap-3 pt-4"><button onClick={createMerkatoPool} disabled={loading} className="flex-1 bg-gradient-to-r from-yellow-600 to-orange-600 text-white py-3 rounded-lg font-semibold hover:shadow-lg transition">{loading ? 'Creating...' : '✨ Create Merkato Pool'}</button><button onClick={() => setShowMerkatoModal(false)} className="flex-1 border border-gray-300 py-3 rounded-lg hover:bg-gray-50">Cancel</button></div>
            </div>
          </div>
        </div>
      )}

      {showEditMerkatoModal && editingMerkatoPool && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-md w-full">
            <div className="sticky top-0 bg-white border-b p-5 flex justify-between items-center">
              <h2 className="text-xl font-bold">✏️ Edit Merkato VIP Pool</h2>
              <button onClick={() => setShowEditMerkatoModal(false)} className="text-gray-500 hover:text-gray-700 text-2xl">×</button>
            </div>
            <div className="p-6 space-y-5">
              <div className="bg-gray-100 rounded-xl p-4 text-center"><p className="font-bold">{editingMerkatoPool.name}</p><p className="text-xs text-gray-500">{editingMerkatoPool.tier === 'daily' ? 'Daily Millionaire' : editingMerkatoPool.tier === 'weekly' ? 'Weekly Mega Winner' : 'Monthly Winner'}</p></div>
              <div><label className="block text-sm font-medium text-gray-700 mb-1">Pool Name</label><input type="text" value={editMerkatoData.name} onChange={(e) => setEditMerkatoData({...editMerkatoData, name: e.target.value})} className="w-full border rounded-lg px-3 py-2" /></div>
              <div className="grid grid-cols-2 gap-4"><div><label className="block text-sm font-medium text-gray-700 mb-1">Entry Fee (ETB)</label><input type="number" value={editMerkatoData.contribution_amount} onChange={(e) => setEditMerkatoData({...editMerkatoData, contribution_amount: parseInt(e.target.value)})} className="w-full border rounded-lg px-3 py-2" /></div><div><label className="block text-sm font-medium text-gray-700 mb-1">Prize Amount (ETB)</label><input type="number" value={editMerkatoData.prize_amount} onChange={(e) => setEditMerkatoData({...editMerkatoData, prize_amount: parseInt(e.target.value)})} className="w-full border rounded-lg px-3 py-2" /></div></div>
              <div><label className="block text-sm font-medium text-gray-700 mb-1">Draw Time</label><input type="datetime-local" value={editMerkatoData.draw_time} onChange={(e) => setEditMerkatoData({...editMerkatoData, draw_time: e.target.value})} className="w-full border rounded-lg px-3 py-2" /></div>
              <div className="flex gap-3 pt-4"><button onClick={updateMerkatoPool} disabled={loading} className="flex-1 bg-gradient-to-r from-yellow-600 to-orange-600 text-white py-2 rounded-lg font-semibold">{loading ? 'Saving...' : '💾 Save Changes'}</button><button onClick={() => setShowEditMerkatoModal(false)} className="flex-1 border border-gray-300 py-2 rounded-lg">Cancel</button></div>
            </div>
          </div>
        </div>
      )}

      {showAnnouncementModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="bg-white rounded-2xl max-w-md w-full p-6">
            <h3 className="text-xl font-bold mb-4">Create Announcement</h3>
            <input type="text" placeholder="Title" className="w-full border rounded-lg p-2 mb-3" value={newAnnouncement.title} onChange={(e) => setNewAnnouncement({...newAnnouncement, title: e.target.value})} />
            <textarea placeholder="Message" rows="4" className="w-full border rounded-lg p-2 mb-3" value={newAnnouncement.message} onChange={(e) => setNewAnnouncement({...newAnnouncement, message: e.target.value})}></textarea>
            <select className="w-full border rounded-lg p-2 mb-4" value={newAnnouncement.target_audience} onChange={(e) => setNewAnnouncement({...newAnnouncement, target_audience: e.target.value})}>
              <option value="all">All Users</option>
              <option value="agents">Agents</option>
              <option value="vendors">Vendors</option>
              <option value="individuals">Individuals</option>
            </select>
            <div className="flex gap-3">
              <button onClick={createAnnouncement} className="flex-1 bg-blue-600 text-white py-2 rounded-lg">Publish</button>
              <button onClick={() => setShowAnnouncementModal(false)} className="flex-1 bg-gray-200 py-2 rounded-lg">Cancel</button>
            </div>
          </div>
        </div>
      )}

      {showDocumentModal && viewingDocument && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
            <div className="sticky top-0 bg-white border-b p-4 flex justify-between items-center">
              <h3 className="font-bold text-lg">Document Viewer</h3>
              <button onClick={() => { setShowDocumentModal(false); setViewingDocument(null); }} className="text-gray-500 text-2xl">×</button>
            </div>
            <div className="p-4">
              {viewingDocument && viewingDocument.match(/\.(jpg|jpeg|png|gif|webp)$/i) ? (
                <img src={viewingDocument} alt="Document" className="w-full rounded-lg" />
              ) : viewingDocument && viewingDocument.match(/\.(pdf)$/i) ? (
                <iframe src={viewingDocument} className="w-full h-[70vh]" title="Document" />
              ) : (
                <div className="text-center py-12">
                  <div className="text-6xl mb-4">📄</div>
                  <p className="text-gray-500">Document preview not available</p>
                  <a href={viewingDocument} target="_blank" rel="noopener noreferrer" className="mt-4 inline-block bg-blue-600 text-white px-6 py-2 rounded-lg font-semibold">Open in new tab</a>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </AdminLayout>
  );
}
