// pages/admin/bank-transfers.js - COMPLETE with improvements
export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';
import { useState, useEffect } from 'react';
import { supabase } from '../../lib/supabase';
import { useRouter } from 'next/router';
import toast from 'react-hot-toast';
import AdminLayout from '../../components/admin/AdminLayout';

export default function AdminBankTransfers() {
  const router = useRouter();
  const [transfers, setTransfers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [selectedTransfer, setSelectedTransfer] = useState(null);
  const [proofPreviewUrl, setProofPreviewUrl] = useState(null);
  const [processing, setProcessing] = useState(false);
  const [stats, setStats] = useState({
    pending: 0,
    verified: 0,
    rejected: 0,
    total: 0
  });

  useEffect(() => {
    checkAdmin();
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function loadPrivateProof() {
      setProofPreviewUrl(null);
      if (!selectedTransfer?.proof_image) return;
      try {
        const { data: { session }, error: sessionError } = await supabase.auth.getSession();
        if (sessionError || !session?.access_token) throw new Error('Please sign in again');
        const response = await fetch('/api/admin/storage/signed-url', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + session.access_token
          },
          body: JSON.stringify({ bucket: 'payment-proofs', path: selectedTransfer.proof_image })
        });
        const result = await response.json();
        if (!response.ok || !result.signedUrl) throw new Error(result.error || 'Could not open screenshot');
        if (!cancelled) setProofPreviewUrl(result.signedUrl);
      } catch (error) {
        if (!cancelled) toast.error(error.message || 'Could not open screenshot');
      }
    }
    loadPrivateProof();
    return () => { cancelled = true; };
  }, [selectedTransfer]);

  async function checkAdmin() {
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

      const { data: adminRecord } = await supabase
        .from('admins')
        .select('*')
        .eq('user_id', user.id)
        .eq('is_active', true)
        .maybeSingle();

      if (profile?.role !== 'admin' && !adminRecord) {
        toast.error('Admin access required');
        router.push('/dashboard');
        return;
      }

      setIsAdmin(true);
      await fetchTransfers();
    } catch (error) {
      console.error('Admin check error:', error);
      toast.error('Failed to verify admin access');
      router.push('/dashboard');
    }
  }

  async function fetchTransfers() {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('bank_transfers')
        .select(`
          *,
          profiles!user_id (id, full_name, email, phone),
          pools!pool_id (id, prize_name, target_amount, current_amount)
        `)
        .eq('status', 'pending')
        .order('created_at', { ascending: false });

      if (error) throw error;
      setTransfers(data || []);
      
      // Get stats
      const { data: allTransfers } = await supabase
        .from('bank_transfers')
        .select('status');
      
      if (allTransfers) {
        const pending = allTransfers.filter(t => t.status === 'pending').length;
        const verified = allTransfers.filter(t => t.status === 'verified').length;
        const rejected = allTransfers.filter(t => t.status === 'rejected').length;
        setStats({ pending, verified, rejected, total: allTransfers.length });
      }
    } catch (error) {
      console.error('Error fetching transfers:', error);
      toast.error('Failed to load transfers');
    } finally {
      setLoading(false);
    }
  }

  async function reviewTransfer(transferId, approved) {
    setProcessing(true);
    const toastId = toast.loading(approved ? 'Verifying payment...' : 'Rejecting payment...');
    try {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session?.access_token) throw new Error('Please sign in again');
      const response = await fetch('/api/admin/bank-transfers/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + session.access_token
        },
        body: JSON.stringify({ transferId, approved })
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || 'Bank transfer review failed');
      toast.success(approved ? 'Payment verified and seats confirmed' : 'Payment rejected and held seats released', { id: toastId });
      await fetchTransfers();
      setSelectedTransfer(null);
    } catch (error) {
      console.error('Bank transfer review failed:', error);
      toast.error(error.message || 'Bank transfer review failed', { id: toastId });
    } finally {
      setProcessing(false);
    }
  }

  async function verifyTransfer(transferId) {
    return reviewTransfer(transferId, true);
  }

  async function rejectTransfer(transferId) {
    return reviewTransfer(transferId, false);
  }

  if (!isAdmin) return null;
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
      </div>
    );
  }

  return (
    <AdminLayout
      title="Bank Transfer Verification"
      subtitle={`${transfers.length} pending transfers to verify`}
      icon="🏦"
      user={user}
      profile={profile}
      activeTab="bank-transfers"
    >
      {/* Stats Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <div className="bg-yellow-50 rounded-xl p-4 text-center border border-yellow-200">
          <p className="text-2xl font-bold text-yellow-600">{stats.pending}</p>
          <p className="text-xs text-gray-500">⏳ Pending</p>
        </div>
        <div className="bg-green-50 rounded-xl p-4 text-center border border-green-200">
          <p className="text-2xl font-bold text-green-600">{stats.verified}</p>
          <p className="text-xs text-gray-500">✅ Verified</p>
        </div>
        <div className="bg-red-50 rounded-xl p-4 text-center border border-red-200">
          <p className="text-2xl font-bold text-red-600">{stats.rejected}</p>
          <p className="text-xs text-gray-500">❌ Rejected</p>
        </div>
        <div className="bg-blue-50 rounded-xl p-4 text-center border border-blue-200">
          <p className="text-2xl font-bold text-blue-600">{stats.total}</p>
          <p className="text-xs text-gray-500">📋 Total</p>
        </div>
      </div>

      {transfers.length === 0 ? (
        <div className="bg-white rounded-xl shadow p-12 text-center border border-gray-200">
          <div className="text-5xl mb-3">✅</div>
          <p className="text-gray-500 text-lg">No pending bank transfers to verify</p>
          <p className="text-sm text-gray-400 mt-2">All transfers have been processed</p>
          <button
            onClick={fetchTransfers}
            className="mt-4 bg-blue-600 text-white px-4 py-2 rounded-lg text-sm hover:bg-blue-700 transition"
          >
            🔄 Refresh
          </button>
        </div>
      ) : (
        <div className="bg-white rounded-xl shadow overflow-hidden border border-gray-200">
          <div className="px-6 py-4 bg-gray-50 border-b flex justify-between items-center">
            <h2 className="font-bold text-lg">Pending Transfers ({transfers.length})</h2>
            <button
              onClick={fetchTransfers}
              className="bg-blue-600 text-white px-3 py-1.5 rounded-lg text-sm hover:bg-blue-700 transition flex items-center gap-1"
            >
              🔄 Refresh
            </button>
          </div>
          <div className="divide-y divide-gray-200">
            {transfers.map((transfer) => (
              <div key={transfer.id} className="p-5 hover:bg-gray-50 transition">
                <div className="flex flex-wrap justify-between items-start gap-4">
                  <div className="space-y-1 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-bold text-lg">{transfer.pools?.prize_name || 'Unknown Pool'}</h3>
                      <span className="bg-yellow-100 text-yellow-800 text-xs px-2 py-0.5 rounded-full">
                        ⏳ Pending
                      </span>
                      <span className="bg-blue-100 text-blue-800 text-xs px-2 py-0.5 rounded-full">
                        ETB {transfer.amount?.toLocaleString()}
                      </span>
                    </div>
                    <p className="text-gray-600 text-sm flex items-center gap-1">
                      👤 {transfer.profiles?.full_name || 'Unknown User'} 
                      <span className="text-gray-400">({transfer.profiles?.email || 'No email'})</span>
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-1 text-sm">
                      <p className="text-gray-500">📞 {transfer.profiles?.phone || 'No phone'}</p>
                      <p className="text-gray-500">🔖 {transfer.reference || 'No reference'}</p>
                      <p className="text-gray-500">🎟️ Seats: {transfer.seat_numbers?.join(', ') || 'N/A'}</p>
                      <p className="text-gray-400 text-xs col-span-full">
                        📅 Submitted: {new Date(transfer.created_at).toLocaleString()}
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => setSelectedTransfer(transfer)}
                    disabled={processing}
                    className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg text-sm font-semibold transition disabled:opacity-50 flex items-center gap-1"
                  >
                    📸 View Proof
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Proof Modal */}
      {selectedTransfer && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4" onClick={() => !processing && setSelectedTransfer(null)}>
          <div className="bg-white rounded-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="sticky top-0 bg-white border-b p-5 flex justify-between items-center">
              <h2 className="text-xl font-bold">📸 Payment Proof</h2>
              <button 
                onClick={() => setSelectedTransfer(null)} 
                className="text-gray-500 hover:text-gray-700 text-2xl transition"
                disabled={processing}
              >
                ✕
              </button>
            </div>
            <div className="p-6">
              {/* Proof Image */}
              <div className="mb-4 border rounded-lg overflow-hidden bg-gray-100">
                {selectedTransfer.proof_image ? (
                  <img
                    src={proofPreviewUrl || ''}
                    alt="Payment Proof"
                    className="w-full h-auto max-h-[400px] object-contain"
                    onError={(e) => {
                      e.target.src = '/placeholder-image.png';
                      e.target.alt = 'Image not available';
                    }}
                  />
                ) : (
                  <div className="p-8 text-center text-gray-400">
                    <div className="text-4xl mb-2">🖼️</div>
                    <p>No proof image uploaded</p>
                  </div>
                )}
              </div>

              {/* Transfer Details */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-gray-50 rounded-lg p-4 mb-6">
                <p><strong>👤 User:</strong> {selectedTransfer.profiles?.full_name || 'N/A'}</p>
                <p><strong>📞 Phone:</strong> {selectedTransfer.profiles?.phone || 'N/A'}</p>
                <p><strong>💰 Amount:</strong> ETB {selectedTransfer.amount?.toLocaleString()}</p>
                <p><strong>🔖 Reference:</strong> {selectedTransfer.reference || 'N/A'}</p>
                <p><strong>🎯 Pool:</strong> {selectedTransfer.pools?.prize_name || 'N/A'}</p>
                <p><strong>🎟️ Seats:</strong> {selectedTransfer.seat_numbers?.join(', ') || 'N/A'}</p>
                <p className="col-span-full"><strong>📅 Submitted:</strong> {new Date(selectedTransfer.created_at).toLocaleString()}</p>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-wrap gap-3">
                <button
                  onClick={() => verifyTransfer(
                    selectedTransfer.id,
                    selectedTransfer.user_id,
                    selectedTransfer.pool_id,
                    selectedTransfer.amount,
                    selectedTransfer.seat_numbers
                  )}
                  disabled={processing}
                  className="flex-1 min-w-[120px] bg-green-600 hover:bg-green-700 text-white py-2.5 rounded-lg font-semibold transition disabled:opacity-50"
                >
                  {processing ? '⏳ Processing...' : '✅ Verify & Confirm'}
                </button>
                <button
                  onClick={() => rejectTransfer(
                    selectedTransfer.id,
                    selectedTransfer.user_id,
                    selectedTransfer.pool_id,
                    selectedTransfer.seat_numbers
                  )}
                  disabled={processing}
                  className="flex-1 min-w-[120px] bg-red-600 hover:bg-red-700 text-white py-2.5 rounded-lg font-semibold transition disabled:opacity-50"
                >
                  ❌ Reject
                </button>
                <button
                  onClick={() => setSelectedTransfer(null)}
                  className="flex-1 min-w-[120px] bg-gray-300 hover:bg-gray-400 text-gray-700 py-2.5 rounded-lg font-semibold transition"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </AdminLayout>
  );
}
