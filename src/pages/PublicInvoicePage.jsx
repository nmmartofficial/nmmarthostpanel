import React, { useEffect, useState } from 'react';
import { AlertCircle, Download, Printer, RefreshCw, ShieldCheck } from 'lucide-react';
import { downloadInvoicePdf } from '../utils/publicInvoicePdf';

const formatMoney = (value) => {
  if (value == null || value === '') return '—';
  const amount = Number(value);
  return Number.isFinite(amount)
    ? amount.toLocaleString('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : '—';
};

const formatDate = (value) => {
  if (value == null || value === '') return 'Date unavailable';
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString('en-IN') : 'Date unavailable';
};

const formatQuantity = (value) => {
  if (value == null || value === '') return '—';
  const quantity = Number(value);
  return Number.isFinite(quantity) ? quantity : '—';
};

const formatPercent = (value) => {
  if (value == null || value === '') return '—';
  const percent = Number(value);
  return Number.isFinite(percent) ? `${percent.toFixed(2)}%` : '—';
};

const hasNonZeroAmount = (value) => (
  value != null && value !== '' && Number.isFinite(Number(value)) && Number(value) !== 0
);

export default function PublicInvoicePage({ invoice: invoiceData = null }) {
  const invoice = invoiceData && Array.isArray(invoiceData.items) ? invoiceData : null;
  const [downloadError, setDownloadError] = useState('');
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    const previousTitle = document.title;
    document.title = invoice?.billNumber
      ? `Bill ${invoice.billNumber} | NM Mart`
      : 'NM Mart Digital Bill';
    return () => { document.title = previousTitle; };
  }, [invoice?.billNumber]);

  const handleDownload = async () => {
    if (!invoice || downloading) return;
    setDownloading(true);
    setDownloadError('');
    try {
      await downloadInvoicePdf(invoice);
    } catch (error) {
      console.error('Digital invoice PDF download failed:', error);
      setDownloadError('The PDF could not be created. Please use Print and choose Save as PDF.');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <main className="public-invoice-page min-h-screen bg-slate-100 px-3 py-5 sm:px-6 sm:py-8">
      <div className="public-invoice-controls mx-auto mb-4 flex max-w-3xl flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm font-black uppercase tracking-wide text-slate-800">
          <ShieldCheck size={19} className="text-emerald-600" /> NM Mart secure digital bill
        </div>
        {invoice && (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-black uppercase text-slate-700 shadow-sm hover:bg-slate-50"
            >
              <Printer size={16} /> Print
            </button>
            <button
              type="button"
              onClick={handleDownload}
              disabled={downloading}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-black uppercase text-white shadow-sm hover:bg-emerald-800 disabled:opacity-60"
            >
              {downloading ? <RefreshCw size={16} className="animate-spin" /> : <Download size={16} />}
              {downloading ? 'Preparing PDF' : 'Download PDF'}
            </button>
          </div>
        )}
      </div>

      {downloadError && (
        <p role="alert" className="public-invoice-controls mx-auto mb-3 max-w-3xl rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm font-semibold text-amber-900">
          {downloadError}
        </p>
      )}

      <article className="public-invoice-print mx-auto max-w-3xl rounded-2xl border border-slate-200 bg-white p-5 shadow-lg sm:p-9">
        {!invoice ? (
          <div role="status" className="grid min-h-64 place-items-center text-center">
            <div>
              <AlertCircle size={34} className="mx-auto mb-3 text-blue-600" />
              <h1 className="text-xl font-black text-slate-900">Bill unavailable</h1>
              <p className="mt-2 max-w-md text-sm text-slate-600">
                This link is invalid, expired or disabled. Ask the store for a new link.
              </p>
            </div>
          </div>
        ) : (
          <>
            <header className="border-b-2 border-slate-900 pb-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-black uppercase tracking-[0.2em] text-emerald-700">NM Mart</p>
                  <h1 className="mt-1 text-2xl font-black uppercase tracking-tight text-slate-950 sm:text-3xl">Digital Bill</h1>
                  {invoice.sellerGstin && <p className="mt-1 text-xs">GSTIN: {invoice.sellerGstin}</p>}
                </div>
                <div className="text-left sm:text-right">
                  <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Bill number</p>
                  <p className="mt-1 break-all text-lg font-black text-slate-900">#{invoice.billNumber || 'Unavailable'}</p>
                  <p className="mt-1 text-xs font-semibold text-slate-500">{formatDate(invoice.createdAt)}</p>
                </div>
              </div>
            </header>

            <section className="mt-6" aria-label="Purchased items">
              <div className="overflow-x-auto">
                <table className="hidden w-full min-w-[560px] border-collapse text-left sm:table">
                  <thead>
                    <tr className="border-b border-slate-300 text-[10px] font-black uppercase tracking-wide text-slate-500">
                      <th className="py-3 pr-3">Product</th>
                      <th className="px-2 py-3 text-right">Qty</th>
                      <th className="px-2 py-3 text-right">Rate</th>
                      <th className="px-2 py-3 text-right">GST</th>
                      <th className="py-3 pl-2 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {invoice.items.map((item, index) => (
                      <tr key={`${item.name || 'item'}-${index}`} className="text-sm text-slate-800">
                        <td className="py-3 pr-3 font-bold">{item.name || 'Item'}</td>
                        <td className="px-2 py-3 text-right">{formatQuantity(item.quantity)}</td>
                        <td className="whitespace-nowrap px-2 py-3 text-right">{formatMoney(item.rate)}</td>
                        <td className="whitespace-nowrap px-2 py-3 text-right">
                          <span>{formatPercent(item.gstPercent)}</span>
                          <span className="block text-xs text-slate-500">{formatMoney(item.gstAmount)}</span>
                        </td>
                        <td className="whitespace-nowrap py-3 pl-2 text-right font-bold">{formatMoney(item.total)}</td>
                      </tr>
                    ))}
                    {invoice.items.length === 0 && (
                      <tr><td colSpan="5" className="py-6 text-center text-sm text-slate-500">No item details are available.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
              <div className="space-y-3 sm:hidden">
                {invoice.items.map((item, index) => (
                  <article key={`${item.name || 'item'}-${index}`} className="rounded-xl border border-slate-200 bg-white p-3">
                    <div className="flex items-start justify-between gap-3">
                      <p className="font-bold text-slate-900">{item.name || 'Item'}</p>
                      <p className="whitespace-nowrap text-sm font-black text-slate-900">{formatMoney(item.total)}</p>
                    </div>
                    <div className="mt-3 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3 text-xs">
                      <div><p className="text-[9px] font-black uppercase tracking-wide text-slate-500">Qty</p><p className="mt-1 font-bold text-slate-800">{formatQuantity(item.quantity)}</p></div>
                      <div><p className="text-[9px] font-black uppercase tracking-wide text-slate-500">Rate</p><p className="mt-1 font-bold text-slate-800">{formatMoney(item.rate)}</p></div>
                      <div><p className="text-[9px] font-black uppercase tracking-wide text-slate-500">GST</p><p className="mt-1 font-bold text-slate-800">{formatPercent(item.gstPercent)}</p><p className="text-[10px] text-slate-500">{formatMoney(item.gstAmount)}</p></div>
                    </div>
                  </article>
                ))}
                {invoice.items.length === 0 && (
                  <p className="py-6 text-center text-sm text-slate-500">No item details are available.</p>
                )}
              </div>
            </section>

            <section className="mt-6 ml-auto max-w-sm border-t border-slate-200 pt-4" aria-label="Bill totals">
              <div className="space-y-2 text-sm">
                <div className="flex justify-between gap-4"><span className="text-slate-600">Subtotal</span><strong>{formatMoney(invoice.subtotal)}</strong></div>
                {hasNonZeroAmount(invoice.discount) && <div className="flex justify-between gap-4"><span className="text-slate-600">Discount</span><strong>-{formatMoney(invoice.discount)}</strong></div>}
                {hasNonZeroAmount(invoice.deliveryCharge) && <div className="flex justify-between gap-4"><span className="text-slate-600">Delivery charge</span><strong>{formatMoney(invoice.deliveryCharge)}</strong></div>}
                {hasNonZeroAmount(invoice.cgstAmount) && <div className="flex justify-between gap-4"><span className="text-slate-600">CGST</span><strong>{formatMoney(invoice.cgstAmount)}</strong></div>}
                {hasNonZeroAmount(invoice.sgstAmount) && <div className="flex justify-between gap-4"><span className="text-slate-600">SGST</span><strong>{formatMoney(invoice.sgstAmount)}</strong></div>}
                {hasNonZeroAmount(invoice.cessAmount) && <div className="flex justify-between gap-4"><span className="text-slate-600">CESS</span><strong>{formatMoney(invoice.cessAmount)}</strong></div>}
                {hasNonZeroAmount(invoice.igstAmount) && <div className="flex justify-between gap-4"><span className="text-slate-600">IGST</span><strong>{formatMoney(invoice.igstAmount)}</strong></div>}
                <div className="flex justify-between gap-4"><span className="text-slate-600">Total GST (included)</span><strong>{formatMoney(invoice.totalGst)}</strong></div>
                {hasNonZeroAmount(invoice.roundOff) && <div className="flex justify-between gap-4"><span className="text-slate-600">Round off</span><strong>{formatMoney(invoice.roundOff)}</strong></div>}
                <div className="flex justify-between gap-4 border-t-2 border-slate-900 pt-3 text-base font-black">
                  <span>Final bill amount</span><span>{formatMoney(invoice.totalAmount)}</span>
                </div>
              </div>
            </section>

            <section className="mt-6 grid gap-3 rounded-xl bg-slate-50 p-4 text-sm sm:grid-cols-3" aria-label="Payment details">
              <div><p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Payment method</p><p className="mt-1 font-bold capitalize text-slate-900">{invoice.paymentMethod || 'Unavailable'}</p></div>
              <div><p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Payment status</p><p className="mt-1 font-bold capitalize text-slate-900">{invoice.paymentStatus || 'Unavailable'}</p></div>
              <div><p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Amount paid</p><p className="mt-1 font-bold text-slate-900">{formatMoney(invoice.paidAmount)}</p></div>
            </section>

            <footer className="mt-7 border-t border-dashed border-slate-300 pt-4 text-center text-xs font-semibold text-slate-500">
              Thank you for shopping with NM Mart.
            </footer>
          </>
        )}
      </article>
    </main>
  );
}
