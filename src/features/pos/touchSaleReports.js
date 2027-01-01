import { dayKey, shiftDay } from '../../utils/reporting.js';

const dateZone = 'Asia/Kolkata';
const localHour = new Intl.DateTimeFormat('en-GB',{timeZone:dateZone,hourCycle:'h23',hour:'2-digit'});
const paise = value => Math.round((Number(value) || 0) * 100);
const orderKey = order => String(order.id);
// Counter-labelled online orders also exist. Keep their identifying fields
// server-side instead of loading a customer's delivery address into reports.
const absent = column => 'or('+column+'.is.null,'+column+'.eq."")';
const counterOrderOnly = 'customer_id.is.null,and('+[
  'idempotency_payload_hash','idempotency_key','shipping_address'
].map(absent).join(',')+')';

export function summarizeTouchSale(orders, lines, mode) {
  const hours = new Map();
  const days = new Map(), items = new Map(), counted = new Set();
  for (const order of orders) {
    const status = String(order.order_status || order.status || '').trim().toLowerCase();
    if (order.is_deleted || order.cancelled_at ||
        ['cancelled', 'canceled', 'void', 'voided', 'failed'].includes(status)) continue;
    const day = dayKey(order.created_at, dateZone);
    if (!day || counted.has(orderKey(order))) continue;
    counted.add(orderKey(order));
    const row = days.get(day) || { day, bills: 0, gross: 0 };
    row.bills++;
    row.gross += paise(order.total_amount ?? order.total);
    days.set(day, row);
    if (mode === 'hour') {
      const period = day+' '+localHour.format(new Date(order.created_at))+':00';
      const hour = hours.get(period) ?? {day:period,bills:0,gross:0};
      hour.bills++; hour.gross+=paise(order.total_amount ?? order.total);
      hours.set(period,hour);
    }
  }
  const seenLines = new Set();
  const linked = new Set(lines.map(line => String(line.order_id)));
  const legacyLines = orders.flatMap(order =>
    linked.has(orderKey(order)) || !Array.isArray(order.items) ? [] : order.items.map((item,i) => ({
      ...item, id:'snapshot:'+order.id+':'+i, order_id:order.id,
      product_name:item?.name ?? item?.product_name
    }))
  );
  for (const line of [...lines,...legacyLines]) {
    if (!counted.has(String(line.order_id)) || seenLines.has(String(line.id))) continue;
    seenLines.add(String(line.id));
    const name = line.product_name || 'Unnamed item';
    const key = String(line.product_id ?? name);
    const row = items.get(key) || { key, name, quantity: 0, linePaise: 0, missingLineAmounts: 0 };
    if (line.total == null || String(line.total).trim()==='' || !Number.isFinite(Number(line.total)) || Number(line.total)<0) row.missingLineAmounts++;
    else row.linePaise += paise(line.total);
    row.quantity += Number(line.quantity ?? line.qty) || 0;
    items.set(key, row);
  }
  const daily = [...days.values()].sort((a,b) => b.day.localeCompare(a.day));
  return {
    missingItemDetails: orders.filter(o => counted.has(orderKey(o)) && !linked.has(orderKey(o)) && !o.items?.length).length,
    daily,
    ...(mode === 'hour' ? {hourly:[...hours.values()].sort((a,b)=>b.day.localeCompare(a.day))} : {}),
    total: daily.reduce((sum,row) => ({ bills: sum.bills + row.bills, gross: sum.gross + row.gross }), { bills: 0, gross: 0 }),
    items: [...items.values()].sort((a,b) => b.quantity-a.quantity || a.name.localeCompare(b.name))
  };
}

export function reportWindow(mode, day, month, year) {
  if (!['hour','day','month','year'].includes(mode)) return null;
  if (mode === 'year' && !/^(?:20)\d{2}$/.test(String(year ?? ''))) return null;
  const byDay = mode === 'day' || mode === 'hour';
  const start = byDay ? day : mode === 'year' ? year+'-01-01' : month+'-01';
  if (!start || dayKey(start) !== start) return null;
  const end = byDay ? shiftDay(start, 1) : mode === 'year' ? (Number(year)+1)+'-01-01' :
    new Date(Date.UTC(Number(month.slice(0,4)), Number(month.slice(5,7)), 1)).toISOString().slice(0,10);
  return { start: start + 'T00:00:00+05:30', end: end + 'T00:00:00+05:30' };
}

// The existing return RPC accepts at most one month per call. Calendar-year
// totals use twelve non-overlapping requests and never present partial net sales.
export function returnReportWindows(window, mode) {
  if (mode === 'hour') return [];
  if (mode !== 'year') return [window];
  const year=window.start.slice(0,4);
  return Array.from({length:12},(_,i)=>reportWindow('month','',year+'-'+String(i+1).padStart(2,'0')));
}

