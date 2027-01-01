import React, {useState} from 'react';
import {settlementVariance} from '../dailyClosing';
import {downloadAdminReportCsv} from '../../../utils/adminReportCsv';

const formatter = new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'});
const money = value => value == null ? 'Unavailable' : formatter.format(value);
const time = value => value ? new Date(value).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}) : '—';
const digital = [['upi','UPI'],['card','Card']];
export default function DailyClosing({data}) {
  const [comparison,setComparison] = useState({upi:'',card:''});
  const {tenders,pending,shift,shiftUnavailable,today,day} = data;
  const incomplete = Number(tenders.unmatched_bill_count) > 0;
  const exportClosing = () => downloadAdminReportCsv(`nmmart-daily-closing-${day}.csv`,
    ['IST date','Section','Entry','Amount (INR)','Detail'],
    [
      ...['cash','upi','card','return_credit','wallet','customer_credit','unmatched_bill_amount'].map(key => [day,'Recorded',key,tenders[key], key === 'unmatched_bill_amount' ? `${tenders.unmatched_bill_count} unmatched bills` : key === 'customer_credit' ? 'Billed on account, not collected' : 'Verified receipt amounts only']),
      [day,'Refunds','Still pending for returns accepted this day',pending ?? '',pending == null ? 'Report unavailable' : 'Current pending status, not money paid'],
      ...(shift ? [[day,`Shift ${shift.id}`,'Opening cash',shift.opening_cash,'Current open shift only']] : [])
    ]);
  return <section className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white p-4">
      <div><h2 className="font-bold">Daily Closing · {day} IST</h2>
        <p className="text-sm text-slate-600">Counter bills only. Recorded tenders, your open shift and pending refunds are shown separately.</p></div>
      <button type="button" onClick={exportClosing} className="min-h-10 rounded-lg border px-4 py-2 text-sm font-bold">Export recorded closing CSV</button>
    </div>
    <section className="space-y-3 rounded-xl border bg-white p-4">
      <h3 className="font-bold">Recorded tenders · {tenders.verified_bill_count} matched bills</h3>
      <p className="text-sm">Cash {money(tenders.cash)} · UPI {money(tenders.upi)} · Card {money(tenders.card)} · Store Credit {money(tenders.return_credit)} · Wallet {money(tenders.wallet)}</p>
      <p className="text-sm">Customer udhaar billed {money(tenders.customer_credit || 0)} · Excluded from collections</p>
      {incomplete && <p role="status" className="text-sm font-semibold text-amber-800">{tenders.unmatched_bill_count} paid bill(s) totaling {money(tenders.unmatched_bill_amount)} lack matching tender details. Digital variance cannot be calculated.</p>}
      <p className="text-sm text-slate-600">No bank feed connected. For a manual check, use the provider’s gross collections for these same counter transactions before fees and refunds. These inputs are not saved.</p>
      {digital.map(([key,label]) => {
        const variance=settlementVariance(tenders[key],comparison[key],tenders.unmatched_bill_count);
        return <div key={key} className="flex flex-wrap items-end gap-4">
          <label className="text-sm font-semibold">{label} gross collections from statement
            <input className="ml-2 w-32 rounded-lg border p-2" type="number" min="0" step="0.01" value={comparison[key]} disabled={incomplete}
              onChange={e=>setComparison(prev=>({...prev,[key]:e.target.value}))} />
          </label>
          <span className="py-2 text-sm">{variance == null ? 'Not reconciled' : `Manual variance: ${money(variance)}`}</span>
        </div>;
      })}
    </section>
    <section className="space-y-2 rounded-xl border bg-white p-4">
      <h3 className="font-bold">Cash drawer</h3>
      {shiftUnavailable ? <p role="alert">Current shift could not be loaded. Refresh to try again.</p>
        : today && (shift
          ? <p>Your open shift #{shift.id} · opened {time(shift.opened_at)} IST · opening cash {money(shift.opening_cash)}.</p>
          : <p>You do not have an open shift.</p>)}
      <p className="text-sm text-slate-600">Use Touch Sale → Shift to count and close the drawer. Expected cash, counted cash and variance appear when that shift closes; all-shift closing history is not available in this report.</p>
    </section>
    <section className="space-y-2 rounded-xl border bg-white p-4">
      <h3 className="font-bold">Refunds pending separately</h3>
      {pending == null ? <p role="alert">Pending refund totals could not be loaded.</p>
        : <p>Still pending on returns accepted this day: <strong>{money(pending)}</strong>.</p>}
      <p className="text-sm text-slate-600">Not deducted from the recorded sales above. Use the POS Refunds queue to review paid refunds, Store Credit and older pending requests.</p>
    </section>
  </section>;
}
