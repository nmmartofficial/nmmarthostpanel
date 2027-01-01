import React, { useEffect, useMemo, useState } from 'react';
import { RefreshCw, ShoppingCart } from 'lucide-react';
import { supabase } from '../supabase';
import { dayKey } from '../utils/reporting';
import { downloadAdminReportCsv } from '../utils/adminReportCsv';
import { loadTouchSaleReport, reportWindow, salesPeriodRows } from '../features/pos/touchSaleReports';

import DailyClosing from '../features/pos/components/DailyClosing';
import {canViewDailyClosing, loadDailyClosing} from '../features/pos/dailyClosing';
import CounterLedgerReport from '../features/pos/components/CounterLedgerReport';
import CustomerCreditLedger from '../features/pos/components/CustomerCreditLedger';
import {canViewCounterLedger} from '../features/pos/counterSalesLedger';

const money = amount => (amount / 100).toLocaleString('en-IN', {style:'currency',currency:'INR'});
const quantity = value => Number(value).toLocaleString('en-IN', {maximumFractionDigits:3});
const button = 'min-h-10 rounded-lg border px-4 py-2 text-sm font-bold';
const modes = [['hour','Hour-wise sales'],['day','Day-wise sales'],['month','Monthly sales'],['year','Yearly sales'],['stock','Stock report']];