export function salesPeriodRows(data, mode) {
  if (mode === 'hour') return data.hourly ?? [];
  if (mode !== 'year') return data.daily;
  const months=new Map();
  for (const row of data.daily) {
    const month=row.day.slice(0,7);
    const sum=months.get(month) ?? {day:month,bills:0,gross:0,returns:0,net:0};
    sum.bills+=row.bills;sum.gross+=row.gross;
    if (data.includesReturns) {sum.returns+=row.returns;sum.net+=row.net;}
    months.set(month,sum);
  }
  return [...months.values()].sort((a,b)=>b.day.localeCompare(a.day));
}

// Keyset pagination prevents the default Supabase 1,000-row cap from truncating reports.
async function readAll(makeQuery, cancelled) {
  const all = [];
  let after = null;
  while (!cancelled()) {
    let query = makeQuery().order('id').limit(500);
    if (after != null) query = query.gt('id', after);
    const { data, error } = await query;
    if (error) throw error;
    if (!data?.length) break;
    all.push(...data);
    after = data.at(-1).id;
  }
  return all;
}

export async function loadTouchSaleReport(db, user, window, cancelled, mode) {
  if (!user?.tenant_id || !user.company_code) throw new Error('Store is not selected.');
  const scoped = (table, columns) => db.from(table).select(columns)
    .eq('tenant_id', user.tenant_id).eq('company_code', user.company_code);
  if (!window) {
    return { stock: await readAll(() => scoped('products', 'id,name,barcode,stock,is_active,is_deleted')
      .eq('is_active', true).or('is_deleted.is.null,is_deleted.eq.false'), cancelled) };
  }
  const orders = await readAll(() => scoped('orders', 'id,created_at,order_status,status,is_deleted,cancelled_at,total_amount,total,items')
    .eq('order_type','pos_counter').not('cashier_admin_user_id','is',null).or(counterOrderOnly).gte('created_at',window.start).lt('created_at',window.end), cancelled);
  const lines = [];
  for (let i=0; i<orders.length && !cancelled(); i+=100) {
    const ids = orders.slice(i,i+100).map(row => row.id);
    lines.push(...await readAll(() => scoped('order_items','id,order_id,product_id,product_name,quantity,qty,total').in('order_id',ids), cancelled));
  }
  const sales=summarizeTouchSale(orders,lines,mode);
  if (mode === 'hour' || cancelled() || !['admin','super_admin','manager'].includes(String(user.role||'').toLowerCase())) return sales;
  try {
    const rows=[];
    for (const span of returnReportWindows(window,mode)) {
      if (cancelled()) return sales;
      const {data,error}=await db.rpc('pos_counter_return_totals',{
        p_tenant_id:user.tenant_id,p_company_code:user.company_code,
        p_from:span.start.slice(0,10),p_to:span.end.slice(0,10)
      });
      if (error || !Array.isArray(data) || data.some(row => typeof row?.day !== 'string' ||
          row.day < span.start.slice(0,10) || row.day >= span.end.slice(0,10))) throw new Error('Incomplete return coverage');
      rows.push(...data);
    }
    return cancelled() ? sales : includeCounterReturns(sales,rows);
  } catch {return {...sales,returnError:true};}
}

// Book returns on the date they were accepted. An original bill may be in a different month.
export function includeCounterReturns(sales, rows) {
  if (!Array.isArray(rows)) throw new Error('Invalid return report.');
  const daily=new Map(sales.daily.map(row=>[row.day,{...row,returns:0,pending:0,net:row.gross}]));
  const total={...sales.total,returns:0,pending:0,net:sales.total.gross};
  const seen=new Set();
  for (const item of rows) {
    if (!item?.day || dayKey(item.day)!==item.day || seen.has(item.day)
      || ![item.amount,item.pending].every(value=>value!=null && Number.isFinite(Number(value)) && Number(value)>=0)
      || Number(item.pending)>Number(item.amount)) throw new Error('Invalid return report.');
    seen.add(item.day);
    const row=daily.get(item.day) || {day:item.day,bills:0,gross:0};
    const returns=paise(item.amount),pending=paise(item.pending);
    daily.set(row.day,{...row,returns,pending,net:row.gross-returns});
    total.returns+=returns;total.pending+=pending;total.net-=returns;
  }
  return {...sales,daily:[...daily.values()].sort((a,b)=>b.day.localeCompare(a.day)),total,includesReturns:true};
}
