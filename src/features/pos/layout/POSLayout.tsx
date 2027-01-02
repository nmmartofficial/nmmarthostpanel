import './touchSaleWorkspace.css';
import React, { lazy, Suspense, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Barcode, ClipboardList, PackageSearch, Search, Settings2, ShoppingCart } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { cn } from '../../../utils/helpers';
import { usePOS } from '../../../context';
import { useLastCounterBill } from '../hooks/useLastCounterBill';
import { selectCounterOnlineOrders } from '../onlineOrderQueue';
import CounterDialog from '../components/CounterDialog';
import { exitCounter } from '../counterExit';
import { COUNTER_HOME_QUERY, isCounterSaleView } from '../counterHome.js';
import BarcodeInput from '../../../components/BarcodeInput';
import ProductSearch from '../../../components/ProductSearch';
import CenterPanel from '../components/CenterPanel';
import RightSidebar from '../components/RightSidebar';
import POSSettingsDialog from '../settings/POSSettingsDialog';
import {
  canManagePOSLayoutSettings,
  normalizePOSLayoutSettings
} from '../settings/posLayoutSettings';

const CounterRefundQueue = lazy(() => import('../components/CounterRefundQueue'));
const SavedBillView = lazy(() => import('../components/SavedBillView'));
const OnlineOrderDrawer = lazy(() => import('../components/OnlineOrderDrawer'));
const RewardWalletDialog = lazy(() => import('../components/RewardWalletDialog'));
const ProductMaster = lazy(() => import('../../../pages/Inventory/ProductsView'));
const CounterImport = lazy(() => import('../components/CounterImport'));
const TouchSaleReports = lazy(() => import('../../../pages/TouchSaleReports'));

const clamp = (value: number, minimum: number, maximum: number) => (
  Math.min(maximum, Math.max(minimum, Number.isFinite(value) ? value : minimum))
);

export const POS_LAYOUT_DEFAULTS = Object.freeze({
  billingRatio: 1.7,
  productButtonMinWidth: 124,
  productButtonMinHeight: 64,
  cartItemColumnMinWidth: 180,
  cartRowMinHeight: 42,
  gridGap: 8
});

export const resolvePOSLayoutConfig = (overrides: Partial<typeof POS_LAYOUT_DEFAULTS> = {}) => ({
  billingRatio: clamp(overrides.billingRatio ?? POS_LAYOUT_DEFAULTS.billingRatio, 1, 2.2),
  productButtonMinWidth: clamp(overrides.productButtonMinWidth ?? POS_LAYOUT_DEFAULTS.productButtonMinWidth, 96, 220),
  productButtonMinHeight: clamp(overrides.productButtonMinHeight ?? POS_LAYOUT_DEFAULTS.productButtonMinHeight, 48, 112),
  cartItemColumnMinWidth: clamp(overrides.cartItemColumnMinWidth ?? POS_LAYOUT_DEFAULTS.cartItemColumnMinWidth, 140, 360),
  cartRowMinHeight: clamp(overrides.cartRowMinHeight ?? POS_LAYOUT_DEFAULTS.cartRowMinHeight, 36, 72),
  gridGap: clamp(overrides.gridGap ?? POS_LAYOUT_DEFAULTS.gridGap, 4, 20)
});

const formatMoney = (value: number) => `₹${Number(value || 0).toLocaleString('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
})}`;

interface POSLayoutProps {
  counterNavigationRef?: React.Ref<(afterExit: () => void) => void>;
}

