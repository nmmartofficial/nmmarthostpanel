import {shiftDay, dayKey} from '../../utils/reporting.js';

const closingRoles = new Set(['admin', 'super_admin', 'manager']);
export const canViewDailyClosing = user => closingRoles.has(String(user?.role ?? '').toLowerCase());
const tenderKeys = ['cash','upi','card','return_credit','wallet'];

export async function loadDailyClosing(db, user, day, cancelled = () => false) {
  if (!canViewDailyClosing(user) || !user.tenant_id || !user.company_code) throw new Error('Store manager access required.');
  if (!day || dayKey(day) !== day) throw new Error('Invalid report date.');
  const scope = {p_tenant_id:user.tenant_id,p_company_code:user.company_code};
  const call = async (rpc, args) => {
    const {data,error} = await db.rpc(rpc,{...scope,...args});
    if (error) throw error;
    return data;
  };
  const readTenders = async () => {
    const result = {verified_bill_count:0,unmatched_bill_count:0,unmatched_bill_amount:0,cash:0,upi:0,card:0,return_credit:0,wallet:0,customer_credit:0};
    let before = null, sumMissing = false;
    for (let page=0; page<200 && !cancelled(); page++) {
      const bills = await call('pos_saved_bills',{p_from:day,p_to:day,p_before:before});
      if (!Array.isArray(bills) || bills.length > 51) throw new Error('Unexpected saved bill page.');
      for (const row of bills.slice(0,50)) {
        const status = String(row.order_status ?? '').toLowerCase().trim();
        if (['cancelled','canceled','void','voided','returned','failed'].includes(status)) continue;
        const total = paise(row.total_amount);
        if (row.payment_status === 'credit' && row.payment_method === 'credit' && total != null && total > 0) {
          const received=['cash','upi','card'].map(k=>paise(row.tenders?.[k]));
          if(received.every(n=>n!=null && n>=0) && received.reduce((a,b)=>a+b,0)<total){
            ['cash','upi','card'].forEach((k,i)=>{result[k]+=received[i];});
            result.customer_credit += total-received.reduce((a,b)=>a+b,0);
          }else{
            result.unmatched_bill_count++;result.unmatched_bill_amount+=total;
          }
          continue;
        }
        const tenders = tenderKeys.map(key => paise(key==='wallet'?(row.tenders?.wallet??0):row.tenders?.[key]));
        if (row.payment_status === 'paid' && total != null && total >= 0 &&
            tenders.every(value => value !== null && value >= 0) &&
            tenders.reduce((sum,value)=>sum+value,0) === total) {
          result.verified_bill_count++;
          tenderKeys.forEach((key,i)=>{ result[key] += tenders[i]; });
        } else {
          result.unmatched_bill_count++;
          if (total == null || total < 0) sumMissing = true;
          else result.unmatched_bill_amount += total;
        }
      }
      if (bills.length <= 50) {
        for (const key of [...tenderKeys,'unmatched_bill_amount','customer_credit']) {
          if (!Number.isSafeInteger(result[key])) throw new Error('Daily total outside supported range.');
          result[key] /= 100;
        }
        if (sumMissing) result.unmatched_bill_amount = null;
        return result;
      }
      const last = bills[49]?.id;
      if (!/^\d+$/.test(String(last)) || (before !== null && BigInt(last) >= BigInt(before))) throw new Error('Invalid saved bill cursor.');
      before = last;
    }
    throw new Error('Daily paid bill scan did not finish.');
  };
  const today = day === dayKey(new Date());
  const [tenders,returns,shift] = await Promise.allSettled([
    readTenders(),
    call('pos_counter_return_totals',{p_from:day,p_to:shiftDay(day,1)}),
    today ? call('pos_cashier_shift_current',{}) : Promise.resolve(null)
  ]);
  if (tenders.status === 'rejected') throw tenders.reason;
  const rows = returns.status === 'fulfilled' ? returns.value : null;
  const pendingPaise = Array.isArray(rows) && rows.length === 1 && rows[0]?.day === day ? paise(rows[0].pending) : null;
  const pending = Array.isArray(rows) && rows.length === 0 ? 0
    : pendingPaise !== null && pendingPaise >= 0 ? pendingPaise / 100 : null;
  const open = shift.status === 'fulfilled' ? shift.value : null;
  return {day,tenders:tenders.value,pending,shift:open?.status==='open'?open:null,shiftUnavailable:shift.status==='rejected',today};
}

function paise(value) {
  if (!/^-?\d+(\.\d{1,2})?$/.test(String(value))) return null;
  const cents = Math.round(Number(value) * 100);
  return Number.isSafeInteger(cents) ? cents : null;
}

export function settlementVariance(recorded, statementAmount, unmatchedBills) {
  if (Number(unmatchedBills) !== 0) return null;
  const reported = paise(statementAmount);
  const sales = paise(recorded);
  if (reported === null || reported < 0 || sales === null || sales < 0) return null;
  return (reported - sales) / 100;
}
