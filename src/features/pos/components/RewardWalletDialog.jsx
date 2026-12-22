import React, { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../../../supabase';
import { usePOS } from '../../../context';
import { REWARD_ERRORS, rewardPointsValue } from '../rewardWallet';
import CounterDialog from './CounterDialog';

const rupees = value => Number(value).toLocaleString('en-IN',{style:'currency',currency:'INR'});

export default function RewardWalletDialog({ onClose }) {
  const { currentUser, selectedUser, applyRewardBalance, exitLocked } = usePOS();
  const customerId = selectedUser?.id;
  const tenant = currentUser?.tenant_id;
  const company = currentUser?.company_code;
  const staff = currentUser?.id;
  const journalKey = 'nm.pos.reward.pending.' + JSON.stringify([tenant,company,staff,customerId]);
  const [pending,setPending] = useState(null);
  const [balance,setBalance] = useState(null);
  const [input,setInput] = useState('');
  const [accepted,setAccepted] = useState(false);
  const [result,setResult] = useState(null);
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const writing = useRef(false);
  const calculate = rewardPointsValue(pending?.points ?? input);
  const scope = useCallback(() => ({p_tenant_id:tenant,p_company_code:company,p_user_id:customerId}),[tenant,company,customerId]);

  useEffect(() => {
    if (!customerId) return;
    let mounted = true;
    try {
      const saved = JSON.parse(localStorage.getItem(journalKey) || 'null');
      if (saved) {
        if (!/^[0-9a-f-]{36}$/i.test(saved.id) || !rewardPointsValue(saved.points)) throw new Error('Invalid pending reward reference.');
        setPending(saved);
      }
    } catch { setError('Could not open the conversion record. Check this browser’s storage.'); }
    supabase.rpc('pos_reward_wallet_summary',scope()).then(({data,error:failure}) => {
      if (!mounted) return;
      if (failure || !data || Number(data.rate)!==0.10) {
        setError(REWARD_ERRORS[failure?.message] || 'Could not load the live points and wallet balance.');
      } else setBalance(data);
    }, () => { if (mounted) setError('Could not load the live points and wallet balance.'); });
    return () => { mounted=false; };
  },[customerId,journalKey,scope]);

  const submit = async () => {
    if (writing.current || exitLocked || !customerId || !calculate || !accepted || result ||
      (!pending && (!balance || calculate.count>Number(balance.points)))) return;
    writing.current=true;
    setBusy(true);
    setError('');
    let sent = false;
    try {
      const prior = JSON.parse(localStorage.getItem(journalKey)||'null');
      const request = prior || {id:crypto.randomUUID(),points:calculate.count};
      if (request.points!==calculate.count) { setPending(request); throw new Error('Review the previous conversion before changing the quantity.'); }
      localStorage.setItem(journalKey,JSON.stringify(request));
      setPending(request);
      sent=true;
      const {data,error:failure} = await supabase.rpc('pos_reward_to_wallet',{
        ...scope(),p_points:request.points,p_request_id:request.id
      });
      if (failure) {
        if (REWARD_ERRORS[failure.message]) {
          localStorage.removeItem(journalKey);
          setPending(null);
          setBalance(null);
          throw new Error(REWARD_ERRORS[failure.message]);
        }
        throw new Error('Conversion not confirmed. Retry this exact request instead of starting a new one.');
      }
      if (!data || data.reference!=='r2c:'+request.id || Number(data.points_converted)!==request.points ||
          Number(data.credited)!==calculate.credit || !Number.isFinite(Number(data.wallet_balance))) {
        throw new Error('Conversion not confirmed. Retry this exact request to check its status.');
      }
      setResult(data);
      setBalance(data);
      applyRewardBalance?.(customerId,data);
      try { localStorage.removeItem(journalKey); } catch { /* Server will replay safely if the journal persists. */ }
      setPending(null);
    } catch (failure) {
      setError(failure?.message || (sent ? 'Retry this same request to check its status.' : 'Could not store a safe conversion reference.'));
    } finally {
      writing.current=false;
      setBusy(false);
    }
  };

  return <CounterDialog title="R To C · Reward Points to Wallet" onClose={() => { if (!writing.current) onClose(); }}>
    <div className="space-y-4 p-5">
      <p className="text-sm font-bold text-blue-950">100 points = ₹10 wallet credit</p>
      {!customerId ? <p className="text-sm text-slate-600">Select a customer on the bill first. Reward points cannot be converted for a walk-in bill.</p> : <>
        <p className="text-sm font-semibold">{selectedUser.name || 'Selected customer'}</p>
        <dl className="grid grid-cols-2 gap-3 rounded-xl bg-slate-100 p-3">
          <div><dt className="text-xs font-bold">Wallet balance</dt><dd className="font-black">{balance ? rupees(balance.wallet_balance) : '—'}</dd></div>
          <div><dt className="text-xs font-bold">Reward points</dt><dd className="font-black">{balance?.points ?? '—'}</dd></div>
        </dl>
        {result ? <p role="status" className="rounded-lg bg-emerald-50 p-3 font-bold text-emerald-900">
          {rupees(result.credited)} credited for {result.points_converted} points.
        </p> :
        <div className="space-y-3">
          {pending && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">A previous conversion is awaiting confirmation. Retry uses the same reference and cannot add credit twice.</p>}
          <label className="block text-sm font-semibold">Points to convert
            <input type="text" inputMode="numeric" value={pending?.points ?? input}
              onChange={e=>{setInput(e.target.value);setAccepted(false);}}
              disabled={busy || !!pending} className="mt-1 block h-11 w-full rounded border px-3" />
          </label>
          {calculate && <p className="text-sm">Wallet credit: <strong>{rupees(calculate.credit)}</strong></p>}
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={accepted} onChange={e=>setAccepted(e.target.checked)} disabled={busy} />
            Customer agreed to convert these points into wallet credit.
          </label>
          <button type="button" onClick={() => void submit()} disabled={busy || exitLocked || !accepted || !calculate || (!pending && (!balance || calculate.count>Number(balance.points)))}
            className="min-h-11 rounded-lg bg-blue-800 px-4 font-bold text-white disabled:opacity-40">
            {busy ? 'Confirming…' : pending ? 'Retry same conversion' : 'Convert to wallet'}
          </button>
        </div>}
      </>}
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm font-semibold text-red-800">{error}</p>}
    </div>
  </CounterDialog>;
}
