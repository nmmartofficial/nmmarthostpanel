import React, { memo, useEffect, useRef } from 'react';
import { X, Search, Clock, Trash2, ArrowRight, Filter, ChevronRight, RefreshCw } from 'lucide-react';
import { motion } from 'framer-motion';
import { cn } from '../utils/helpers';
import { getShortHoldId, formatCurrency, formatHoldAge } from '../utils/pos';
import { usePOS } from '../context';

const heldAt = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'medium'
});
const formatHeldAt = value => {
  const date = new Date(value);
  return value && Number.isFinite(date.getTime()) ? heldAt.format(date) : 'Time unavailable';
};

const HoldQueueDialog = memo(() => {
  const {
    showHoldQueue: open,
    heldBills,
    filteredHeldBills,
    selectedHoldIdx: selectedHoldIndex,
    holdSearch: searchText,
    holdSort: sortOption,
    setShowHoldQueue: onClose,
    setHoldSearch: onSearchChange,
    setHoldSort: onSortChange,
    setSelectedHoldIdx: onSelectBill,
    resumeHoldBill: onRestoreBill,
    deleteHeldBill: onDeleteBill,
    heldBillsLoading,
    heldBillsError,
    refreshHeldBills,
    cart, finalTotal, holdResumeRequest, holdResumeBusy, confirmHoldResume, cancelHoldResume
  } = usePOS();

  const safestActionRef = useRef(null);
  useEffect(() => {
    if (holdResumeRequest && !holdResumeBusy) safestActionRef.current?.focus();
  }, [holdResumeRequest, holdResumeBusy]);

  if (holdResumeRequest) {
    const { bill, choice, locked, heldCurrent, error } = holdResumeRequest;
    const hasActive = cart.length > 0 && !heldCurrent;
    const buttonClass = 'rounded-xl px-4 py-3 text-sm font-bold text-left disabled:opacity-50 focus-visible:ring-4 focus-visible:ring-blue-300';
    return (
      <div className="fixed inset-0 z-[1100] grid place-items-center bg-slate-950/65 p-4" onKeyDown={event => {
        if (event.key === 'Escape' && !holdResumeBusy && !locked) { event.stopPropagation(); cancelHoldResume(); }
        if (event.key === 'Tab') {
          const buttons = [...event.currentTarget.querySelectorAll('button:not([disabled])')];
          if (buttons.length && ((event.shiftKey && document.activeElement === buttons[0]) || (!event.shiftKey && document.activeElement === buttons.at(-1)))) {
            event.preventDefault(); (event.shiftKey ? buttons.at(-1) : buttons[0]).focus();
          }
        }
      }}>
        <section role="alertdialog" aria-modal="true" aria-labelledby="resume-hold-title" aria-describedby="resume-hold-description"
          aria-busy={holdResumeBusy} className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
          <header className="flex items-center gap-3">
            <span className="grid h-12 w-12 place-items-center rounded-xl bg-amber-100 text-amber-700"><Clock size={24}/></span>
            <div>
              <h2 id="resume-hold-title" className="text-lg font-black text-slate-900">{hasActive ? 'Protect current bill' : 'Return held bill'}</h2>
              <p id="resume-hold-description" className="text-sm text-slate-600">Restore #{getShortHoldId(bill.id)} · {formatCurrency(bill.total)}. {hasActive ? 'Choose what to do with the active cart first.' : 'Confirm before loading this bill.'}</p>
            </div>
          </header>
          {hasActive && <div className="my-4 flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-3">
            <span className="text-sm font-semibold">Current cart · {cart.length} item lines</span>
            <span className="text-lg font-black">{formatCurrency(finalTotal)}</span>
          </div>}
          {error && <p role="alert" className="my-3 rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-900">{error}</p>}
          {holdResumeBusy ? <p role="status" className="my-5 font-semibold text-slate-700">Confirming bill with Supabase… Do not close this window.</p> :
            <div className="mt-5 grid gap-2">
              {locked ? <button ref={safestActionRef} type="button" onClick={() => confirmHoldResume(choice)} className={buttonClass + ' bg-blue-700 text-white'}>Retry {choice === 'hold' && !heldCurrent ? 'hold and restore' : 'restore'} safely</button> : <>
                {hasActive && <button type="button" onClick={() => confirmHoldResume('hold')} className={buttonClass + ' bg-blue-700 text-white'}>Hold current bill & return selected bill</button>}
                <button type="button" onClick={() => confirmHoldResume('discard')} className={buttonClass + (hasActive ? ' border border-red-200 text-red-700' : ' bg-blue-700 text-white')}>{hasActive ? 'Discard current bill & return selected bill' : 'Return to billing'}</button>
                <button ref={safestActionRef} type="button" onClick={cancelHoldResume} className={buttonClass + ' border border-slate-200 text-slate-700'}>Cancel</button>
              </>}
            </div>}
        </section>
      </div>
    );
  }
  if (!open) return null;

  const previewBill = selectedHoldIndex >= 0 ? filteredHeldBills[selectedHoldIndex] : null;

  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md">
      <motion.div
        initial={{ scale: 0.9, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.9, opacity: 0 }}
        className="bg-white rounded-[2.5rem] shadow-2xl max-w-6xl w-full flex flex-col overflow-hidden h-[85vh] border border-white/20"
      >
        {/* Header */}
        <div className="p-4 sm:p-6 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
          <div className="flex items-center gap-6">
            <div className="w-16 h-16 bg-amber-500 rounded-2xl flex items-center justify-center text-white shadow-xl shadow-amber-200">
              <Clock size={32} />
            </div>
            <div>
              <h2 className="text-2xl font-black text-slate-800 uppercase tracking-tight">Held Bills</h2>
              <p className="text-xs font-bold text-slate-400 uppercase tracking-widest mt-1">{heldBills.length} held · return a bill to continue billing</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => refreshHeldBills().catch(() => {})}
              disabled={heldBillsLoading}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 disabled:opacity-50"
            >
              <RefreshCw size={14} className={heldBillsLoading ? 'animate-spin' : ''} />
              Refresh
            </button>
            <button type="button" aria-label="Close held bills" onClick={() => onClose(false)} className="p-3 hover:bg-slate-200 rounded-full text-slate-400 transition-all">
              <X size={24} />
            </button>
          </div>
        </div>

        {/* Toolbar: Search & Sort */}
        <div className="p-3 sm:p-4 bg-white border-b border-slate-50 flex flex-wrap gap-2 items-center">
          <div className="flex-1 relative group">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-amber-500 transition-colors" size={18} />
            <input
              type="text"
              aria-label="Search held bills"
              placeholder="Search by ID, name or mobile"
              className="w-full bg-slate-50 border-2 border-slate-100 rounded-2xl py-3.5 pl-12 pr-4 text-xs font-black outline-none focus:bg-white focus:border-amber-500 transition-all shadow-inner"
              value={searchText}
              onChange={(e) => onSearchChange(e.target.value)}
            />
          </div>
          <div className="flex items-center gap-3">
            <Filter size={18} className="text-slate-400" />
            <select
              aria-label="Sort held bills"
              className="bg-slate-50 border-2 border-slate-100 rounded-2xl py-3.5 px-6 text-xs font-black outline-none focus:bg-white focus:border-amber-500 transition-all cursor-pointer"
              value={sortOption}
              onChange={(e) => onSortChange(e.target.value)}
            >
              <option value="newest">Newest First</option>
              <option value="oldest">Oldest First</option>
              <option value="highest">Highest Amount</option>
              <option value="lowest">Lowest Amount</option>
            </select>
          </div>
        </div>

        <div className="flex-1 flex min-h-0">
          {/* Left: Hold List */}
          <div className="w-full sm:w-[45%] border-r border-slate-100 flex flex-col bg-slate-50/30">
            <div className="flex-1 overflow-y-auto p-4 space-y-3 custom-scrollbar">
              {heldBillsError && (
                <p role="alert" className="mb-3 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-800">
                  Held bills could not be loaded: {heldBillsError}
                </p>
              )}
              {heldBillsLoading && filteredHeldBills.length === 0 ? (
                <div className="flex h-full items-center justify-center gap-2 text-sm font-semibold text-slate-500">
                  <RefreshCw size={16} className="animate-spin" /> Loading held bills…
                </div>
              ) : filteredHeldBills.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-slate-300 gap-4 opacity-40">
                  <Clock size={48} />
                  <p className="text-[10px] font-black uppercase tracking-widest">No Held Bills Found</p>
                </div>
              ) : (
                filteredHeldBills.map((hb, idx) => (
                  <div key={hb.id} className={cn(
                    'rounded-xl border bg-white p-3', selectedHoldIndex === idx ? 'border-blue-600 ring-1 ring-blue-600' : 'border-slate-200'
                  )}>
                    <button type="button" onClick={() => onSelectBill(idx)} aria-pressed={selectedHoldIndex === idx}
                      className="flex w-full items-start justify-between gap-2 rounded text-left focus-visible:ring-2 focus-visible:ring-blue-500">
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-black text-slate-900">{hb.customerInfo?.name || 'Walk-in customer'}</span>
                        <span className="block text-[11px] text-slate-600" title={hb.id}>#{getShortHoldId(hb.id)} · {formatHeldAt(hb.created_at)}</span>
                      </span>
                      <span className="shrink-0 text-sm font-black text-blue-950">{formatCurrency(hb.total)}</span>
                    </button>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-600">{hb.cart?.length || 0} item lines</span>
                      <button type="button" onClick={() => onRestoreBill(hb)}
                        aria-label={`Return held bill ${getShortHoldId(hb.id)} to billing`}
                        className="inline-flex min-h-10 items-center gap-1 rounded-lg bg-blue-800 px-3 text-xs font-bold text-white hover:bg-blue-900 focus-visible:ring-2 focus-visible:ring-blue-500">
                        Return to billing <ChevronRight size={15} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Right: Preview Panel */}
          <div className="hidden min-w-0 flex-1 flex-col bg-white sm:flex">
            {previewBill ? (
              <div className="flex-1 flex flex-col overflow-hidden">
                <div className="p-8 bg-slate-50/50 border-b border-slate-100 flex justify-between items-center">
                   <div className="space-y-1">
                      <p className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em]">Transaction Preview</p>
                      <h3 className="text-xl font-black text-slate-800 uppercase">#{getShortHoldId(previewBill.id)} • {previewBill.customerInfo?.name || 'Walk-In'}</h3>
                   </div>
                   <div className="flex gap-2">
                      <button
                        type="button" aria-label="Delete held draft"
                        onClick={() => { if (window.confirm('Delete this held draft? No sale or refund will be recorded.')) onDeleteBill(previewBill.id); }}
                        className="p-3 text-red-400 hover:bg-red-50 hover:text-red-600 rounded-xl transition-all"
                      >
                        <Trash2 size={20} />
                      </button>
                   </div>
                </div>

                <div className="flex-1 overflow-y-auto p-8 space-y-4 custom-scrollbar">
                   <div className="grid grid-cols-2 gap-4 mb-6">
                      <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100">
                         <p className="text-[9px] font-black text-slate-400 uppercase mb-1">Customer Contact</p>
                         <p className="text-xs font-black text-slate-700">{previewBill.customerInfo?.mob || 'Not Provided'}</p>
                      </div>
                      <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100">
                         <p className="text-[9px] font-black text-slate-400 uppercase mb-1">Suspended Time</p>
                         <p className="text-xs font-black text-slate-700">{formatHoldAge(previewBill.created_at || previewBill.id)}</p>
                      </div>
                   </div>

                   <div className="space-y-3">
                      <p className="text-[10px] font-black text-slate-800 uppercase tracking-widest ml-1">Items Summary</p>
                      {previewBill.cart?.map((item, idx) => (
                        <div key={idx} className="flex justify-between items-center bg-white border border-slate-100 p-4 rounded-2xl shadow-sm">
                           <div className="flex flex-col">
                              <span className="text-xs font-black text-slate-800 uppercase">{item.itname || item.name}</span>
                              <span className="text-[9px] font-bold text-slate-400 uppercase">₹{item.sale_rate} x {item.quantity}</span>
                           </div>
                           <span className="text-sm font-black text-slate-700">₹{(item.sale_rate * item.quantity).toLocaleString()}</span>
                        </div>
                      ))}
                   </div>
                </div>

                <div className="p-8 border-t border-slate-100 bg-slate-50/50 flex items-center justify-between">
                   <div className="flex flex-col">
                      <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Net Total</span>
                      <span className="text-3xl font-black text-slate-800 tracking-tighter">₹{previewBill.total.toLocaleString()}</span>
                   </div>
                   <button
                     onClick={() => onRestoreBill(previewBill)}
                     className="bg-amber-500 text-white px-10 py-5 rounded-[1.5rem] font-black text-sm uppercase tracking-widest shadow-xl shadow-amber-200 hover:bg-amber-600 transition-all flex items-center gap-3 active:scale-95"
                   >
                     Return to billing <ArrowRight size={20} />
                   </button>
                </div>
              </div>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center text-slate-200 gap-6">
                <div className="w-24 h-24 bg-slate-50 rounded-[2rem] flex items-center justify-center border-2 border-dashed border-slate-100 shadow-inner">
                   <Clock size={48} className="opacity-20" />
                </div>
                <div className="text-center space-y-2">
                   <h3 className="text-sm font-black text-slate-400 uppercase tracking-widest">Transaction Preview</h3>
                   <p className="text-[10px] font-bold text-slate-300 uppercase tracking-widest">Select a bill from the left to view details</p>
                </div>
              </div>
            )}
          </div>
        </div>
      </motion.div>
    </div>
  );
});

HoldQueueDialog.displayName = 'HoldQueueDialog';

export default HoldQueueDialog;
