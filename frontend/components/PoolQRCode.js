import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import toast from 'react-hot-toast';

export default function PoolQRCode({ poolId, poolName, url, description, listedAt }) {
  const [dataUrl, setDataUrl] = useState('');
  const [poolUrl, setPoolUrl] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!poolId && !url) return;
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://abbaa-carraa-ethiopia.vercel.app';
    let targetUrl;
    try {
      targetUrl = url ? new URL(url, origin).toString() : origin + '/pools/' + encodeURIComponent(poolId);
    } catch (_) {
      targetUrl = origin + '/pools/' + encodeURIComponent(poolId);
    }
    setPoolUrl(targetUrl);
    QRCode.toDataURL(targetUrl, { width: 520, margin: 2, errorCorrectionLevel: 'H', color: { dark: '#102A43', light: '#FFFFFF' } })
      .then(setDataUrl).catch(() => toast.error('QR code could not be generated.'));
  }, [poolId, url]);

  if (!poolId && !url) return null;
  const displayName = poolName || 'Abbaa Carraa Pool';
  const displayDescription = description || 'Discover the details, check availability and join this pool on Abbaa Carraa Ethiopia.';
  const dateLabel = listedAt && !Number.isNaN(new Date(listedAt).getTime())
    ? new Date(listedAt).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })
    : 'Listing date unavailable';

  const copyLink = async () => {
    if (!poolUrl) return;
    const legacyCopy = () => {
      const field = document.createElement('textarea');
      field.value = poolUrl;
      field.setAttribute('readonly', '');
      field.style.position = 'fixed';
      field.style.opacity = '0';
      document.body.appendChild(field);
      field.select();
      const copied = document.execCommand('copy');
      document.body.removeChild(field);
      if (!copied) throw new Error('Copy is not supported.');
    };
    try {
      if (navigator.clipboard && window.isSecureContext) {
        try {
          await navigator.clipboard.writeText(poolUrl);
        } catch (_) {
          legacyCopy();
        }
      } else {
        legacyCopy();
      }
      toast.success('Pool link copied.');
    } catch (_) {
      toast.error('Copy failed. Select and copy the pool link shown below.');
    }
  };

  const downloadCard = async () => {
    if (!dataUrl) return;
    setBusy(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 1080;
      canvas.height = 1350;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');
      const gradient = ctx.createLinearGradient(0, 0, 1080, 1350);
      gradient.addColorStop(0, '#064e3b');
      gradient.addColorStop(0.55, '#0f766e');
      gradient.addColorStop(1, '#0c4a6e');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 1080, 1350);
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.beginPath(); ctx.roundRect(44, 44, 992, 1262, 42); ctx.fill();

      ctx.fillStyle = '#d1fae5';
      ctx.font = 'bold 32px Arial';
      ctx.fillText('ABBAA CARRAA ETHIOPIA', 90, 118);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 58px Arial';
      const titleWords = displayName.split(/\s+/);
      let titleLines = [], line = '';
      for (const word of titleWords) {
        const next = line ? line + ' ' + word : word;
        if (ctx.measureText(next).width > 900 && line) { titleLines.push(line); line = word; }
        else line = next;
      }
      if (line) titleLines.push(line);
      titleLines.slice(0, 2).forEach((part, i) => ctx.fillText(part, 90, 230 + i * 68));

      ctx.fillStyle = '#d1fae5';
      ctx.font = '28px Arial';
      const descWords = displayDescription.split(/\s+/);
      let descLines = [], descLine = '';
      for (const word of descWords) {
        const next = descLine ? descLine + ' ' + word : word;
        if (ctx.measureText(next).width > 890 && descLine) { descLines.push(descLine); descLine = word; }
        else descLine = next;
      }
      if (descLine) descLines.push(descLine);
      descLines.slice(0, 3).forEach((part, i) => ctx.fillText(part, 90, 390 + i * 42));
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 26px Arial';
      ctx.fillText('LISTED', 90, 560);
      ctx.font = '26px Arial';
      ctx.fillStyle = '#d1fae5';
      ctx.fillText(dateLabel, 210, 560);

      const qrImage = new Image();
      qrImage.src = dataUrl;
      await new Promise((resolve, reject) => { qrImage.onload = resolve; qrImage.onerror = reject; });
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.roundRect(270, 620, 540, 540, 28); ctx.fill();
      ctx.drawImage(qrImage, 310, 660, 460, 460);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 36px Arial';
      ctx.fillText('COME AND JOIN THIS POOL!', 540, 1220);
      ctx.font = '24px Arial';
      ctx.fillStyle = '#d1fae5';
      ctx.fillText('Scan the QR code to explore and participate', 540, 1265);
      const anchor = document.createElement('a');
      anchor.download = 'abbaa-carraa-' + String(poolId || 'pool').replace(/[^a-zA-Z0-9_-]/g, '-') + '-invite.png';
      anchor.href = canvas.toDataURL('image/png');
      anchor.click();
      toast.success('Branded pool invitation downloaded.');
    } catch (error) {
      console.error('Pool invitation download failed:', error);
      toast.error('Could not create the invitation image.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mb-6 overflow-hidden rounded-2xl border border-emerald-100 bg-white shadow-sm">
      <div className="bg-gradient-to-r from-emerald-800 via-teal-700 to-cyan-800 px-5 py-5 text-white sm:px-7">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-emerald-100">Abbaa Carraa Ethiopia · Share this opportunity</p>
        <h2 className="mt-2 text-2xl font-extrabold sm:text-3xl">Come and join this pool!</h2>
        <p className="mt-1 max-w-3xl text-sm leading-6 text-emerald-50">Invite friends and family. Scan the code to view the pool details and join when participation is available.</p>
      </div>
      <div className="flex flex-col items-center gap-6 p-5 sm:flex-row sm:items-start sm:p-7">
        <div className="shrink-0 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
          {dataUrl ? <img src={dataUrl} alt={'QR code for ' + displayName} className="h-40 w-40" /> : <div className="flex h-40 w-40 items-center justify-center text-sm text-slate-500">Preparing QR code…</div>}
        </div>
        <div className="min-w-0 flex-1 text-center sm:text-left">
          <h3 className="text-xl font-bold text-slate-900">{displayName}</h3>
          <p className="mt-2 text-sm leading-6 text-slate-600">{displayDescription}</p>
          <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Listed: <span className="normal-case font-medium">{dateLabel}</span></p>
          <div className="mt-5 flex flex-wrap justify-center gap-2 sm:justify-start">
            <button type="button" onClick={downloadCard} disabled={!dataUrl || busy} className="rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50">{busy ? 'Preparing image…' : 'Download invitation (PNG)'}</button>
            <a href={'https://t.me/share/url?url=' + encodeURIComponent(poolUrl) + '&text=' + encodeURIComponent('Come and join ' + displayName + ' on Abbaa Carraa Ethiopia!')} target="_blank" rel="noreferrer" className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50">Share on Telegram</a>
            <button type="button" onClick={copyLink} className="rounded-xl border border-emerald-700 px-4 py-2.5 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-50">Copy pool link</button>
          </div>
          <div className="mt-4 rounded-lg bg-slate-50 px-3 py-2 text-left"><p className="break-all text-xs text-slate-600">{poolUrl || 'Preparing pool link…'}</p></div>
        </div>
      </div>
    </section>
  );
}