export default function TouchSaleReports({ currentUser, setActiveTab, isAllowed }) {
  const today = dayKey(new Date());
  const [selectedMode,setMode] = useState('day');
  const closingAllowed = canViewDailyClosing(currentUser);
  const mode = selectedMode === 'closing' && !closingAllowed ? 'day' : selectedMode;
  const [day,setDay] = useState(today);
  const [month,setMonth] = useState(today.slice(0,7));
  const [year,setYear] = useState(today.slice(0,4));
  const [refresh,setRefresh] = useState(0);
  const [ledgerOpen,setLedgerOpen] = useState(false);
  const [creditOpen,setCreditOpen] = useState(false);
  const [search,setSearch] = useState('');
  const [stockFilter,setStockFilter] = useState('all');
  const [state,setState] = useState(null);
  const window = useMemo(() => mode === 'stock' ? null : reportWindow(mode === 'closing' ? 'day' : mode,day,month,year),[mode,day,month,year]);
  const key = JSON.stringify([mode,window,currentUser?.id,currentUser?.tenant_id,currentUser?.company_code,refresh]);
  const active = state?.key === key ? state : null;
  useEffect(() => {
    if (ledgerOpen || creditOpen || (mode !== 'stock' && !window)) return;
    let cancelled = false;
    const request = mode === 'closing' ? loadDailyClosing(supabase,currentUser,day,() => cancelled) : loadTouchSaleReport(supabase,currentUser,window,() => cancelled,mode);
    request.then(
      data => { if (!cancelled) setState({key,data}); },
      () => { if (!cancelled) setState({key,error:'Could not load this report from Supabase. Please refresh.'}); }
    );
    return () => { cancelled = true; };
  },[key,currentUser,mode,window,day,ledgerOpen,creditOpen]);
  const data = active?.data;
  const term = search.trim().toLowerCase();
  const stock = (data?.stock || []).filter(row =>
    (stockFilter === 'all' || (row.stock != null && (stockFilter === 'negative' ? Number(row.stock) < 0 : Number(row.stock) === 0))) &&
    (!term || [row.name,row.barcode].some(v => String(v ?? '').toLowerCase().includes(term)))
  ).sort((a,b) => Number(a.stock ?? Infinity)-Number(b.stock ?? Infinity) || String(a.name).localeCompare(String(b.name)));
  const period=mode==='year'?year:mode==='month'?month:day;
  const salesRows=data?.daily?salesPeriodRows(data,mode):[];
  const heading=mode==='hour'?'Hour (IST)':mode==='year'?'Month (IST)':'Date (IST)';
  const caption=mode==='hour'?'Sales by hour':mode==='year'?'Sales by month':'Sales by day';
  const exportStock=()=>downloadAdminReportCsv('nmmart-stock.csv',['Item','Barcode','Stock'],
    stock.map(row=>[row.name,row.barcode,row.stock==null?'Unknown':Number(row.stock)]));
  const exportDays=()=>downloadAdminReportCsv(`nmmart-counter-sales-${mode}-${period}.csv`,
    [heading,'Bills','Gross billed sales (INR)',...(data.includesReturns?['Accepted returns (INR)','Net sales (INR)']:[])],
    salesRows.map(row=>[row.day,row.bills,row.gross/100,...(data.includesReturns?[row.returns/100,row.net/100]:[])]));
  const exportItems=()=>downloadAdminReportCsv(`nmmart-counter-items-${period}.csv`,['Item','Quantity billed','Saved line amount (INR)'],
    data.items.map(row=>[row.name,row.quantity,row.missingLineAmounts?'Incomplete':row.linePaise/100]));
  if (ledgerOpen && canViewCounterLedger(currentUser)) return <section className="mx-auto max-w-6xl space-y-4 p-4">
    <button type="button" className={button} onClick={()=>setLedgerOpen(false)}>← Back to Touch Sale Reports</button>
    <CounterLedgerReport key={JSON.stringify([currentUser?.tenant_id,currentUser?.company_code,currentUser?.id,currentUser?.role])} db={supabase} currentUser={currentUser}/>
  </section>;
  if (creditOpen && canViewCounterLedger(currentUser)) return <section className="mx-auto max-w-6xl space-y-4 p-4">
    <button type="button" className={button} onClick={()=>setCreditOpen(false)}>← Back to Touch Sale Reports</button>
    <CustomerCreditLedger db={supabase} currentUser={currentUser}/>
  </section>;
  return (
    <section className="mx-auto max-w-6xl space-y-4 p-2 pb-8 text-slate-900 md:p-5">
      <header className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-blue-950 p-5 text-white">
        <div><h1 className="text-2xl font-black">Touch Sale Reports</h1><p className="mt-1 text-sm text-blue-100">Counter sales and current stock · India time (IST)</p></div>
        <div className="flex gap-2">
          <button type="button" className={button + ' border-white/40'} onClick={() => setRefresh(n => n+1)}><RefreshCw size={15} className="mr-1 inline" /> Refresh</button>
          {canViewCounterLedger(currentUser) && <button type="button" className={button+' border-white/40'} onClick={()=>setLedgerOpen(true)}>Bill / HSN Ledger</button>}
          {canViewCounterLedger(currentUser) && <button type="button" className={button+' border-white/40'} onClick={()=>setCreditOpen(true)}>Customer Credit</button>}
          {isAllowed?.('POS') && <button type="button" className={button+' border-white/40'} onClick={() => setActiveTab('POS')}><ShoppingCart size={16} className="mr-1 inline" /> Touch Sale</button>}
        </div>
      </header>
      <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-white p-3">
        {(closingAllowed ? [...modes,['closing','Daily Closing']] : modes).map(([value,label]) => <button key={value} type="button" aria-pressed={mode === value}
          className={button + (mode === value ? ' border-blue-800 bg-blue-800 text-white' : ' border-slate-200 text-slate-700')}
          onClick={() => setMode(value)}>{label}</button>)}
        {mode === 'year' && <input className={button+' border-slate-300 sm:ml-auto w-32'} aria-label="Report calendar year" type="number" min="2000" max="2099"
          value={year} onChange={e=>setYear(e.target.value)} />}
        {mode !== 'stock' && mode !== 'year' && <input className={button+' border-slate-300 sm:ml-auto'} aria-label={mode !== 'month' ? 'Report date' : 'Report month'}
          type={mode !== 'month' ? 'date' : 'month'} value={mode !== 'month' ? day : month}
          onChange={e => (mode !== 'month' ? setDay : setMonth)(e.target.value)} />}
      </div>
      {!active && <p role="status" className="rounded-lg border bg-white p-4">{mode !== 'stock' && !window ? 'Choose a valid period.' : 'Loading report…'}</p>}
      {active?.error && <p role="alert" className="rounded-lg bg-red-50 p-4 text-red-800">{active.error}</p>}
      {data && mode === 'stock' && <>
        <div className="flex flex-wrap items-center gap-3">
          <input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search name or barcode" aria-label="Search stock" className={button+' border-slate-300 bg-white'} />
          <select className={button+' border-slate-300 bg-white'} aria-label="Stock filter" value={stockFilter} onChange={e=>setStockFilter(e.target.value)}>
            <option value="all">All active items</option><option value="negative">Negative stock</option><option value="zero">Zero stock</option>
          </select>
          <span className="text-sm font-semibold text-slate-600">{stock.length} items</span>
          <button type="button" disabled={!stock.length} className={button+' border-slate-300 bg-white disabled:opacity-50'} onClick={exportStock}>Export filtered stock CSV</button>
          {isAllowed?.('StockLogs') && <button type="button" className={button+' border-slate-300 bg-white'} onClick={() => setActiveTab('StockLogs')}>Stock movement history</button>}
        </div>
        <Table label="Current stock" columns={['Item','Barcode','Stock']} rows={stock.map(row => [row.id,row.name,row.barcode || '—',row.stock == null ? 'Unknown' : <span className={Number(row.stock) < 0 ? 'font-bold text-red-700' : ''}>{quantity(row.stock)}</span>])} />
      </>}
      {data && mode === 'closing' && <DailyClosing key={key} data={data} />}
      {data && ['hour','day','month','year'].includes(mode) && <>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Metric label="Counter bills" value={quantity(data.total.bills)} /><Metric label="Gross billed sales" value={money(data.total.gross)} />
          {data.includesReturns && <><Metric label="Accepted returns" value={money(data.total.returns)} /><Metric label="Net sales" value={money(data.total.net)} /></>}
        </div>
        <p className="text-sm text-slate-600">Excludes void and cancelled sales and online orders. {data.includesReturns
          ? 'Returns are counted on the day accepted. Net sales are not cash collected.'
          : mode==='hour'?'Hourly sales show billed amounts only. See Day-wise sales for accepted returns.':'Gross sales are before returns.'}</p>
        {data.returnError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-800">Return totals could not load. Net sales are not shown; refresh to try again.</p>}
        {data.includesReturns && <p className="text-sm font-semibold">Refunds pending on these returns: {money(data.total.pending)}. Pending does not mean paid.</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={!salesRows.length} className={button+' border-slate-300 bg-white disabled:opacity-50'} onClick={exportDays}>Export sales CSV</button>
          <button type="button" disabled={!data.items.length} className={button+' border-slate-300 bg-white disabled:opacity-50'} onClick={exportItems}>Export billed items CSV</button>
        </div>
        <Table label={caption} columns={[heading,'Bills','Gross sales',...(data.includesReturns?['Returns','Net sales']:[])]} rows={salesRows.map(row => [row.day,row.day,quantity(row.bills),money(row.gross),...(data.includesReturns?[money(row.returns),money(row.net)]:[])])} />
        {data.missingItemDetails > 0 && <p role="status" className="rounded-lg bg-amber-50 p-3 text-amber-900">Item details unavailable for {data.missingItemDetails} bill(s). Bill totals are still included.</p>}
        <p className="text-sm text-slate-600">Item amounts are saved line totals, not net sales after bill-level adjustments or returns. Incomplete historical amounts are shown as unavailable.</p>
        <Table label="Item-wise sales" columns={['Item','Quantity billed','Saved line amount']} rows={data.items.map(row => [row.key,row.name,quantity(row.quantity),row.missingLineAmounts?'Unavailable':money(row.linePaise)])} />
      </>}
    </section>
  );
}
function Metric({label,value}) {
  return <div className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-sm font-semibold text-slate-600">{label}</p><p className="mt-1 break-words text-2xl font-black tabular-nums text-blue-950">{value}</p></div>;
}
function Table({label,columns,rows}) {
  const [limit,setLimit] = useState(100);
  return <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
    <table className="w-full text-sm">
      <caption className="border-b p-3 text-left font-bold">{label}</caption>
      <thead className="bg-slate-100"><tr>{columns.map(name => <th scope="col" key={name} className="whitespace-nowrap px-3 py-2 text-left">{name}</th>)}</tr></thead>
      <tbody>{rows.slice(0,limit).map(([id,...cells]) => <tr key={id} className="border-t border-slate-100">{cells.map((cell,i) => <td key={columns[i]} className="px-3 py-2">{cell}</td>)}</tr>)}
        {!rows.length && <tr><td colSpan={columns.length} className="p-4 text-slate-600">No matching records.</td></tr>}
      </tbody>
    </table>
    {rows.length > limit && <button type="button" className="m-3 rounded-lg border bg-slate-50 px-4 py-2 text-sm font-bold" onClick={() => setLimit(n=>n+100)}>Show more ({limit} of {rows.length})</button>}
  </div>;
}
