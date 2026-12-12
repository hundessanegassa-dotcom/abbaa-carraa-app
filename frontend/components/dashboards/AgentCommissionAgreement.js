import { useMemo, useState } from 'react';
import { supabase } from '../../lib/supabase';
import toast from 'react-hot-toast';

export default function AgentCommissionAgreement({ agent, onAccepted }) {
  const [hasScrolled, setHasScrolled] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [saving, setSaving] = useState(false);
  const rate = Number(agent?.approved_commission_rate);
  const version = useMemo(() => `agent-commission-v1-rate-${rate.toFixed(3)}`, [rate]);

  if (!agent || !Number.isFinite(rate)) return null;

  async function acceptAgreement() {
    if (!hasScrolled || !accepted || saving) return;
    setSaving(true);
    try {
      const { data, error } = await supabase.rpc('accept_agent_commission_agreement', {
        p_agreement_version: version
      });
      if (error) throw error;
      if (!data?.success) throw new Error('Agreement acceptance could not be confirmed.');
      toast.success('Your approved Agent Referral Earnings agreement is recorded.');
      onAccepted?.(data);
    } catch (error) {
      toast.error(error.message || 'Could not record agreement acceptance.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/70 p-4" role="dialog" aria-modal="true" aria-labelledby="agent-rate-agreement-title">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <header className="border-b p-6">
          <p className="text-xs font-bold uppercase tracking-wider text-amber-700">Action required</p>
          <h2 id="agent-rate-agreement-title" className="mt-1 text-2xl font-extrabold text-slate-900">Agent Referral Earnings Agreement</h2>
          <p className="mt-2 text-sm text-slate-600">Your Super Admin-approved Agent Referral Earnings rate is:</p>
          <p className="mt-1 text-4xl font-black text-emerald-700">{rate.toFixed(2)}%</p>
        </header>
        <div className="space-y-4 overflow-y-auto p-6" onScroll={event => {
          const el = event.currentTarget;
          if (el.scrollHeight - el.scrollTop <= el.clientHeight + 12) setHasScrolled(true);
        }}>
          <section>
            <h3 className="font-bold text-slate-900">1. Approved rate and calculation</h3>
            <p className="mt-1 text-sm leading-6 text-slate-700">You will earn {rate.toFixed(2)}% of eligible, verified contributions attributed to your valid referral links. This is your individual rate, approved by the Super Admin and recorded against your Agent account. It is not a universal or automatically guaranteed rate.</p>
          </section>
          <section>
            <h3 className="font-bold text-slate-900">2. Eligible transactions</h3>
            <p className="mt-1 text-sm leading-6 text-slate-700">Agent Referral Earnings are calculated only after a related payment is verified and attributed to you on a platform-operated pool. Unverified, refunded, reversed, self-referred, duplicate, or non-attributed payments are not eligible.</p>
          </section>
          <section>
            <h3 className="font-bold text-slate-900">3. Ledger and payment</h3>
            <p className="mt-1 text-sm leading-6 text-slate-700">Each eligible Agent Referral Earnings amount is recorded with the approved rate and associated payment. It is funded from the platform share and is not an extra participant charge. Payment is subject to verification, reconciliation, and the applicable platform payment process.</p>
          </section>
          <section>
            <h3 className="font-bold text-slate-900">4. Rate changes</h3>
            <p className="mt-1 text-sm leading-6 text-slate-700">Any future change to your approved rate requires a new agreement acceptance. A changed rate does not rewrite historical Agent Referral Earnings ledger entries.</p>
          </section>
          <section>
            <h3 className="font-bold text-slate-900">5. Acceptance</h3>
            <p className="mt-1 text-sm leading-6 text-slate-700">By accepting, you confirm that you have reviewed and agree to the individual rate and Agent Referral Earnings conditions shown above. Your acceptance is stored with the agreement version and timestamp.</p>
          </section>
          <p className="border-t pt-3 text-xs text-slate-500">Agreement version: {version}. Please scroll to the bottom before accepting.</p>
        </div>
        <footer className="border-t bg-slate-50 p-5">
          <label className="flex items-start gap-3 text-sm text-slate-700">
            <input type="checkbox" className="mt-1 h-4 w-4" checked={accepted} disabled={!hasScrolled || saving} onChange={event => setAccepted(event.target.checked)} />
            <span>I have read and agree to the individual Agent Referral Earnings rate and conditions stated in this agreement.</span>
          </label>
          <button type="button" disabled={!hasScrolled || !accepted || saving} onClick={acceptAgreement} className="mt-4 w-full rounded-xl bg-emerald-700 px-5 py-3 font-bold text-white disabled:cursor-not-allowed disabled:bg-slate-300">
            {saving ? 'Recording acceptance…' : 'Accept Agent Referral Earnings agreement'}
          </button>
        </footer>
      </div>
    </div>
  );
}
