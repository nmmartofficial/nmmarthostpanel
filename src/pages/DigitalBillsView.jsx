import React, { useState } from 'react';
import {
  CheckCircle2,
  Clipboard,
  Download,
  ExternalLink,
  FileText,
  MessageCircle,
  RefreshCw,
  Search,
  Send,
  ShieldCheck
} from 'lucide-react';
import { toast } from 'sonner';
import { buildWhatsAppInvoiceUrl, normalizeWhatsAppMobile } from '../utils/digitalInvoice';
import { downloadInvoicePdf } from '../utils/publicInvoicePdf';

const formatMoney = (value) => {
  if (value == null || value === '') return '—';
  const amount = Number(value);
  return Number.isFinite(amount)
    ? amount.toLocaleString('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : '—';
};

const formatBillDate = (value) => {
  if (value == null || value === '') return 'Date unavailable';
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString('en-IN') : 'Date unavailable';
};

const billKey = (bill) => String(bill.id ?? bill.orderId ?? bill.billNumber ?? '');

export default function DigitalBillsView({
  bills = [],
  backendConnected = false,
  loading = false,
  loadError = '',
  onRefresh,
  onCreateLink,
  onMarkShareInitiated,
  onDownloadPdf,
  onRevokeLink,
  serverSearch = false
}) {
  const [searchText, setSearchText] = useState('');
  const [workingBillId, setWorkingBillId] = useState('');
  const sourceBills = Array.isArray(bills) ? bills : [];
  const search = searchText.trim().toLowerCase();
  const visibleBills = sourceBills.filter((bill) => (
    !search
    || String(bill.billNumber || '').toLowerCase().includes(search)
    || String(bill.customerMobile || '').toLowerCase().includes(search)
  ));

  const runBillAction = async (bill, action, successMessage, errorMessage) => {
    const key = billKey(bill);
    if (typeof action !== 'function' || !key || workingBillId) return;
    setWorkingBillId(key);
    try {
      await action(bill);
      toast.success(successMessage);
    } catch (error) {
      console.error('Digital bill action failed:', error);
      toast.error(error.message || errorMessage);
    } finally {
      setWorkingBillId('');
    }
  };

  const handleRefresh = async () => {
    if (typeof onRefresh !== 'function' || loading) return;
    try {
      await onRefresh();
    } catch (error) {
      console.error('Digital bills could not be refreshed:', error);
      toast.error(error.message || 'Digital bills could not be refreshed.');
    }
  };

  const copyLink = async (invoiceUrl) => {
    if (!invoiceUrl) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable.');
      await navigator.clipboard.writeText(invoiceUrl);
      toast.success('Invoice link copied.');
    } catch (error) {
      toast.error(error.message || 'Could not copy the invoice link.');
    }
  };

  const downloadBill = async (bill) => {
    if (typeof onDownloadPdf === 'function') {
      await runBillAction(bill, onDownloadPdf, 'Invoice PDF prepared.', 'Could not prepare the invoice PDF.');
      return;
    }
    const invoice = bill.invoice || (Array.isArray(bill.items) ? bill : null);
    if (!invoice) {
      toast.error('Invoice details have not been provided by the backend yet.');
      return;
    }
    await runBillAction(
      bill,
      () => downloadInvoicePdf(invoice),
      'Invoice PDF prepared.',
      'Could not prepare the invoice PDF.'
    );
  };

  const renderBillActions = (bill) => {
    const invoiceUrl = bill.invoiceUrl || '';
    const mobile=normalizeWhatsAppMobile(bill.customerMobile);
    const whatsappUrl = /^91[6-9][0-9]{9}$/.test(mobile) ? buildWhatsAppInvoiceUrl(mobile,bill.billNumber,invoiceUrl) : '';
    const key = billKey(bill);
    const working = workingBillId === key;
    const hasInvoice = Boolean(bill.invoice || Array.isArray(bill.items));

    const linkActive = bill.expiresAt && new Date(bill.expiresAt)>new Date();
    const attach = (action,success,failed) => runBillAction(bill,action,success,failed);
    return (
      <div className="flex flex-wrap items-center gap-2">
        {!invoiceUrl && bill.eligible && (
          <button type="button"
            onClick={()=>{
              if(window.confirm(linkActive ? 'Replace the existing bill link? The old link stops working.' : 'Create a link valid for 7 days? Anyone with this link can view this bill, without customer contact details.')){
                void attach(onCreateLink,'Invoice link created.','Could not create the invoice link.');
              }
            }}
            disabled={!backendConnected||!onCreateLink||!key||Boolean(workingBillId)}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-blue-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50"
          ><ShieldCheck size={14}/> {linkActive?'Replace bill link':'Create bill link'}</button>
        )}
        {invoiceUrl && <button type="button" onClick={()=>void copyLink(invoiceUrl)} className="inline-flex min-h-10 items-center gap-1 rounded-lg border px-3 text-xs font-bold"><Clipboard size={14}/> Copy URL</button>}
        {whatsappUrl && <a href={whatsappUrl} target="_blank" rel="noopener noreferrer"
          className="inline-flex min-h-10 items-center gap-1 rounded-lg bg-[#128c4a] px-3 text-xs font-bold text-white">
          <MessageCircle size={14}/> Open WhatsApp <ExternalLink size={12}/>
        </a>}
        {invoiceUrl && !whatsappUrl && <span className="text-xs text-amber-900">No valid mobile; copy the link instead.</span>}
        <button type="button" onClick={()=>void downloadBill(bill)}
          disabled={Boolean(workingBillId)||(!hasInvoice&&!onDownloadPdf)}
          className="inline-flex min-h-10 items-center gap-1 rounded-lg border px-3 text-xs font-bold disabled:opacity-50">
          {working?<RefreshCw size={14} className="animate-spin"/>:<Download size={14}/>} PDF
        </button>
        {linkActive && onRevokeLink && <button type="button" disabled={Boolean(workingBillId)}
          onClick={()=>{if(window.confirm('Disable this shared bill link?'))void attach(onRevokeLink,'Bill link disabled.','Could not disable bill link.');}}
          className="inline-flex min-h-10 items-center gap-1 rounded-lg border px-3 text-xs font-bold disabled:opacity-50">Disable link</button>}
        {invoiceUrl && whatsappUrl && bill.shareStatus!=='initiated' && (
          <button type="button" disabled={!onMarkShareInitiated||Boolean(workingBillId)}
            onClick={()=>{if(window.confirm('Mark as initiated only after you have pressed Send in WhatsApp. This is not a delivery confirmation.'))void attach(onMarkShareInitiated,'Share initiation recorded.','Could not record the share initiation.');}}
            className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-emerald-200 px-3 text-xs font-bold text-emerald-800 disabled:opacity-50">
            <Send size={14}/> Mark initiated
          </button>
        )}
        {!bill.eligible && <p className="text-xs text-amber-900">Link unavailable for this bill.</p>}
      </div>
    );
  };

  const renderStatus = (status) => {
    const initiated = status === 'initiated';
    const pending = status === 'pending';
    const label = initiated ? 'Share Initiated' : pending ? 'Pending' : 'Not provided';
    const color = initiated
      ? 'border-blue-200 bg-blue-50 text-blue-800'
      : pending
        ? 'border-amber-200 bg-amber-50 text-amber-800'
        : 'border-slate-200 bg-slate-50 text-slate-600';
    return <span className={`inline-flex rounded-full border px-2.5 py-1 text-[10px] font-black uppercase ${color}`}>{label}</span>;
  };

  return (
    <section className="flex h-full min-h-0 flex-col gap-4 p-3 sm:p-5" aria-labelledby="digital-bills-heading">
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex items-center gap-3">
          <div className="grid h-11 w-11 place-items-center rounded-xl bg-blue-50 text-blue-700"><FileText size={22} /></div>
          <div>
            <h1 id="digital-bills-heading" className="text-xl font-black uppercase tracking-tight text-slate-900">Digital Bills</h1>
            <p className="mt-1 text-xs font-medium text-slate-500">Find backend bills and prepare free WhatsApp sharing.</p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleRefresh}
          disabled={!backendConnected || typeof onRefresh !== 'function' || loading}
          className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-black uppercase text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Refresh
        </button>
      </header>

      {!serverSearch && <>
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
        <label className="relative min-w-[min(100%,18rem)] flex-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            disabled={!backendConnected}
            maxLength={100}
            placeholder={backendConnected ? 'Search bill number or customer mobile' : 'Search will be available after backend connection'}
            aria-label="Search digital bills by bill number or customer mobile"
            className="min-h-11 w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-3 text-sm font-semibold text-slate-800 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 disabled:cursor-not-allowed disabled:opacity-60"
          />
        </label>
        <p className="text-[11px] font-semibold text-slate-500">Bill details and registered mobile numbers come from your existing backend.</p>
      </div>

      </>}

      {loadError && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm font-semibold text-rose-800">
          <p>{loadError}</p>
          {typeof onRefresh === 'function' && (
            <button type="button" onClick={handleRefresh} className="mt-2 underline underline-offset-2">Retry search</button>
          )}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        {loading && visibleBills.length === 0 ? (
          <div role="status" className="grid min-h-48 place-items-center text-sm font-semibold text-slate-500">
            <span className="flex items-center gap-2"><RefreshCw size={16} className="animate-spin" /> Loading bills…</span>
          </div>
        ) : visibleBills.length === 0 ? (
          <div className="grid min-h-48 place-items-center px-6 text-center">
            <div>
              <FileText size={30} className="mx-auto mb-2 text-slate-300" />
              <p className="font-bold text-slate-700">
                {!backendConnected
                  ? 'Backend connection is pending.'
                  : searchText
                    ? 'No matching bills found.'
                    : 'No paid counter bills match these filters.'}
              </p>
              <p className="mt-1 max-w-lg text-xs text-slate-500">
                Search another date range or bill number. This screen does not create separate sale or customer records.
              </p>
            </div>
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[900px] table-fixed border-collapse text-left">
                <thead className="sticky top-0 z-10 bg-slate-50">
                  <tr className="border-b border-slate-200 text-[10px] font-black uppercase tracking-wide text-slate-600">
                    <th className="w-[15%] px-4 py-3">Bill / Date</th>
                    <th className="w-[18%] px-4 py-3">Customer mobile</th>
                    <th className="w-[15%] px-4 py-3 text-right">Amount</th>
                    <th className="w-[16%] px-4 py-3">Status</th>
                    <th className="w-[36%] px-4 py-3">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleBills.map((bill) => (
                    <tr key={billKey(bill)} className="align-top hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <p className="font-black text-slate-900">#{bill.billNumber || 'Bill number unavailable'}</p>
                        <p className="mt-1 text-[11px] text-slate-500">{formatBillDate(bill.createdAt)}</p>
                      </td>
                      <td className="px-4 py-3 text-sm font-semibold text-slate-700">{bill.customerMobile || 'Not provided'}</td>
                      <td className="px-4 py-3 text-right text-sm font-black text-slate-900">{formatMoney(bill.totalAmount)}</td>
                      <td className="px-4 py-3">{renderStatus(bill.shareStatus)}</td>
                      <td className="px-4 py-3">{renderBillActions(bill)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="space-y-3 p-3 md:hidden">
              {visibleBills.map((bill) => (
                <article key={billKey(bill)} className="rounded-xl border border-slate-200 p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-black text-slate-900">#{bill.billNumber || 'Bill number unavailable'}</p>
                      <p className="mt-1 text-[11px] text-slate-500">{formatBillDate(bill.createdAt)}</p>
                    </div>
                    {renderStatus(bill.shareStatus)}
                  </div>
                  <div className="mt-3 flex justify-between gap-2 border-t border-slate-100 pt-3 text-xs">
                    <span className="font-semibold text-slate-600">{bill.customerMobile || 'Not provided'}</span>
                    <span className="font-black text-slate-900">{formatMoney(bill.totalAmount)}</span>
                  </div>
                  <div className="mt-3">{renderBillActions(bill)}</div>
                </article>
              ))}
            </div>
          </>
        )}
      </div>

      <p className="flex items-start gap-2 text-[11px] font-medium text-slate-500">
        <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-emerald-600" />
        Open WhatsApp fills a draft only. Staff must review the recipient and press Send. Share Initiated is not confirmation of delivery.
      </p>
    </section>
  );
}