const POSLayout: React.FC<POSLayoutProps> = ({ counterNavigationRef }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const saleView = isCounterSaleView(location.search);
  const [paymentTarget, setPaymentTarget] = useState<HTMLDivElement | null>(null);
  const [billActionsTarget, setBillActionsTarget] = useState<HTMLDivElement | null>(null);
  const [mobileItemsVisible, setMobileItemsVisible] = useState(false);
  const [overlay, setOverlay] = useState<'sale-entry' | 'reports' | 'exit' | 'import' | 'new-item' | 'rewards' | 'online-orders' | 'saved-bills' | 'refunds' | null>(null);
  const [newItemBarcode, setNewItemBarcode] = useState('');
  const [exitBusy, setExitBusy] = useState(false);
  const [exitError, setExitError] = useState('');
  const exiting = useRef(false);
  const exitDestination = useRef<(() => void) | null>(null);
  const handledBillRequest = useRef<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [previewSettings, setPreviewSettings] = useState<ReturnType<typeof normalizePOSLayoutSettings> | null>(null);
  const [clockNow, setClockNow] = useState(() => new Date());
  const {
    cart = [],
    canCreateItem, canOpenItemMaster, setActiveTab, products, categories, brands, subcategories, units, uploadImage, fetchInitialData, barcodeInputRef,
    cartSummary,
    finalTotal = 0,
    paidTotal = 0,
    changeReturn = 0,
    paymentAmounts = {},
    orders,
    lastSavedOrderId,
    currentUser,
    onExitCounter,
    exitLocked,
    handleHoldBill,
    setShowPaymentModal,
    isProcessing,
    cashierShift,
    posSellerGstin,
    isShiftLoading,
    shiftError,
    scanStatus,
    canOpenReports,
    canOpenOrders,
    orderSyncError,
    inventoryLoading,
    posLayoutSettings,
    savePOSLayoutSettings
  } = usePOS();
  const settings = useMemo(
    () => normalizePOSLayoutSettings(previewSettings || posLayoutSettings),
    [previewSettings, posLayoutSettings]
  );
  const layout = useMemo(() => resolvePOSLayoutConfig({
    billingRatio: settings.billingRatio,
    productButtonMinWidth: settings.productButtonMinWidth,
    productButtonMinHeight: settings.productButtonMinHeight,
    cartRowMinHeight: settings.cartRowHeight,
    gridGap: settings.density === 'compact' ? 4 : settings.density === 'comfortable' ? 12 : 8
  }), [settings]);
  const onlineOrders = useMemo(() => selectCounterOnlineOrders(orders,currentUser),[orders,currentUser]);
  const lastBillState = useLastCounterBill(currentUser, orders, lastSavedOrderId);
  const lastBill = lastBillState?.bill;
  const formatShort = (amount: unknown) => (
    amount == null || amount === '' ? '—' : formatMoney(Number(amount))
  );
  const paymentSummary = [
    ['Cash', paymentAmounts.Cash],
    ['UPI', paymentAmounts.UPI],
    ['Card', paymentAmounts.Card]
  ].filter(([, amount]) => Number(amount) > 0);
  const billNumber = lastBill?.order_number;
  useEffect(() => {
    const intervalId = window.setInterval(() => setClockNow(new Date()), 30_000);
    return () => window.clearInterval(intervalId);
  }, []);
  useEffect(() => {
    if (exitLocked || location.state?.openSavedBills !== true || handledBillRequest.current === location.key) return;
    handledBillRequest.current = location.key;
    setOverlay('sale-entry');
  }, [exitLocked, location.key, location.state]);
  const requestWorkspaceExit = (afterExit: () => void) => {
    if (exitLocked || exiting.current) return;
    exitDestination.current = afterExit;
    setExitError('');
    if (cart.length > 0) setOverlay('exit');
    else void exitCounter({ choice: 'empty', locked: false, itemCount: 0, exit: afterExit, hold: handleHoldBill });
  };
  useImperativeHandle(counterNavigationRef, () => requestWorkspaceExit);
  const requestExit = () => requestWorkspaceExit(onExitCounter);
  const confirmExit = async (choice: 'hold' | 'discard') => {
    if (exiting.current || exitLocked) return;
    exiting.current = true;
    setExitBusy(true);
    setExitError('');
    const result = await exitCounter({ choice, locked: exitLocked, itemCount: cart.length,
      hold: handleHoldBill, exit: exitDestination.current ?? onExitCounter });
    if (result !== 'exited') {
      setExitError('The bill could not be saved. Your items are still here. Try Hold & exit again.');
      setExitBusy(false);
      exiting.current = false;
    }
  };
  const canResolveRefunds=['admin','super_admin','manager'].includes(String(currentUser?.role||'').toLowerCase());
  const closeOverlay = () => { if (!exiting.current) setOverlay(null); };

  if (saleView && !exitLocked && overlay !== 'exit') {
    return (
      <Suspense fallback={<p role="status" className="p-4">Loading saved bills…</p>}>
        <SavedBillView inline onClose={() => navigate(location.pathname + COUNTER_HOME_QUERY, { replace: true })}
          onReport={canOpenReports ? () => requestWorkspaceExit(() => setActiveTab('TouchSaleReports')) : undefined} />
      </Suspense>
    );
  }

  return (
    <div
      className={`touch-sale fixed inset-0 z-[110] flex min-h-0 flex-col overflow-hidden bg-slate-100 text-slate-800 ${settings.density === 'compact' ? 'pos-density-compact' : settings.density === 'comfortable' ? 'pos-density-comfortable' : 'pos-density-standard'}`}
      style={{
        '--pos-billing-ratio': `${layout.billingRatio}fr`,
        '--pos-font-scale': String(settings.fontScale),
        '--pos-product-min-width': `${layout.productButtonMinWidth}px`,
        '--pos-product-min-height': `${layout.productButtonMinHeight}px`,
        '--pos-cart-item-column-min-width': `${layout.cartItemColumnMinWidth}px`,
        '--pos-cart-row-min-height': `${layout.cartRowMinHeight}px`,
        '--pos-grid-gap': `${layout.gridGap}px`,
        '--pos-product-grid-columns': String(settings.productGridColumns),
        '--pos-header-bg': settings.theme === 'blue' ? '#124e9b' : '#073b78',
        '--pos-footer-bg': settings.theme === 'blue' ? '#0d3f82' : '#062f64'
      } as React.CSSProperties}
    >
      <header className={`touch-sale-header grid shrink-0 grid-cols-1 gap-2 border-b border-blue-950 px-3 text-white shadow-sm sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:px-4 ${settings.compactHeader ? 'py-1' : 'py-2'}`} style={{ backgroundColor: 'var(--pos-header-bg)' }}>
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-semibold">
          <span className="touch-sale-brand inline-flex items-center gap-2 border-r border-white/20 pr-4">
            <span className="touch-sale-brand-icon"><ShoppingCart size={19} aria-hidden="true" /></span>
            <span className="flex flex-col leading-tight">
              <span className="touch-sale-wordmark font-black tracking-tight">NM <span>Mart</span></span>
              <span className="text-[10px] text-blue-100">Shop more save more</span>
            </span>
          </span>
          <h1 className="sr-only">Touch Sale</h1>
          <span className="whitespace-nowrap text-blue-100">Last Bill: <strong className="text-white">{billNumber ?? '—'}</strong></span>
          <span className="whitespace-nowrap text-blue-100">Bill Amt: <strong className="text-white">{formatShort(lastBill?.amount)}</strong></span>
          <span className="whitespace-nowrap text-blue-100">Cash: <strong className="text-white">{formatShort(lastBill?.cash)}</strong></span>
          <span className="whitespace-nowrap text-blue-100">UPI: <strong className="text-white">{formatShort(lastBill?.upi)}</strong></span>
          {lastBillState?.error && <span role="status" className="font-bold text-amber-200">Last bill sync unavailable</span>}
          <span className="touch-sale-current text-blue-100">Current Bill: <strong className="text-amber-300">{formatMoney(finalTotal)}</strong></span>
          {paymentSummary.length > 0 && paymentSummary.map(([method, amount]) => (
            <span key={method} className="text-blue-100">{method}: <strong className="text-white">{formatShort(amount)}</strong></span>
          ))}
          {paidTotal > 0 && changeReturn > 0 && (
            <span className="text-emerald-200">Change: <strong className="text-white">{formatMoney(changeReturn)}</strong></span>
          )}
        </div>
        <div className="flex items-center justify-between gap-3 sm:justify-end">
          <div className="flex items-center gap-3">
            <span className="text-[10px] font-semibold text-blue-100">
              {clockNow.toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata' })} · {clockNow.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })}
            </span>
            <span className="max-w-[180px] truncate text-[10px] font-semibold text-white" title={currentUser?.company_code || ''}>
              {currentUser?.name || currentUser?.full_name || currentUser?.username || currentUser?.company_code || 'Store'}
              {currentUser?.company_code ? ` · ${currentUser.company_code}` : ''}
            </span>
          </div>
          {cashierShift && !shiftError && !isShiftLoading && <span className="touch-sale-shift"><i aria-hidden="true" /> Shift active</span>}
          <div className="flex shrink-0 gap-1.5">
            {canOpenReports && <button type="button" onClick={() => setOverlay('reports')}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-white/40 bg-white/10 px-2.5 text-xs font-bold text-white hover:bg-white/20">
              <ClipboardList size={15} /> Reports
            </button>}
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-white/40 bg-white/10 px-2.5 text-[10px] font-bold uppercase text-white hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              aria-label="Open POS Settings"
            >
              <Settings2 size={14} /> <span className="hidden sm:inline">POS Settings</span>
            </button>
            <button
              type="button"
              onClick={requestExit}
              disabled={exitLocked || exitBusy}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-red-500 bg-red-600 px-2.5 text-[10px] font-bold uppercase text-white hover:bg-red-700 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              aria-label="Exit Touch Sale"
            >
              <ArrowLeft size={14} /> MAIN / Exit
            </button>
          </div>
        </div>
      </header>

      <nav className="touch-sale-top-nav" aria-label="Counter workspace">
        {currentUser?.id && <button type="button" disabled={exitLocked || isProcessing}
          onClick={() => setOverlay('sale-entry')}>Sale Entry</button>}
        {canOpenItemMaster && <button type="button"
          disabled={exitLocked || isProcessing || cart.length > 0}
          title={cart.length ? 'Hold or finish the current bill before opening Item Master.' : undefined}
          onClick={() => setActiveTab('Products')}>Item Master</button>}
        <button type="button" aria-current="page" onClick={() => {
          setMobileItemsVisible(true);
          if (window.matchMedia('(min-width: 1024px)').matches) barcodeInputRef.current?.focus();
        }}>Touch Sale</button>
      </nav>

      <div className="grid shrink-0 grid-cols-2 gap-2 border-b border-slate-200 bg-white p-2 lg:hidden">
        <button
          type="button"
          aria-pressed={!mobileItemsVisible}
          onClick={() => setMobileItemsVisible(false)}
          className={cn(
            'min-h-11 rounded-lg px-3 text-sm font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500',
            !mobileItemsVisible ? 'bg-blue-700 text-white' : 'bg-slate-100 text-slate-700'
          )}
        >
          <span className="inline-flex items-center gap-2"><ShoppingCart size={17} /> Bill ({cartSummary?.totalQuantity ?? 0})</span>
        </button>
        <button
          type="button"
          aria-pressed={mobileItemsVisible}
          onClick={() => setMobileItemsVisible(true)}
          className={cn(
            'min-h-11 rounded-lg px-3 text-sm font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500',
            mobileItemsVisible ? 'bg-blue-700 text-white' : 'bg-slate-100 text-slate-700'
          )}
        >
          <span className="inline-flex items-center gap-2"><PackageSearch size={17} /> Products</span>
        </button>
      </div>

      <main
        className="touch-sale-main grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,var(--pos-billing-ratio))_minmax(20rem,1fr)]"
        aria-label="Point of sale"
      >
        <div className="touch-sale-catalog-stack">
          <div className="touch-sale-lookup relative z-30 grid shrink-0 grid-cols-[minmax(7rem,0.75fr)_minmax(0,1.25fr)] items-end gap-2 border-b border-blue-100 bg-blue-50 px-3 py-2 sm:gap-4 lg:grid-cols-[minmax(12rem,0.65fr)_minmax(0,1.4fr)_minmax(10rem,auto)]">
        <div className="min-w-0">
          <p className="touch-sale-field-label"><Barcode size={15} aria-hidden="true" /> Barcode <kbd>F3</kbd></p>
          <div className="flex min-w-0 gap-2">
            <BarcodeInput placeholder="Scan barcode" />
            {canCreateItem && <button type="button" disabled={exitLocked || isProcessing}
              className="min-h-10 shrink-0 rounded-md border border-blue-300 bg-white px-3 text-xs font-black text-blue-950 hover:bg-blue-100 disabled:opacity-40"
              onClick={() => { setNewItemBarcode(barcodeInputRef.current?.value?.trim() || ''); setOverlay('new-item'); }}
              aria-label="N · New Item" title="New Item">N · New</button>}
          </div>
        </div>
        <div className="min-w-0">
          <p className="touch-sale-field-label"><Search size={15} aria-hidden="true" /> Item name / SKU <kbd>F1</kbd></p>
          <ProductSearch />
        </div>
        <div className="touch-sale-payable hidden self-center text-right lg:block">
          <p className="text-[10px] font-black uppercase tracking-wide text-blue-900">Bill payable</p>
          <p className="text-xl font-black tabular-nums text-blue-950">{formatMoney(finalTotal)}</p>
        </div>
      </div>
          <RightSidebar className={cn('min-h-0', mobileItemsVisible ? 'flex' : 'hidden lg:grid')} paymentTarget={paymentTarget} />
          <div className="touch-sale-tools flex shrink-0 flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-3 py-1.5">
        {String(currentUser?.tenant_id) === '1' && currentUser?.company_code === 'NMM001' && (
          <button type="button" disabled={exitLocked || isProcessing} onClick={() => setOverlay('rewards')}
            className="min-h-10 rounded-md border border-amber-200 bg-amber-50 px-4 text-xs font-black text-amber-950 disabled:opacity-40">
            R To C · Points to wallet
          </button>
        )}
        <button type="button" disabled={!cart.length || exitLocked || isProcessing} onClick={() => setShowPaymentModal(true)}
          className="min-h-10 rounded-md bg-blue-900 px-4 text-xs font-black text-white disabled:opacity-40">Review payment</button>
        <button type="button" disabled={!cart.length || exitLocked || isProcessing}
          onClick={() => void handleHoldBill()}
          className="min-h-10 rounded-md border border-emerald-200 bg-emerald-50 px-4 text-xs font-black text-emerald-950 disabled:opacity-40">Save draft</button>
        <button type="button" disabled={exitLocked || isProcessing} onClick={() => setOverlay('import')}
          className="min-h-10 rounded-md border border-blue-200 bg-blue-50 px-4 text-xs font-black text-blue-950 disabled:opacity-40">Import Excel</button>
        {currentUser?.id && <button type="button" onClick={() => setOverlay('saved-bills')}
          className="min-h-10 rounded-md border border-blue-200 bg-blue-50 px-3 text-xs font-black text-blue-950">Bill View</button>}
        {canResolveRefunds && <button type="button" onClick={() => setOverlay('refunds')}
          className="min-h-10 rounded-md border border-blue-200 bg-blue-50 px-3 text-xs font-black text-blue-950">Refunds</button>}
        {canOpenOrders && <button type="button" onClick={() => {
          setOverlay('online-orders');
          void fetchInitialData?.(true,true,{resources:['orders']});
        }} className="min-h-10 rounded-md border border-indigo-200 bg-indigo-50 px-3 text-xs font-black text-indigo-950">
          Online Orders {orderSyncError ? '· check sync' : '('+onlineOrders.length+')'}
        </button>}
        {posSellerGstin && <span className="rounded-md bg-blue-50 px-2 py-1 text-xs font-bold text-blue-950" title={posSellerGstin}>Local GST · Uttar Pradesh (09)</span>}
        <span className="ml-auto whitespace-nowrap text-xs font-semibold text-slate-600">
          Date <strong className="text-slate-900">{clockNow.toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata' })}</strong>
        </span>
      </div>
          <div ref={setBillActionsTarget} className={cn('touch-sale-action-dock', mobileItemsVisible ? 'hidden lg:block' : 'block')} />
        </div>
        <div className={cn('touch-sale-checkout-stack', mobileItemsVisible ? 'hidden lg:flex' : 'flex')}>
          <CenterPanel actionsTarget={billActionsTarget} className="min-h-0" />
          <div className="touch-sale-payment-slot" ref={setPaymentTarget} />
        </div>
      </main>

      {settings.showStatusFooter && <footer className="touch-sale-footer flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-blue-950 px-3 py-1.5 text-[10px] font-semibold text-white sm:px-4" style={{ backgroundColor: 'var(--pos-footer-bg)' }}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="inline-flex items-center gap-1.5">
            <span className={cn('h-2 w-2 rounded-full', scanStatus?.type === 'error' ? 'bg-red-400' : scanStatus?.type === 'success' ? 'bg-emerald-400' : 'bg-slate-300')} />
            Scanner {scanStatus?.message || 'Ready'}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className={cn('h-2 w-2 rounded-full', shiftError ? 'bg-red-400' : isShiftLoading ? 'bg-amber-300' : cashierShift ? 'bg-emerald-400' : 'bg-amber-300')} />
            {shiftError ? 'Shift unavailable' : isShiftLoading ? 'Checking cashier shift' : cashierShift ? 'Cashier shift open' : 'Cashier shift required'}
          </span>
          {settings.showShortcutFooter && <span>F1 Search · F2 Last Qty · F3 Barcode · Alt+C Customer · Alt+H Hold · Alt+G Grid · F4 Held · F6 Cash Pay · F7 Shift · F8 Discount · F9 Activity · F10 Devices · F12 Checkout · +/- Qty · Del Remove</span>}
        </div>
        <span className="text-white/80">
          {cashierShift ? 'Shift Open' : shiftError ? 'Shift unavailable' : isShiftLoading ? 'Checking shift' : 'Shift required'}
          {' · '}{cartSummary?.totalQuantity ?? cart.length} items
        </span>
      </footer>}
      {overlay === 'exit' && (
        <CounterDialog title="Exit Touch Sale?" onClose={closeOverlay}>
          <div className="space-y-4 p-5">
            <p className="text-sm text-slate-700">This bill still has {cart.length} item line(s). Hold it to finish later, or discard it and exit without taking payment.</p>
            {exitError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm font-semibold text-red-800">{exitError}</p>}
            <div className="grid gap-2">
              <button type="button" onClick={() => void confirmExit('hold')} disabled={exitBusy || exitLocked} className="min-h-12 rounded-lg bg-blue-800 px-4 font-bold text-white disabled:opacity-50">{exitBusy ? 'Saving…' : 'Hold & exit'}</button>
              <button type="button" onClick={() => void confirmExit('discard')} disabled={exitBusy || exitLocked} className="min-h-11 rounded-lg border border-red-200 px-4 font-bold text-red-800 disabled:opacity-50">Discard & exit</button>
              <button type="button" onClick={closeOverlay} disabled={exitBusy} className="min-h-11 rounded-lg border border-slate-200 px-4 font-bold disabled:opacity-50">Keep billing</button>
            </div>
          </div>
        </CounterDialog>
      )}
      {overlay === 'reports' && (
        <CounterDialog title="Reports · current bill stays open" wide onClose={closeOverlay}>
          <Suspense fallback={<p className="p-5" role="status">Loading reports…</p>}>
            <TouchSaleReports currentUser={currentUser} />
          </Suspense>
        </CounterDialog>
      )}
      {overlay === 'import' && (
        <Suspense fallback={<CounterDialog title="Import Excel" onClose={closeOverlay}><p className="p-4">Loading import…</p></CounterDialog>}>
          <CounterImport onClose={closeOverlay} />
        </Suspense>
      )}
      {overlay === 'refunds' && canResolveRefunds && (
        <Suspense fallback={<CounterDialog title="Refunds" onClose={closeOverlay}><p className="p-4">Loading refunds…</p></CounterDialog>}>
          <CounterRefundQueue user={currentUser} onClose={closeOverlay} />
        </Suspense>
      )}
      {(overlay === 'saved-bills' || overlay === 'sale-entry') && (!exitLocked || overlay === 'saved-bills') && (
        <Suspense fallback={<CounterDialog title="Bill View" onClose={closeOverlay}><p className="p-4">Loading saved bills…</p></CounterDialog>}>
          <SavedBillView onClose={closeOverlay} saleEntry={overlay === 'sale-entry'} />
        </Suspense>
      )}
      {overlay === 'online-orders' && canOpenOrders && (
        <Suspense fallback={<CounterDialog title="Online Orders" onClose={closeOverlay}><p className="p-4">Loading orders…</p></CounterDialog>}>
          <OnlineOrderDrawer orders={onlineOrders} onClose={closeOverlay} error={orderSyncError}
            loading={inventoryLoading} ordersHref={window.location.pathname.replace(/[^/]+\/?$/, 'orders')} />
        </Suspense>
      )}
      {overlay === 'rewards'  && (
        <Suspense fallback={<CounterDialog title="R To C" onClose={closeOverlay}><p className="p-4">Loading reward balance…</p></CounterDialog>}>
          <RewardWalletDialog onClose={closeOverlay} />
        </Suspense>
      )}
      {overlay === 'new-item' && canCreateItem && (
        <Suspense fallback={<CounterDialog title="New Item" onClose={closeOverlay}><p className="p-4">Loading Item Master…</p></CounterDialog>}>
          <ProductMaster currentUser={currentUser} createOnly canCreate={canCreateItem} initialBarcode={newItemBarcode}
            products={products} categories={categories} brands={brands} subcategories={subcategories} units={units}
            uploadImage={uploadImage} fetchInitialData={fetchInitialData} onCloseCreate={closeOverlay} />
        </Suspense>
      )}
      <POSSettingsDialog
        open={settingsOpen}
        initialSettings={posLayoutSettings}
        canManage={canManagePOSLayoutSettings(currentUser)}
        onClose={() => setSettingsOpen(false)}
        onPreview={setPreviewSettings}
        onCancelPreview={() => setPreviewSettings(null)}
        onSave={async (nextSettings) => {
          await savePOSLayoutSettings(nextSettings);
          setPreviewSettings(null);
        }}
      />
    </div>
  );
};

export default POSLayout;
