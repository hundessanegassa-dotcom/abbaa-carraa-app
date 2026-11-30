// pages/payment/merkato.js - Fixed with proper ticket generation
import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/router';
import { supabase } from '../../lib/supabase';
import Head from 'next/head';
import toast from 'react-hot-toast';
import BankTransferUpload from '../../components/BankTransferUpload';

export default function MerkatoPayment() {
  const router = useRouter();
  const isMounted = useRef(true);
  const { type, participant, seats, amount } = router.query;
  const [user, setUser] = useState(null);
  const [participantData, setParticipantData] = useState(null);
  const [poolInfo, setPoolInfo] = useState(null);
  const [showPayment, setShowPayment] = useState(true);
  const [ticketGenerated, setTicketGenerated] = useState(false);

  const vipPools = {
    daily: { name: "Daily Millionaire", entryFee: 500, prize: 1000000, totalSeats: 2400, drawDate: "Every Day at 8:00 PM" },
    weekly: { name: "Weekly Mega Winner", entryFee: 2500, prize: 10000000, totalSeats: 4800, drawDate: "Every Sunday at 6:00 PM" },
    monthly: { name: "Monthly Winner", entryFee: 5000, prize: 40000000, totalSeats: 9600, drawDate: "Last Day of Month at 8:00 PM" }
  };

  useEffect(() => {
    return () => {
      isMounted.current = false;
    };
  }, []);

  useEffect(() => {
    checkUser();
    if (type && vipPools[type]) {
      if (isMounted.current) setPoolInfo(vipPools[type]);
    }
  }, [type]);
  
  useEffect(() => {
    if (participant && user?.id) fetchParticipantData();
  }, [participant, user?.id]);

  const checkUser = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        router.push('/login');
        return;
      }
      if (isMounted.current) setUser(user);
    } catch (error) {
      console.error('Error checking user:', error);
      router.push('/login');
    }
  };

  const fetchParticipantData = async () => {
    try {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session?.access_token) throw new Error('Please sign in again');
      const response = await fetch(`/api/payments/manual/submit?programType=merkato&participantId=${encodeURIComponent(participant)}`, {
        headers: { Authorization: 'Bearer ' + session.access_token }
      });
      const result = await response.json();
      if (!response.ok || !result.participant) throw new Error(result.error || 'Participant record not found');
      if (isMounted.current) setParticipantData(result.participant);
    } catch (error) {
      console.error('Error fetching participant:', error);
    }
  };

  const handlePaymentSuccess = async (paymentSubmission) => {
    try {
      if (!user?.id || !participantData || participantData.user_id !== user.id) {
        throw new Error('This payment record does not belong to your account');
      }
      if (!paymentSubmission?.paymentProofPath) {
        throw new Error('Payment screenshot path is missing. Please submit it again.');
      }
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session?.access_token) throw new Error('Please sign in again');
      const response = await fetch('/api/payments/manual/submit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + session.access_token
        },
        body: JSON.stringify({
          programType: 'merkato',
          participantId: participant,
          paymentMethod: paymentSubmission.paymentMethod === 'cbe' ? 'bank_transfer' : 'telebirr',
          reference: paymentSubmission.reference || '',
          proofPath: paymentSubmission.paymentProofPath
        })
      });
      const result = await response.json();
      if (!response.ok || !result.success || !result.participant) {
        throw new Error(result.error || 'Payment proof could not be submitted');
      }
      if (isMounted.current) {
        setParticipantData(result.participant);
        setShowPayment(false);
        setTicketGenerated(true);
      }
      toast.success('Payment proof submitted. Your PNG ticket will be available after verification.');
    } catch (error) {
      console.error('Error submitting payment proof:', error);
      toast.error(error.message || 'Failed to submit payment proof');
    }
  };

  const getSeatNumbersArray = () => {
    if (!seats) return [];
    return typeof seats === 'string' ? seats.split(',').map(Number) : seats;
  };

  if (!poolInfo) return null;

  const seatNumbersArray = getSeatNumbersArray();
  const totalAmount = parseInt(amount) || poolInfo.entryFee * (seatNumbersArray.length || 1);

  return (
    <>
      <Head>
        <title>Payment - {poolInfo.name} | Abbaa Carraa</title>
      </Head>

      <div className="min-h-screen bg-gray-50 py-8">
        <div className="container mx-auto px-4 max-w-4xl">
          <button 
            onClick={() => router.back()} 
            className="text-gray-600 hover:text-gray-800 mb-4 inline-flex items-center gap-1"
          >
            ← Back
          </button>

          {showPayment && participantData && (
            <BankTransferUpload
              poolId={`merkato_${type}`}
              amount={totalAmount}
              seatNumbers={seatNumbersArray}
              onSuccess={handlePaymentSuccess}
              onClose={() => router.push('/merkato-seat?type=daily')}
            />
          )}

          {ticketGenerated && participantData && (
            <div className="bg-white rounded-2xl shadow-xl p-6">
              <h2 className="text-2xl font-bold text-center mb-6">Payment Submitted</h2>
              <div className="bg-amber-50 rounded-lg p-6 text-center">
                <p className="font-semibold text-amber-800">⏳ Awaiting payment verification</p>
                <p className="text-sm text-amber-700 mt-2">No official ticket is issued yet. After the payment is verified, your PNG ticket and QR verification code will be available in My Tickets.</p>
              </div>
              <div className="text-center mt-6">
                <button onClick={() => router.push('/dashboard')} className="mt-4 bg-gray-700 text-white px-6 py-2 rounded-lg font-semibold hover:bg-gray-800">
                  Go to Dashboard
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
