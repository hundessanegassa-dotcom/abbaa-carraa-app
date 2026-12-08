// components/TicketImage.js - COMPLETE PRODUCTION CODE
import { useState, useRef, useEffect } from 'react';
import toast from 'react-hot-toast';
import { supabase } from '../lib/supabase';

export default function TicketImage({ 
  participant, 
  pool, 
  isVerified = false,
  seatNumbers = [],
  ticketNumber = '',
  amount = 0,
  createdAt = null,
  poolType = 'regular',
  show3D = false,
  language = 'en',
  onDownload,
  onClose
}) {
  const ticketRef = useRef(null);
  const [downloading, setDownloading] = useState(false);
  const [imageLoaded, setImageLoaded] = useState(true);

  // Format date
  const formatDate = (date) => {
    if (!date) return 'N/A';
    return new Date(date).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    });
  };

  // Get pool type label
  const getPoolTypeLabel = () => {
    const labels = {
      regular: 'Regular Pool',
      merkato: 'Merkato VIP',
      city: 'City VIP'
    };
    return labels[poolType] || poolType;
  };

  // Get status text
  const getStatusText = () => {
    if (isVerified) {
      return '✅ Verified';
    }
    return '⏳ Unverified';
  };

  const getStatusSubText = () => {
    if (isVerified) {
      return '✅ Payment verified';
    }
    return 'Unverified until payment is confirmed';
  };

  const getStatusColor = () => {
    return isVerified ? 'border-green-500' : 'border-yellow-500';
  };

  const getStatusBg = () => {
    return isVerified ? 'bg-green-50' : 'bg-yellow-50';
  };

  const getFooterStamp = () => {
    if (isVerified) {
      return '🔒 Verified Ticket';
    }
    return '⏳ Pending Verification';
  };

  const getFooterStampColor = () => {
    return isVerified ? 'text-green-600' : 'text-yellow-600';
  };

  // Get prize display
  const getPrizeDisplay = () => {
    if (pool?.prize_name) return pool.prize_name;
    if (pool?.name) return pool.name;
    if (pool?.labelEn && pool?.labelAm) {
      return language === 'am' ? pool.labelAm : pool.labelEn;
    }
    return 'Prize';
  };

  const getPrizeAmount = () => {
    return pool?.target_amount || pool?.prize || 0;
  };

  // Get ticket number
  const getTicketNumber = () => {
    return ticketNumber || participant?.ticket_number || 'N/A';
  };

  // Get participant name
  const getParticipantName = () => {
    return participant?.user_name || participant?.full_name || 'N/A';
  };

  // Get seat numbers
  const getSeatNumbers = () => {
    const seats = seatNumbers?.length > 0 ? seatNumbers : participant?.seat_numbers || [];
    return seats.length > 0 ? seats.join(', ') : 'N/A';
  };

  // Get amount
  const getAmount = () => {
    return amount || participant?.contribution_amount || participant?.amount || 0;
  };

  // Get created date
  const getCreatedDate = () => {
    return createdAt || participant?.created_at || participant?.createdAt || null;
  };

  // Download ticket as PNG
  const downloadTicket = async () => {
    setDownloading(true);
    try {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      const contributionId = participant?.contribution_id || participant?.id;
      if (!session?.access_token || !contributionId) {
        throw new Error('A verified contribution record is required to download an official ticket');
      }
      const response = await fetch('/api/generate-ticket', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
        body: JSON.stringify({ participantId: contributionId, programType: poolType })
      });
      const result = await response.json();
      if (!response.ok || !result.ticketNumber) throw new Error(result.error || 'Ticket is not available yet');

      let ticketBlob;
      if (result.ticket?.qrCodeDataUrl) {
        // Render the downloadable ticket in the participant's browser so it uses
        // installed system fonts instead of server-side SVG font substitution.
        const ticket = result.ticket;
        const canvas = document.createElement('canvas');
        canvas.width = 1200;
        canvas.height = 1800;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Your browser could not prepare the ticket image');

        const font = 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif';
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(24, 24, 1152, 1752);
        ctx.strokeStyle = '#0f766e';
        ctx.lineWidth = 10;
        ctx.strokeRect(24, 24, 1152, 1752);
        ctx.fillStyle = '#0f766e';
        ctx.fillRect(29, 29, 1142, 260);

        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#ffffff';
        ctx.font = '800 58px ' + font;
        ctx.fillText('PRIZEHUB ETHIOPIA', 600, 112);
        ctx.font = '600 32px ' + font;
        ctx.fillText('OFFICIAL PARTICIPATION TICKET', 600, 205);

        const drawLabel = (label, value, y) => {
          ctx.textAlign = 'left';
          ctx.fillStyle = '#64748b';
          ctx.font = '600 27px ' + font;
          ctx.fillText(label.toUpperCase(), 120, y);
          ctx.textAlign = 'right';
          ctx.fillStyle = '#0f172a';
          ctx.font = '700 34px ' + font;
          ctx.fillText(String(value || 'N/A'), 1080, y, 850);
          ctx.strokeStyle = '#e2e8f0';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(120, y + 48);
          ctx.lineTo(1080, y + 48);
          ctx.stroke();
        };

        ctx.fillStyle = '#64748b';
        ctx.font = '700 24px ' + font;
        ctx.fillText('PROGRAM / PRIZE', 600, 365);
        ctx.fillStyle = '#0f172a';
        ctx.font = '800 44px ' + font;
        ctx.fillText(String(ticket.poolName || getPrizeDisplay()), 600, 435, 960);

        ctx.fillStyle = '#dcfce7';
        ctx.fillRect(430, 500, 340, 56);
        ctx.fillStyle = '#166534';
        ctx.font = '800 25px ' + font;
        ctx.fillText('PAYMENT VERIFIED', 600, 528);

        drawLabel('Ticket number', ticket.ticketNumber || result.ticketNumber, 650);
        drawLabel('Participant', ticket.participantName || getParticipantName(), 790);
        drawLabel('Seats', (ticket.seats || seatNumbers || []).join(', ') || getSeatNumbers(), 930);
        drawLabel('Contribution', 'ETB ' + Number(ticket.amount || getAmount()).toLocaleString('en-US'), 1070);
        if (Number(ticket.prizeAmount || 0) > 0) {
          drawLabel('Prize value', 'ETB ' + Number(ticket.prizeAmount).toLocaleString('en-US'), 1210);
        } else {
          drawLabel('Program', getPoolTypeLabel(), 1210);
        }
        drawLabel('Issue date', formatDate(ticket.createdAt || getCreatedDate()), 1350);

        const qrImage = new Image();
        await new Promise((resolve, reject) => {
          qrImage.onload = resolve;
          qrImage.onerror = () => reject(new Error('Ticket verification QR could not be prepared'));
          qrImage.src = ticket.qrCodeDataUrl;
        });
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(440, 1440, 320, 320);
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 2;
        ctx.strokeRect(440, 1440, 320, 320);
        ctx.drawImage(qrImage, 455, 1455, 290, 290);
        ctx.textAlign = 'center';
        ctx.fillStyle = '#475569';
        ctx.font = '600 22px ' + font;
        ctx.fillText('Scan to verify ticket status', 600, 1780);

        ticketBlob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        if (!ticketBlob) throw new Error('The PNG ticket could not be generated');
      } else if (result.imageUrl) {
        const imageResponse = await fetch(result.imageUrl);
        if (!imageResponse.ok) throw new Error('The generated ticket image could not be read');
        ticketBlob = await imageResponse.blob();
      } else {
        throw new Error('The ticket image is not available yet');
      }

      const objectUrl = URL.createObjectURL(ticketBlob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = 'PrizeHub-Ticket-' + result.ticketNumber + '.png';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
      toast.success('Readable ticket PNG downloaded!');
      if (onDownload) onDownload();
    } catch (error) {
      console.error('Official ticket download failed:', error);
      toast.error(error.message || 'Ticket is not available yet');
    } finally {
      setDownloading(false);
    }
  };

  // Get 3D transform
  const get3DTransform = () => {
    if (!show3D) return 'none';
    return 'perspective(800px) rotateY(3deg) scale(1.01)';
  };

  return (
    <div className="space-y-4">
      {/* Ticket Display */}
      <div 
        ref={ticketRef}
        className={`border-4 ${getStatusColor()} rounded-2xl p-8 bg-white shadow-xl relative`}
        style={{
          transform: get3DTransform(),
          transformStyle: 'preserve-3d',
          width: '100%',
          maxWidth: '800px',
          minHeight: '500px',
          margin: '0 auto'
        }}
      >
        {/* Watermark */}
        <div className="absolute bottom-20 right-8 text-8xl opacity-5 pointer-events-none font-black select-none">
          {isVerified ? '✅' : '🎫'}
        </div>

        {/* QR Code Placeholder */}
        <div className="absolute bottom-6 right-6 w-16 h-16 bg-gray-100 border-2 border-dashed border-gray-300 rounded-lg flex items-center justify-center text-[10px] text-gray-400 select-none">
          QR
        </div>

        {/* Ticket Header */}
        <div className="text-center border-b-2 border-gray-200 pb-4 mb-4">
          <div className="flex justify-between items-center">
            <span className="text-3xl">🎫</span>
            <span className="text-3xl">{isVerified ? '✅' : '🎫'}</span>
          </div>
          <h3 className="text-2xl font-bold text-gray-800 mt-1">Abbaa Carraa</h3>
          <p className="text-sm text-gray-500">
            {getPoolTypeLabel()}
            {poolType === 'merkato' && participant?.tier && (
              <span className="ml-2 inline-block bg-blue-600 text-white text-[10px] font-bold px-2 py-0.5 rounded-full">
                {language === 'am' ? participant.tier : participant.tier}
              </span>
            )}
          </p>
        </div>

        {/* Status Badge */}
        <div className={`${getStatusBg()} rounded-lg p-3 mb-4 text-center border-2 ${getStatusColor()}`}>
          <span className={`font-bold text-sm ${isVerified ? 'text-green-600' : 'text-yellow-600'}`}>
            {getStatusText()}
          </span>
          <p className={`text-xs mt-1 ${isVerified ? 'text-green-600' : 'text-gray-500'}`}>
            {getStatusSubText()}
          </p>
        </div>

        {/* Ticket Details */}
        <div className="space-y-2 text-sm">
          <div className="flex justify-between py-2 border-b border-gray-100">
            <span className="text-gray-500 font-medium">
              {'🎯 Prize'}
            </span>
            <span className="font-bold text-orange-600">
              {getPrizeDisplay()} - ETB {getPrizeAmount().toLocaleString()}
            </span>
          </div>
          
          <div className="flex justify-between py-2 border-b border-gray-100">
            <span className="text-gray-500 font-medium">
              {'🔢 Ticket Number'}
            </span>
            <span className="font-mono font-bold text-gray-800 tracking-wider">
              {getTicketNumber()}
            </span>
          </div>
          
          <div className="flex justify-between py-2 border-b border-gray-100">
            <span className="text-gray-500 font-medium">
              {'👤 Name'}
            </span>
            <span className="font-semibold text-gray-800">
              {getParticipantName()}
            </span>
          </div>
          
          <div className="flex justify-between py-2 border-b border-gray-100">
            <span className="text-gray-500 font-medium">
              {'💺 Seats'}
            </span>
            <span className="font-semibold text-blue-600">
              {getSeatNumbers()}
            </span>
          </div>
          
          <div className="flex justify-between py-2 border-b border-gray-100">
            <span className="text-gray-500 font-medium">
              {'💰 Amount'}
            </span>
            <span className="font-bold text-green-600">
              ETB {getAmount().toLocaleString()}
            </span>
          </div>
          
          <div className="flex justify-between py-2">
            <span className="text-gray-500 font-medium">
              {'📅 Date'}
            </span>
            <span className="text-gray-600">
              {formatDate(getCreatedDate())}
            </span>
          </div>
        </div>

        {/* Footer */}
        <div className="mt-4 pt-4 border-t-2 border-gray-200 text-center">
          <div className="flex justify-center gap-4 text-xs text-gray-400">
            <span>{formatDate(getCreatedDate())}</span>
            <span>•</span>
            <span>{'Abbaa Carraa'}</span>
            <span>•</span>
            <span>{isVerified ? '✅' : '⏳'}</span>
          </div>
          <div className={`mt-1 font-medium text-xs ${getFooterStampColor()}`}>
            {getFooterStamp()}
          </div>
        </div>
      </div>

      {/* Download Button */}
      <div className="text-center">
        <button
          onClick={downloadTicket}
          disabled={downloading || !isVerified}
          className="bg-gradient-to-r from-green-600 to-teal-600 hover:from-green-700 hover:to-teal-700 text-white px-8 py-3 rounded-xl font-semibold transition transform hover:scale-105 disabled:opacity-50 disabled:cursor-not-allowed shadow-lg w-full max-w-md"
        >
          {downloading ? (
            <div className="flex items-center justify-center gap-2">
              <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white"></div>
              {'Downloading...'}
            </div>
          ) : (
            <div className="flex items-center justify-center gap-2">
              <span>📥</span>
              {'Download Ticket'}
            </div>
          )}
        </button>
        
        <p className="text-xs text-gray-400 mt-2">
          {isVerified
            ? ('Download ticket as PNG image')
            : ('Available after payment verification')}
        </p>
      </div>

      {onClose && (
        <button
          onClick={onClose}
          className="w-full max-w-md mx-auto block mt-2 bg-gray-200 hover:bg-gray-300 text-gray-700 py-2 rounded-lg font-semibold transition"
        >
          {'Close'}
        </button>
      )}
    </div>
  );
}
