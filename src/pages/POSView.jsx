import { printSavedThermalInvoice } from '../components/printSavedThermalInvoice';
import { billingMessage } from '../utils/pos/calculations';
import React, { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback, Suspense } from 'react';
import { AlertOctagon, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { useLocation, useNavigate } from 'react-router-dom';
import { COUNTER_HOME_QUERY, counterWorkspacePath, isCounterHome } from '../features/pos/counterHome.js';
import {
  toFloat, getPaymentMethod, getCartUnitPrice, formatTime,
  filterProductsBySearch, filterProducts, buildBarcodeIndex
} from '../utils/pos';
import { supabase } from '../supabase';
import { DB_SCHEMA } from '../dbSchema';
import { buildAtomicCheckoutPayload, runPOSCheckoutOnce } from '../utils/pos/atomicCheckout';
import { fetchPersistedPOSInvoice } from '../utils/pos/receiptHelpers';
import { validatePOSDiscountInput } from '../utils/pos/calculations';
import { selectBestPOSPromotion } from '../utils/pos/posOfferPricing';
import { syncCartInventory } from '../utils/inventorySync';

import {
  POSErrorBoundary,
  ReceiptDialog,
  HoldQueueDialog,
  PaymentDialog,
  ManagerOverrideDialog,
  DiscountDialog,
  VoidDialog,
  ShiftDashboard,
  AuditTimeline,
  HardwareDashboard
} from '../components';
import POSLayout from '../features/pos/components/POSLayout';

import {
  useBarcodeEngine, useCustomerEngine, useHoldEngine,
  useKeyboardWorkflow, useSessionActivity, useBillingCalculations
} from '../hooks';
import usePosActions, {
  changePOSCartItemQuantity,
  setPOSCartItemQuantity,
  isPOSQuantityWithinStock
} from '../features/pos/hooks/usePosActions';

import { POSProvider } from '../context';
import { PaymentProvider, usePayment } from '../features/pos/payment';
import { isLocalPosTestMode } from '../utils/localPosTestMode';
import {
  canManagePOSLayoutSettings,
  getPOSLayoutSettingsRow,
  normalizePOSLayoutSettings,
  parsePOSLayoutSettings
} from '../features/pos/settings/posLayoutSettings';
import { savePOSLayoutSettingsToSupabase } from '../features/pos/settings/posLayoutSettingsBackend';

import { reserveRequest } from '../utils/pos/retryJournal';
import { readPendingShiftClose, markPendingShiftClose, clearPendingShiftClose, confirmedShiftOperation, shiftCloseTarget } from '../utils/pos/cashierShiftRecovery';
import { switchHeldCart } from '../utils/pos/heldCartSwitch';
import {getPendingCheckout,reserveCheckoutAttempt,clearConfirmedCheckout,reconcileCheckout} from '../utils/pos/checkoutRecovery';
import { canBillNegativeStock } from '../features/pos/negativeStock';
import { useUnfocusedScanner } from '../features/pos/hooks/useUnfocusedScanner';
import CheckoutRecoveryDialog from '../components/CheckoutRecoveryDialog';

import CounterDialog from '../features/pos/components/CounterDialog';
import {
  counterScope, scopedCounterDraft, inspectSelfCheckout, switchSelfCheckout,
  holdPricingDetails, readHeldPricingDetails
} from '../utils/pos/selfCheckoutHandoff';

function POSViewContent({
  counterCart, setCounterCart, counterDraftRef,
  products,
  categories,
  brands,
  subcategories = [], units = [], uploadImage,
  offers = [],
  coupons = [],
  appConfigRows = [],
  users = [],
  currentUser,
  fetchInitialData,
  setAppConfig,
  setAppConfigRows,
  appConfig,
  setActiveTab,
  orders,
  orderItems = [],
  loading = false,
  inventoryError = '',
  reportStatus,
  isAllowed, onExitCounter, counterNavigationRef
}) {
  // --- Performance Diagnostics ---
  const renderCount = useRef(0);
  const mountTime = useRef(Date.now());
  if (import.meta.env.DEV) {
    renderCount.current++;
  }

  // A queued kiosk list is not the cashier's active cart. Keep that draft in RAM,
  // scoped to this cashier and store while moving between admin screens.
  const draftScope=counterScope(currentUser);
  const [initialDraft]=useState(() => scopedCounterDraft(counterDraftRef?.current,currentUser));
  const mounted = useRef(false);
  useLayoutEffect(()=>{
    mounted.current=true;
    return ()=>{mounted.current=false;};
  },[]);
  const localPendingHoldRef = useRef(null);
  const pendingHoldRef = initialDraft?.pendingHoldRef || localPendingHoldRef;
  const [cart, setCart] = useState(() => initialDraft?.cart || []);
  const [dismissedHandoff,setDismissedHandoff]=useState(null);
  const [handoffBusy,setHandoffBusy]=useState(false);
  const [handoffError,setHandoffError]=useState('');
  const handoffInFlight=useRef(false);
  const waitingHandoff=Boolean(counterCart?.scope && counterCart.scope===draftScope);
  const wantsHandoffReview=waitingHandoff && dismissedHandoff!==counterCart;
  useEffect(() => {
    if (!cart.length) return;
    const confirmLeave = event => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener('beforeunload', confirmLeave);
    return () => window.removeEventListener('beforeunload', confirmLeave);
  }, [cart.length]);
  const [customerInfo, setCustomerInfo] = useState(() => initialDraft?.customerInfo || { name: '', mob: '', add: '' });
  const [searchTerm, setSearchTerm] = useState('');
  const [activeCategory, setActiveCategory] = useState('All');
  const [billDiscount, setBillDiscount] = useState(initialDraft?.billDiscount || 0);
  const [deliveryChargePercent, setDeliveryChargePercent] = useState(initialDraft?.deliveryChargePercent || 0);
  const [flatDiscount, setFlatDiscount] = useState(initialDraft?.flatDiscount || 0);
  const [couponCode, setCouponCode] = useState(initialDraft?.couponCode || '');
  const [discountOverrideApprovalId, setDiscountOverrideApprovalId] = useState(initialDraft?.discountOverrideApprovalId ?? null);
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [showSearchDropdown, setShowSearchDropdown] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const [selectedCartId, setSelectedCartId] = useState(null);
  const [lastAddedId, setLastAddedId] = useState(null);
  const cartContainerRef = useRef(null);
  const searchInputRef = useRef(null);

  useEffect(() => {
    setCart((currentCart) => syncCartInventory(currentCart, products));
    setSelectedProduct((currentProduct) => {
      if (!currentProduct) return currentProduct;
      return products.find((product) => String(product.id) === String(currentProduct.id)) || currentProduct;
    });
  }, [products]);

  // --- Payment, Checkout & Dialog States ---
  const [returnCredit, setReturnCredit] = useState(initialDraft?.returnCredit ?? null);
  const [paymentAmounts, setPaymentAmounts] = useState(() => initialDraft?.paymentAmounts || { Cash: 0, UPI: 0, Card: 0 });
  const [paymentReferences,setPaymentReferences]=useState({upi:'',card:''});
  const [paymentError, setPaymentError] = useState('');
  const cashInputRef = useRef(null);
  const [checkoutStep, setCheckoutStep] = useState('idle');
  const [showReceiptDialog, setShowReceiptDialog] = useState(false);
  const [printStatus, setPrintStatus] = useState('idle');
  const [showVoidDialog, setShowVoidDialog] = useState(false);
  const [voidForm, setVoidForm] = useState({ reason: '', remarks: '' });
  const [isVoiding, setIsVoiding] = useState(false);
  const [showDiscountPanel, setShowDiscountPanel] = useState(false);
  const [discountInput, setDiscountInput] = useState({ type: 'percent', value: '' });
  const [isTouchMode, setIsTouchMode] = useState(() => (
    typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(pointer: coarse)').matches
  ));
  const [showKeypad, setShowKeypad] = useState(false);
  const [keypadContext, setKeypadContext] = useState({ title: '', value: '', onConfirm: null });
  const [showOverride, setShowOverride] = useState(false);
  const [overrideAction, setOverrideAction] = useState({ id: '', label: '', onApprove: null });
  const [overrideData, setOverrideData] = useState({ reason: 'Manager Approval', remarks: '' });
  const [isApproving, setIsApproving] = useState(false);
  const lastFocusedElement = useRef(null);
  const [lastOrderData, setLastOrderData] = useState(null);
  const [lastSavedOrderId, setLastSavedOrderId] = useState(null);
  const [invoiceLoading, setInvoiceLoading] = useState(false);
  const [invoiceError, setInvoiceError] = useState('');
  const invoiceLoadRequestRef = useRef(0);
  const [posFilter, setPosFilter] = useState('All');
  const [showScanner, setShowScanner] = useState(false);
  const [isSplitPayment, setIsSplitPayment] = useState(Boolean(initialDraft?.isSplitPayment));
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [recoveryMessage,setRecoveryMessage]=useState('');
  const [recoveryTick,setRecoveryTick]=useState(0);
  const [recoveryBusy,setRecoveryBusy]=useState(false);
  const recoveryRef=useRef(false);
  const pendingCheckout=useMemo(()=>{try{return getPendingCheckout(currentUser);}catch{return {storageError:true};}},[currentUser,recoveryTick]);
  useEffect(()=>{const refresh=()=>setRecoveryTick(n=>n+1);window.addEventListener('storage',refresh);return()=>window.removeEventListener('storage',refresh);},[]);
  const checkoutInFlightRef = useRef(false);
  const custSearchRef = useRef(null);

  const { addToCart } = usePosActions();
  const allowNegativeStock = canBillNegativeStock(currentUser);
  const canOpenItemMaster = Boolean(isAllowed?.('Products'));
  const canCreateItem = ['admin', 'super_admin'].includes(currentUser?.role) && canOpenItemMaster;
  const canOpenOrders = Boolean(isAllowed?.('Orders'));
  const orderSyncError = reportStatus?.[DB_SCHEMA.ORDERS.table]?.ok === false ? 'Online orders did not refresh. Open Orders or try again.' : '';
  const canOpenReports = Boolean(isAllowed?.('TouchSaleReports'));
  const handleAddToCart = useCallback((product) => {
    const currentProduct = products.find((item) => String(item.id) === String(product?.id)) || product;
    const currentQuantity = cart.find((item) => String(item.id) === String(currentProduct?.id))?.quantity || 0;
    if (!currentProduct || currentProduct.is_active === false || currentProduct.is_deleted === true) return;
    if (!allowNegativeStock && !isPOSQuantityWithinStock(currentProduct, currentQuantity + 1)) {
      toast.error(Number(currentProduct?.stock) <= 0
        ? 'This product is out of stock'
        : 'Requested quantity exceeds available stock');
      return;
    }
    setSelectedProduct(currentProduct);
    addToCart(currentProduct, setCart, setLastAddedId, setSelectedCartId);
  }, [addToCart, cart, products, allowNegativeStock]);

  // --- Engine Hooks ---
  const sessionActivity = useSessionActivity({ orders });
  const {
    sessionStartTime, sessionActivities, sessionOrders, setSessionOrders,
    showShiftPanel, setShowShiftPanel, sessionMetrics, setSessionActivitiesCount,
    showTimeline, setShowTimeline, timelineFilter, setTimelineFilter,
    timelineSearch, setTimelineSearch, showHardwareDashboard, setShowHardwareDashboard,
    hardwareLogs, lastHardwareAction, setLastHardwareAction,
    addSessionActivity, addHardwareLog, shiftStats, filteredTimeline, timelineStats
  } = sessionActivity;

  const cashierScope = JSON.stringify([currentUser?.tenant_id, currentUser?.company_code, currentUser?.id]);
  const [shiftState, setShiftState] = useState({ scope: '', shift: null, loading: true, error: '' });
  const [isShiftProcessing, setIsShiftProcessing] = useState(false);
  const touchSaleV2Enabled=shiftState.scope===cashierScope&&shiftState.ready===true;
  const pendingShiftClose = readPendingShiftClose(cashierScope);
  const cashierShift = shiftState.scope === cashierScope ? shiftState.shift : null;
  const isShiftLoading = shiftState.scope !== cashierScope || shiftState.loading;
  const shiftError = shiftState.scope === cashierScope ? shiftState.error : '';
  const [shiftActionError, setShiftActionError] = useState(null);
  const latestShiftRead = useRef(0);
  const activeShiftScope = useRef(null);
  const shiftRequestRef = useRef(false);
  const shiftIdempotencyRef = useRef({});

  const refreshCashierShift = useCallback(async () => {
    if (activeShiftScope.current !== cashierScope) return null;
    const read = ++latestShiftRead.current;
    setShiftState({ scope: cashierScope, shift: null, loading: true, error: '' });
    try {
      if (!currentUser?.company_code || !currentUser?.tenant_id || !currentUser?.id) {
        throw new Error('Select an authorized cashier and store first.');
      }
      const {data:ready,error:readyError}=await supabase.rpc('pos_v2_ready',{p_tenant_id:currentUser.tenant_id,p_company_code:currentUser.company_code});
      if(readyError)throw readyError;
      if(ready!==true){if(read===latestShiftRead.current)setShiftState({scope:cashierScope,shift:null,ready:false,loading:false,error:'Touch Sale billing is temporarily paused. Refresh before taking payment.'});return null;}
      const { data, error } = await supabase.rpc('pos_cashier_shift_current', {
        p_tenant_id: currentUser.tenant_id,
        p_company_code: currentUser.company_code
      });
      if (error) throw error;
      if (read === latestShiftRead.current) {
        setShiftState({ scope: cashierScope, shift: data || null, ready: true, loading: false, error: '' });
      }
      return data || null;
    } catch (error) {
      console.error('Cashier shift load failed:', error);
      if (read === latestShiftRead.current) {
        setShiftState({ scope: cashierScope, shift: null, loading: false,
          error: 'The backend could not verify your cashier shift. Tap Refresh before taking payment.' });
      }
      throw error;
    }
  }, [cashierScope, currentUser?.company_code, currentUser?.tenant_id, currentUser?.id]);

  useEffect(() => {
    activeShiftScope.current = cashierScope;
    refreshCashierShift().catch(() => {});
    return () => {
      activeShiftScope.current = null;
      latestShiftRead.current += 1;
    };
  }, [cashierScope, refreshCashierShift]);

  const runShiftOperation = useCallback(async (operation, parameters, keyName) => {
    if (!touchSaleV2Enabled) return null;
    if (shiftRequestRef.current) return null;
    const pendingClose = readPendingShiftClose(cashierScope);
    if (pendingClose === false || (pendingClose && keyName !== 'close')) {
      throw new Error('Confirm the earlier shift close before making another shift entry.');
    }
    shiftRequestRef.current = true;
    setIsShiftProcessing(true);
    setShiftActionError(null);
    try {
      const signature = JSON.stringify({ operation, parameters });
      const requestSlot = cashierScope + ':' + keyName;
      let pendingRequest = shiftIdempotencyRef.current[requestSlot];
      if (pendingRequest && pendingRequest.signature !== signature) {
        throw new Error('A prior shift response may be pending. Retry the unchanged request to safely confirm its result.');
      }
      if (!pendingRequest) {
        const randomUUID = globalThis.crypto?.randomUUID;
        if (typeof randomUUID !== 'function') {
          throw new Error('Secure request IDs are unavailable in this browser.');
        }
        pendingRequest = {
          signature,
          key: randomUUID.call(globalThis.crypto)
        };
        shiftIdempotencyRef.current[requestSlot] = pendingRequest;
      }
      const journal = await reserveRequest(currentUser, 'shift.' + operation, parameters, pendingRequest.key);
      if (journal.changed) throw new Error('Check the pending shift movement before changing its details.');
      pendingRequest.key = journal.key;
      if (keyName === 'close') markPendingShiftClose(cashierScope, parameters.p_shift_id);
      const { data, error } = await supabase.rpc(operation, {
        ...parameters,
        p_idempotency_key: pendingRequest.key
      });
      if (error) {
        if (keyName === 'close' && error.code === 'P0001' && [
          'POS_MIXED_TENDER_RECONCILIATION_UNAVAILABLE', 'POS_LEGACY_RETURN_REQUIRES_RECONCILIATION',
          'POS_SHIFT_ALREADY_CLOSED'
        ].includes(error.message)) {
          journal.finish();
          clearPendingShiftClose(cashierScope, parameters.p_shift_id);
          delete shiftIdempotencyRef.current[requestSlot];
          if (error.message === 'POS_SHIFT_ALREADY_CLOSED') {
            if (activeShiftScope.current === cashierScope) await refreshCashierShift().catch(() => {});
            throw new Error('This shift was already closed using a different request. Check the saved closing before opening another shift.');
          }
        }
        throw error;
      }
      if (!confirmedShiftOperation(operation, parameters, data)) {
        throw new Error('Shift entry not confirmed. Retry the same details, do not enter it again.');
      }
      journal.finish();
      if (keyName === 'close') clearPendingShiftClose(cashierScope, parameters.p_shift_id);
      if (activeShiftScope.current === cashierScope) await refreshCashierShift().catch(() => {});
      delete shiftIdempotencyRef.current[requestSlot];
      return activeShiftScope.current === cashierScope ? data : null;
    } catch (error) {
      console.error(`Cashier shift operation failed (${operation}):`, error);
      setShiftActionError({ scope: cashierScope, message: error?.message || 'Cashier shift operation failed.' });
      throw error;
    } finally {
      shiftRequestRef.current = false;
      setIsShiftProcessing(false);
    }
  }, [touchSaleV2Enabled,cashierScope, currentUser, refreshCashierShift]);

  const openCashierShift = useCallback((openingCash) => runShiftOperation(
    'pos_cashier_shift_open',
    {
      p_tenant_id: currentUser?.tenant_id,
      p_company_code: currentUser?.company_code,
      p_opening_cash: openingCash
    },
    'open'
  ), [currentUser?.company_code, currentUser?.tenant_id, runShiftOperation]);

  const recordCashierMovement = useCallback((movementType, amount, reason) => runShiftOperation(
    'pos_cashier_shift_record_movement',
    {
      p_shift_id: cashierShift?.id,
      p_movement_type: movementType,
      p_amount: amount,
      p_reason: reason,
      p_company_code: currentUser?.company_code,
      p_tenant_id: currentUser?.tenant_id
    },
    movementType
  ), [cashierShift?.id, currentUser?.company_code, currentUser?.tenant_id, runShiftOperation]);

  const closeCashierShift = useCallback((countedCash) => runShiftOperation(
    'pos_cashier_shift_close',
    {
      p_shift_id: shiftCloseTarget(pendingShiftClose || cashierShift?.id),
      p_counted_cash: countedCash,
      p_company_code: currentUser?.company_code,
      p_tenant_id: currentUser?.tenant_id
    },
    'close'
  ), [pendingShiftClose, cashierShift?.id, currentUser?.company_code, currentUser?.tenant_id, runShiftOperation]);

  const barcodeMap = useMemo(() => buildBarcodeIndex(products), [products]);
  const handleAmbiguousBarcode = useCallback((code) => {
    setSearchTerm(code);
    setShowSearchDropdown(true);
  }, []);
  const barcodeEngine = useBarcodeEngine({
    barcodeMap,
    addToCart: handleAddToCart,
    onAmbiguousBarcode: handleAmbiguousBarcode,
    addSessionActivity,
    addHardwareLog
  });
  const { scanStatus, barcodeInputRef, handleBarcodeScan, submitBarcode, triggerScanFeedback } = barcodeEngine;

  const customerEngine = useCustomerEngine({
    users, orders, addSessionActivity, barcodeInputRef,
    initialCustomer: initialDraft?.customer, initialRedeemPoints: initialDraft?.redeemPoints
  });
  const {
    custSearch, setCustSearch, showCustDropdown, setShowCustDropdown,
    selectedCustIdx, setSelectedCustIdx, selectedUser, setSelectedUser,
    customerHistory, customerLoyalty, applyRewardBalance, redeemPoints, setRedeemPoints,
    customerDataLoading, customerDataError,
    filteredUsers, customerStats, selectCustomer, handleCustSearchKeyDown
  } = customerEngine;

  useLayoutEffect(()=>{
    if(!counterDraftRef || !draftScope)return;
    counterDraftRef.current={scope:draftScope,draft:cart.length&&!showReceiptDialog ? {
      cart,customerInfo,customer:{user:selectedUser,search:custSearch},
      billDiscount,flatDiscount,couponCode,deliveryChargePercent,
      discountOverrideApprovalId,returnCredit,paymentAmounts,isSplitPayment,
      redeemPoints,pendingHoldRef
    } : null};
  },[counterDraftRef,draftScope,cart,customerInfo,selectedUser,custSearch,billDiscount,flatDiscount,couponCode,
    deliveryChargePercent,discountOverrideApprovalId,returnCredit,paymentAmounts,isSplitPayment,redeemPoints,showReceiptDialog,pendingHoldRef]);

  const clearCart = useCallback(() => {
    setCart([]);
    setCustomerInfo({ name: '', mob: '', add: '' });
    setSelectedCartId(null);
    setPaymentAmounts({ Cash: 0, UPI: 0, Card: 0 });
    setPaymentReferences({upi:'',card:''});
    setReturnCredit(null);
    setBillDiscount(0);
    setFlatDiscount(0);
    setCouponCode('');
    setDiscountOverrideApprovalId(null);
    setSelectedUser(null);
    setCustSearch('');
    setRedeemPoints(0);
    setDeliveryChargePercent(0);
    setPaymentError('');
    setIsSplitPayment(false);
    setDiscountInput({ type: 'percent', value: '' });
  }, [setSelectedUser, setCustSearch, setRedeemPoints]);

  // Clear the saved draft even when the browser navigated away during a confirmed
  // hold, but never clear a different cashier's draft or a replacement cart.
  const onHoldConfirmed = useCallback(heldCart=>{
    const preserved=counterDraftRef?.current;
    if(preserved?.scope===draftScope && preserved?.draft?.pendingHoldRef===pendingHoldRef &&
      preserved.draft.cart===heldCart){
      counterDraftRef.current={scope:draftScope,draft:null};
      if(!mounted.current)pendingHoldRef.clearRestoredCart?.(heldCart);
    }
  },[counterDraftRef,draftScope,pendingHoldRef]);
  useLayoutEffect(()=>{
    const clearRestoredCart=heldCart=>{if(cart===heldCart)clearCart();};
    pendingHoldRef.clearRestoredCart=clearRestoredCart;
    return ()=>{
      if(pendingHoldRef.clearRestoredCart===clearRestoredCart)delete pendingHoldRef.clearRestoredCart;
    };
  },[cart,clearCart,pendingHoldRef]);

  const gstPricingMode = useMemo(() => {
    const setting = appConfigRows.find((row) => (
      row?.key === 'pos_gst_pricing_mode'
      && row?.is_active !== false
    ));
    return String(setting?.value ?? '').trim().toLowerCase() === 'inclusive'
      ? 'inclusive'
      : null;
  }, [appConfigRows]);
  const posLayoutConfigRow = useMemo(
    () => getPOSLayoutSettingsRow(appConfigRows, currentUser),
    [appConfigRows, currentUser]
  );
  const posLayoutSettings = useMemo(
    () => parsePOSLayoutSettings(posLayoutConfigRow?.value),
    [posLayoutConfigRow?.value]
  );
  const savePOSLayoutSettings = useCallback(async (settings) => {
    if (isLocalPosTestMode) {
      throw new Error('Shared POS settings cannot be saved in local test mode.');
    }
    const savedRow = await savePOSLayoutSettingsToSupabase(supabase, currentUser, settings);
    setAppConfigRows?.((rows) => {
      const currentRows = Array.isArray(rows) ? rows : [];
      const remainingRows = currentRows.filter((row) => !(
        row?.key === savedRow.key
        && String(row?.tenant_id) === String(savedRow.tenant_id)
        && String(row?.company_code) === String(savedRow.company_code)
      ));
      return [...remainingRows, savedRow];
    });
    setAppConfig?.((current) => ({ ...current, [savedRow.key]: savedRow.value }));
    toast.success('Shared POS settings saved');
  }, [currentUser, setAppConfig, setAppConfigRows]);
  const [counterCombos,setCounterCombos]=useState({scope:'',status:'loading',rows:[]});
  const comboScope=JSON.stringify([currentUser?.tenant_id,currentUser?.company_code]);
  useEffect(()=>{
    let active=true;
    const tenant=currentUser?.tenant_id, company=currentUser?.company_code;
    if(!tenant||!company)return ()=>{active=false;};
    supabase.from('combo_offers').select('id,title,items,combo_price,starts_at,ends_at,is_active')
      .eq('tenant_id',tenant).eq('company_code',company).eq('is_active',true).order('id')
      .then(({data,error})=>{if(active)setCounterCombos({scope:comboScope,status:error?'error':'ready',rows:Array.isArray(data)?data:[]});},
        ()=>{if(active)setCounterCombos({scope:comboScope,status:'error',rows:[]});});
    return ()=>{active=false;};
  },[currentUser?.tenant_id,currentUser?.company_code,comboScope]);
  const combos=counterCombos.scope===comboScope?counterCombos.rows:[];
  const comboReady=counterCombos.scope===comboScope&&counterCombos.status==='ready';
  const promotionResult = useMemo(() => selectBestPOSPromotion({
    cart,
    offers,
    coupons,
    combos,
    couponCode
  }), [cart, offers, coupons, combos, couponCode]);
  const activePromotion = promotionResult.selected;
  const handleApplyCoupon = useCallback((value) => {
    const code = String(value ?? '').trim().toUpperCase();
    if (!code) {
      setCouponCode('');
      return toast.info('Coupon removed');
    }
    const result = selectBestPOSPromotion({ cart, offers, coupons, combos, couponCode: code });
    if (result.couponError) return toast.error(result.couponError);
    setCouponCode(code);
    if (result.selected?.kind !== 'coupon') {
      toast.success('Coupon is valid; a better eligible offer will be applied instead');
    } else {
      toast.success(`Coupon ${code} applied`);
    }
  }, [cart, offers, coupons, combos]);

  const posSellerGstin = useMemo(() => {
    const raw = appConfigRows.find(row => row?.key === 'pos_local_gstin' && row.is_active !== false)?.value;
    const candidate = String(raw ?? '').replace(/^"|"$/g, '').trim().toUpperCase();
    return /^09[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]$/.test(candidate) ? candidate : null;
  }, [appConfigRows]);
  const billingCalculations = useBillingCalculations({
    cart, billDiscount, deliveryChargePercent, flatDiscount,
    redeemPoints, paymentAmounts, discountInput,
    promotion: activePromotion,
    gstPricingMode
  });
  const {
    subTotal, totalGst, discountAmount, deliveryChargeAmount, flatDiscountVal,
    pointsDiscountVal, totalDiscount, manualDiscount, finalTotal, roundOff, savingAmount, newNetTotal,
    paidTotal, changeReturn, remainingToPay, remainingAmount, isPaymentValid, cartSummary,
    paymentValidationError,
    taxBreakdown: baseTaxBreakdown, taxError: existingTaxError, billingError, promotionDiscount
  } = billingCalculations;
  const taxError = existingTaxError || (cart.some(item =>
    [item.cess_percent,item.cess,item.cess_pct].some(value=>(Number(value)||0)!==0)
  ) ? 'POS_LOCAL_GST_CESS_REVIEW' : posSellerGstin && deliveryChargeAmount > 0 ? 'POS_LOCAL_GST_SERVICE_REVIEW' : null);
  const taxBreakdown = useMemo(() => {
    if (!posSellerGstin || !baseTaxBreakdown || taxError || totalGst == null) return baseTaxBreakdown;
    const paise = Math.round(totalGst * 100);
    const cgst = Math.ceil(paise / 2);
    return { ...baseTaxBreakdown, cgst: cgst / 100, sgst: (paise - cgst) / 100 };
  }, [posSellerGstin, baseTaxBreakdown, totalGst, taxError]);

  const heldCustomerInfo=useMemo(()=>({...customerInfo,counterPricingV1:
    holdPricingDetails({selectedUser,billDiscount,flatDiscount,couponCode,deliveryChargePercent})
  }),[customerInfo,selectedUser,billDiscount,flatDiscount,couponCode,deliveryChargePercent]);
  const holdEngine = useHoldEngine({
    cart, customerInfo:heldCustomerInfo, finalTotal,
    clearCart, addSessionActivity, barcodeInputRef, setSessionActivitiesCount, currentUser,pendingHoldRef,onHoldConfirmed
  });
  const {
    heldBills, showHoldQueue, setShowHoldQueue,
    holdSearch, setHoldSearch, holdSort, setHoldSort,
    selectedHoldIdx, setSelectedHoldIdx, holdSuccessMsg,
    heldBillsLoading, heldBillsError, refreshHeldBills,
    filteredHeldBills, handleHoldBill, resumeHoldBill: resumeHoldBillEngine, deleteHeldBill
  } = holdEngine;

  // --- Operational Handlers ---
  const removeFromCart = useCallback((productId) => {
    const item = cart.find(i => i.id === productId);
    if (item) {
      addSessionActivity('Item Removed', `${item.name}`, 'Sales', 'warning');
    }
    setCart(prev => prev.filter(item => item.id !== productId));
    if (selectedCartId === productId) setSelectedCartId(null);
    toast.info("Item removed");
  }, [cart, selectedCartId, addSessionActivity]);

  const lastEnteredQty = useRef(null);
  const updateQty = useCallback((productId, newQty) => {
    if (newQty <= 0) {
      removeFromCart(productId);
      return true;
    }
    if (!Number.isFinite(Number(newQty))) return false;
    const item = cart.find(i => i.id === productId);
    const product = products.find((entry) => String(entry.id) === String(productId));
    if (!item) return false;
    if (!allowNegativeStock && !isPOSQuantityWithinStock(product || item, newQty)) {
      toast.error('Requested quantity exceeds available stock');
      return false;
    }
    lastEnteredQty.current = Number(newQty);
    if (item) addSessionActivity('Qty Changed', `${item.name} (${item.quantity} → ${newQty})`, 'Sales');
    setCart(prev => setPOSCartItemQuantity(prev, productId, newQty));
    return true;
  }, [removeFromCart, cart, products, addSessionActivity, allowNegativeStock]);

  const applyLastQty = useCallback(() => {
    if (selectedCartId == null || lastEnteredQty.current == null) return;
    updateQty(selectedCartId, lastEnteredQty.current);
  }, [selectedCartId, updateQty]);

  const focusBillGrid = useCallback(() => {
    const row = cart.find(item => item.id === selectedCartId) || cart[0];
    if (!row) return searchInputRef.current?.focus();
    setSelectedCartId(row.id);
    document.getElementById('pos-cart-row-' + row.id)?.focus();
  }, [cart, selectedCartId]);

  const changeQty = useCallback((productId, amount) => {
    const item = cart.find(entry => entry.id === productId);
    if (!item) return;
    const nextQuantity = Number(item.quantity) + amount;
    const product = products.find((entry) => String(entry.id) === String(productId));
    if (!Number.isFinite(nextQuantity)) return;
    if (!allowNegativeStock && !isPOSQuantityWithinStock(product || item, nextQuantity)) {
      toast.error('Requested quantity exceeds available stock');
      return;
    }
    addSessionActivity('Qty Changed', `${item.name} (${item.quantity} → ${Math.max(0, nextQuantity)})`, 'Sales');
    setCart(prev => changePOSCartItemQuantity(prev, productId, amount));
  }, [cart, products, addSessionActivity, allowNegativeStock]);

  const resumingRef = useRef(false);
  const [holdResumeRequest, setHoldResumeRequest] = useState(null);
  const [holdResumeBusy, setHoldResumeBusy] = useState(false);
  const handleResumeHoldBill = useCallback((hb) => {
    if (!hb?.id || checkoutInFlightRef.current || resumingRef.current || holdResumeRequest) return;
    setHoldResumeRequest({ bill: hb, choice: cart.length === 0 ? 'discard' : null, error: '', locked: false });
  }, [cart.length, holdResumeRequest]);

  const cancelHoldResume = useCallback(() => {
    if (resumingRef.current || holdResumeRequest?.locked) return;
    setHoldResumeRequest(null);
  }, [holdResumeRequest]);

  const confirmHoldResume = useCallback(async (choice) => {
    const request = holdResumeRequest;
    if (!request || checkoutInFlightRef.current || resumingRef.current) return;
    if (request.locked && choice !== request.choice) return;
    if (!['hold', 'discard'].includes(choice)) return;
    resumingRef.current = true;
    setHoldResumeBusy(true);
    try {
      const outcome = await switchHeldCart(request, choice, {
        holdCurrent: () => handleHoldBill({ focusAfter: false }),
        restore: bill => resumeHoldBillEngine(bill, { throwOnError: true }),
        replace: data => {
          clearCart();
          setCart(data.cart);
          const heldInfo=data.customerInfo||{};
          setCustomerInfo({name:heldInfo.name||'',mob:heldInfo.mob||'',add:heldInfo.add||''});
          const settings=readHeldPricingDetails(heldInfo);
          if(settings){
            setBillDiscount(settings.billDiscount);setFlatDiscount(settings.flatDiscount);
            setCouponCode(settings.couponCode);setDeliveryChargePercent(settings.deliveryChargePercent);
            const customer=settings.customerId!=null && users?.find(user=>String(user.id)===String(settings.customerId));
            if(customer)selectCustomer(customer);
          }
        }
      });
      setHoldResumeRequest(outcome);
    } finally {
      resumingRef.current = false;
      setHoldResumeBusy(false);
    }
  }, [holdResumeRequest, handleHoldBill, resumeHoldBillEngine, clearCart,users,selectCustomer]);

  const requestOverride = useCallback((actionId, label, onApprove, authorization) => {
    lastFocusedElement.current = document.activeElement;
    setOverrideAction({ id: actionId, label, onApprove, authorization });
    setOverrideData({ reason: 'Manager Approval', remarks: '' });
    setShowOverride(true);
  }, []);

  const handleOverrideApprove = useCallback(async (e) => {
    if (e) e.preventDefault();
    if (!touchSaleV2Enabled) return toast.error('Touch Sale billing is temporarily paused.');
    setIsApproving(true);
    try {
      const { data, error } = await supabase.rpc('authorize_pos_override_v2', {
        p_action_type: overrideAction.id,
        p_product_id: overrideAction.authorization?.productId ?? null,
        p_original_value: overrideAction.authorization?.originalValue ?? null,
        p_requested_value: overrideAction.authorization?.requestedValue ?? null,
        p_tenant_id: currentUser?.tenant_id ?? null,
        p_company_code: currentUser?.company_code ?? null,
        p_reason: overrideData.reason,
        p_remarks: overrideData.remarks || null
      });
      if (error) throw error;
      if (typeof data !== 'string' || !data) throw new Error('Manager approval response was invalid');
      toast.success(`${overrideAction.label} Approved`);
      setSessionActivitiesCount(prev => ({ ...prev, overrides: prev.overrides + 1 }));
      addSessionActivity('Manager Override', overrideAction.label, currentUser?.role || 'Manager', 'success');
      if (overrideAction.onApprove) overrideAction.onApprove(data);
      setShowOverride(false);
    } catch (err) {
      addSessionActivity('Override Denied', `Action: ${overrideAction.label}`, currentUser?.role || 'Manager', 'error');
      toast.error(err.message || 'Manager authorization failed');
    } finally {
      setIsApproving(false);
    }
  }, [touchSaleV2Enabled,overrideData.reason, overrideData.remarks, overrideAction, currentUser, addSessionActivity, setSessionActivitiesCount]);

  const handlePriceChangeAttempt = useCallback((productId, newPrice) => {
    const item = cart.find(i => i.id === productId);
    if (!item) return;
    const currentPrice = getCartUnitPrice(item);
    const requestedPrice = Number(newPrice);
    if (currentPrice === null || !Number.isFinite(requestedPrice) || requestedPrice < 0) {
      return toast.error('A valid current and requested price are required');
    }
    const originalPrice = Number.isFinite(Number(item.price_override_base_rate))
      ? Number(item.price_override_base_rate)
      : currentPrice;
    requestOverride(
      'price_override',
      `Override Price for ${item.name}`,
      (approvalId) => setCart(prev => prev.map(i => i.id === productId
        ? {
            ...i,
            sale_rate: requestedPrice,
            onlinerate: requestedPrice,
            price_override_approval_id: approvalId,
            price_override_base_rate: originalPrice
          }
        : i)),
      { productId, originalValue: originalPrice, requestedValue: requestedPrice }
    );
  }, [cart, requestOverride]);

  const handleDiscountChangeAttempt = useCallback((type, value) => {
    const validation = validatePOSDiscountInput(type, value, subTotal);
    if (!validation.valid) return toast.error(validation.error);
    const val = validation.value;
    if ((type === 'percent' && val > 20) || (type === 'flat' && val > 500)) {
      requestOverride(type === 'percent' ? 'high_discount_pct' : 'high_discount_flat', `Apply High Discount (${type === 'percent' ? val + '%' : '₹' + val})`, (approvalId) => {
        if (type === 'percent') { setBillDiscount(val); setFlatDiscount(0); }
        else { setFlatDiscount(val); setBillDiscount(0); }
        setDiscountOverrideApprovalId(approvalId);
        setShowDiscountPanel(false);
        addSessionActivity('Discount Applied', `${type === 'percent' ? val + '%' : '₹' + val}`, 'Discount', 'success');
      }, { originalValue: subTotal, requestedValue: val });
    } else {
      if (type === 'percent') { setBillDiscount(val); setFlatDiscount(0); }
      else { setFlatDiscount(val); setBillDiscount(0); }
      setDiscountOverrideApprovalId(null);
      setShowDiscountPanel(false);
      addSessionActivity('Discount Applied', `${type === 'percent' ? val + '%' : '₹' + val}`, 'Discount', 'success');
    }
  }, [subTotal, requestOverride, addSessionActivity]);

  const handleClearCartAttempt = useCallback(() => {
    if (cart.length === 0) return;
    setVoidForm({ reason: '', remarks: '' });
    setShowVoidDialog(true);
  }, [cart.length]);

  const handlePerformFullVoid = useCallback(() => {
    setIsVoiding(true);
    try {
      clearCart();
      setShowVoidDialog(false);
      setSessionActivitiesCount(prev => ({ ...prev, voids: prev.voids + 1 }));
      addSessionActivity('Cart Discarded', `Reason: ${voidForm.reason}`, 'Void', 'warning');
      toast.success('Unsaved cart discarded');
      setTimeout(() => barcodeInputRef.current?.focus(), 100);
    } finally {
      setIsVoiding(false);
    }
  }, [clearCart, voidForm.reason, addSessionActivity, barcodeInputRef, setSessionActivitiesCount, setSelectedUser, setCustSearch]);

  const handleConfirmVoidSale = useCallback((e) => {
    if (e) e.preventDefault();
    if (!voidForm.reason) { toast.error("Please select a reason"); return; }
    requestOverride('void_sale', 'Discard Current Cart', handlePerformFullVoid, {});
  }, [voidForm.reason, requestOverride, handlePerformFullVoid]);

  const handlePrintAgain = useCallback(async () => {
    if (printStatus === 'printing') return;
    if (!lastOrderData) {
      setPrintStatus('failed');
      toast.error('Persisted invoice data is not available to print.');
      return;
    }
    setPrintStatus('printing');
    addHardwareLog('Print Request Initiated', 'Receipt Printer');
    try {
      await printSavedThermalInvoice(lastOrderData, appConfig);
      setPrintStatus('success');
      setSessionActivitiesCount(prev => ({ ...prev, reprints: prev.reprints + 1 }));
      addSessionActivity('Reprint', `Bill: #${lastOrderData?.order_number}`, 'Receipt');
      addHardwareLog('Print Dialog Opened', 'Receipt Printer', 'success');
      toast.success('Print dialog opened');
    } catch (err) {
      setPrintStatus('failed');
      addHardwareLog('Print Failed', 'Receipt Printer', 'error');
      toast.error(err.message || 'Could not open the print dialog.');
    } finally {
      setTimeout(() => setPrintStatus('idle'), 3000);
    }
  }, [printStatus, lastOrderData, appConfig, addHardwareLog, addSessionActivity, setSessionActivitiesCount]);

  const loadPersistedInvoice = useCallback(async (orderId = lastSavedOrderId) => {
    if (!orderId) return;
    const requestId = ++invoiceLoadRequestRef.current;
    setInvoiceLoading(true);
    setInvoiceError('');
    try {
      const invoice = await fetchPersistedPOSInvoice(supabase, {
        orderId,
        tenantId: currentUser?.tenant_id,
        companyCode: currentUser?.company_code
      });
      if (requestId !== invoiceLoadRequestRef.current) return;
      setLastOrderData(invoice);
      setSessionOrders((previous) => {
        const withoutExisting = previous.filter((order) => Number(order.id) !== Number(invoice.id));
        return [...withoutExisting, invoice];
      });
    } catch (error) {
      if (requestId !== invoiceLoadRequestRef.current) return;
      console.error('Sale saved, but persisted invoice data could not be loaded:', error);
      setLastOrderData(null);
      setInvoiceError('Sale saved, but invoice records could not be loaded. Retry loading or find the saved order in Orders.');
    } finally {
      if (requestId === invoiceLoadRequestRef.current) setInvoiceLoading(false);
    }
  }, [lastSavedOrderId, currentUser?.tenant_id, currentUser?.company_code, setSessionOrders]);

  const closeReceiptDialog = useCallback(() => {
    invoiceLoadRequestRef.current += 1;
    setShowReceiptDialog(false);
    clearCart();
    setLastOrderData(null);
    setLastSavedOrderId(null);
    setInvoiceError('');
    setInvoiceLoading(false);
    setCheckoutStep('idle');
    setIsProcessing(false);
    checkoutInFlightRef.current = false;
    setTimeout(() => barcodeInputRef.current?.focus(), 100);
  }, [clearCart, barcodeInputRef]);

  const completeSavedCheckout = useCallback(async (orderId,key) => {
    // A mounted counter reconciles this journal; a detached one must not clear it
    // while the preserved draft could be about to reload.
    if (!mounted.current) return;
    clearConfirmedCheckout(currentUser,key);
    setPaymentReferences({upi:'',card:''});
    setRecoveryTick(n=>n+1);
    setRecoveryMessage('');
    setLastSavedOrderId(orderId);
    setLastOrderData(null);
    setInvoiceError('');
    setCheckoutStep('success');
    setShowReceiptDialog(true);
    setShowPaymentModal(false);
    setIsProcessing(false);
    addSessionActivity('Sale Completed', `Order #${orderId}`, 'Sales', 'success');
    addHardwareLog('Order Saved', 'Cash Drawer', 'success');
    setLastHardwareAction(prev => ({ ...prev, checkout: formatTime(new Date()) }));
    void Promise.resolve().then(() => fetchInitialData(true, true, {
      resources: [DB_SCHEMA.PRODUCTS.table, DB_SCHEMA.INVENTORY_LOGS.table]
    })).catch(() => toast.error('Sale saved. Refresh inventory before the next sale.'));
    await loadPersistedInvoice(orderId);
  }, [currentUser,addSessionActivity,addHardwareLog,setLastHardwareAction,fetchInitialData,loadPersistedInvoice]);
  const checkPreviousBill=useCallback(async (abandon=false)=>{
    if(recoveryRef.current||checkoutInFlightRef.current||!pendingCheckout?.key)return;
    if(abandon&&!window.confirm('Confirm external cash/card/UPI payment was not received or has been independently resolved. This closes only an unsaved request, not a saved sale.'))return;
    recoveryRef.current=true;setRecoveryBusy(true);
    try{
      const result=await reconcileCheckout((...args)=>supabase.rpc(...args),currentUser,pendingCheckout.key,abandon);
      if(result.status==='saved'){
        checkoutInFlightRef.current=true;
        await completeSavedCheckout(result.orderId,pendingCheckout.key);
      }else if(result.status==='abandoned'){
        clearConfirmedCheckout(currentUser,pendingCheckout.key);setRecoveryTick(n=>n+1);setRecoveryMessage('Request closed by the backend. Review payment before starting a new bill.');
      }else setRecoveryMessage(result.status==='unknown'?'No saved receipt is confirmed yet. Do not take payment again. Retry the unchanged bill or close the unsaved request after checking payment.':'Could not verify bill status. Check the connection and try again.');
    }catch(error){setRecoveryMessage(error.message);}
    finally{recoveryRef.current=false;setRecoveryBusy(false);}
  },[pendingCheckout,currentUser,completeSavedCheckout]);

  const handleCheckout = useCallback(async (pMethod) => {
    if (!touchSaleV2Enabled) return toast.error('Touch Sale billing is temporarily paused. Refresh cashier shift.');
    if (!comboReady) return toast.error('Combo pricing is unavailable. Refresh the panel before billing.');
    if (checkoutInFlightRef.current || isProcessing || recoveryRef.current) return;
    if (pendingCheckout?.legacy||pendingCheckout?.storageError) return toast.error('Resolve the previous bill before new payment.');
    if (resumingRef.current || holdResumeRequest) return toast.info('Finish restoring the held bill first.');
    if (isShiftLoading) return toast.error('Checking cashier shift status. Please try again.');
    if (readPendingShiftClose(cashierScope) !== null || shiftRequestRef.current) {
      setShowShiftPanel(true);
      return toast.error('Confirm the pending shift entry before taking payment.');
    }
    if (shiftError) return toast.error(`Cashier shift unavailable: ${shiftError}`);
    if (!cashierShift) {
      setShowShiftPanel(true);
      return toast.error('Open a cashier shift before completing a sale.');
    }
    if (cart.length === 0) return toast.error("Cart is empty!");
    if (billingError || taxError) return toast.error(billingMessage(billingError, taxError));
    if (promotionResult.couponError) return toast.error(promotionResult.couponError);
    if (isLocalPosTestMode) {
      toast.error('Local POS Test Mode - Live checkout is disabled.');
      return;
    }
    const creditAmount=Number(paymentAmounts.ReturnCredit || 0);
    const onAccount=Number(paymentAmounts.Credit || 0)>0;
    if(onAccount && (!selectedUser?.id || Number(paymentAmounts.Credit)>Number(finalTotal)))
      return toast.error('Select the customer and reselect udhaar for the current bill.');
    if (creditAmount>0 && (!returnCredit || String(returnCredit.customer)!==String(selectedUser?.id) || creditAmount>returnCredit.balance)) {
      return toast.error('Verify return credit for the selected customer before taking payment.');
    }
    const selectedPaymentMethod = onAccount ? 'credit' : creditAmount>0
      ? getPaymentMethod({...paymentAmounts,Cash:Math.max(0,Number(paymentAmounts.Cash||0)-changeReturn)})
      : pMethod || getPaymentMethod(paymentAmounts);
    if (!isPaymentValid) {
      const messages = {
        INVALID_PAYMENT_TOTAL: 'The payable total is invalid.',
        INVALID_PAYMENT_AMOUNT: 'Enter non-negative amounts with up to two decimal places.',
        INVALID_PAYMENT_METHOD: 'This payment method is not supported.',
        NON_CASH_PAYMENT_EXCEEDS_TOTAL: 'UPI and card amounts cannot exceed the payable total.',
        INSUFFICIENT_PAYMENT: `Insufficient payment: ₹${remainingAmount.toFixed(2)} remaining`
      };
      setPaymentError(messages[paymentValidationError] || 'Payment details are invalid.');
      return;
    }
    setPaymentError('');
    let savedOrderId = null;
    try {
      await runPOSCheckoutOnce(checkoutInFlightRef, async (confirm) => {
        setIsProcessing(true);
        setCheckoutStep('processing');
        const checkoutPayload = buildAtomicCheckoutPayload({
          cart,
          selectedUser,
          customerInfo,
          subtotal: subTotal,
          totalAmount: finalTotal,
          discount: totalDiscount,
          deliveryCharge: deliveryChargeAmount,
          deliveryChargePercent,
          paymentMethod: selectedPaymentMethod,
          paidAmount: paidTotal,
          paymentAmounts,
          paymentReferences,
          returnCreditCode:returnCredit?.code,
          totalGst: totalGst,
          roundOff: roundOff,
          transactionId: null,
          tenantId: currentUser?.tenant_id,
          companyCode: currentUser?.company_code,
          cashierAdminUserId: currentUser?.id,
          promotion: activePromotion,
          couponCode,
          manualDiscountType: billDiscount > 0 ? 'percentage' : flatDiscount > 0 ? 'flat' : null,
          manualDiscountValue: billDiscount > 0 ? billDiscount : flatDiscount,
          pointsDiscount: pointsDiscountVal,
          taxBreakdown,
          discountOverrideApprovalId
        });
        if (inventoryError || loading || cart.some(line => {
          const product = products.find(p => String(p.id) === String(line.id));
          return !product || product.is_active === false || product.is_deleted === true ||
            (!allowNegativeStock && (product.stock ?? product.opstock) != null && line.quantity > Number(product.stock ?? product.opstock));
        })) throw new Error('Refresh inventory and check that all items are active before payment.');
        const journal = await reserveCheckoutAttempt(currentUser,checkoutPayload);
        setRecoveryTick(n=>n+1);
        if(journal.changed) throw new Error('The bill has changed. Check the original request before continuing.');
        let orderId;
        if(journal.retry){
          const previous=await reconcileCheckout((...args)=>supabase.rpc(...args),currentUser,journal.key);
          if(previous.status==='saved')orderId=previous.orderId;
          else if(previous.status!=='unknown')throw new Error('Check the previous bill before resubmitting.');
        }
        if(!orderId){
          const partial=onAccount && Number(paymentAmounts.Credit)<Number(finalTotal);
          const hasDigital=Number(paymentAmounts.UPI||0)>0 || Number(paymentAmounts.Card||0)>0;
          const rpc=hasDigital?'pos_checkout_with_references_once':partial?'pos_credit_partial_checkout_once':onAccount?'pos_credit_checkout_once':'pos_checkout_once';
          const {data,error}=await supabase.rpc(rpc,{p_payload:{...checkoutPayload,transaction_id:journal.key}});
          if(error)throw error;
          orderId=Number(data);
        }
        if (!Number.isSafeInteger(orderId) || orderId <= 0) {
          throw new Error('Checkout returned an invalid order reference. Verify the sale in Orders before retrying.');
        }
        savedOrderId = orderId;
        confirm();
        await completeSavedCheckout(orderId,journal.key);
      });
    } catch (error) {
      setIsProcessing(false);
      if (savedOrderId) {
        toast.error(`Order #${savedOrderId} was saved. Check Orders before printing again.`);
        return;
      }
      setRecoveryTick(n=>n+1);
      setRecoveryMessage(error.message);
      toast.error(error.message);
      setCheckoutStep('idle');
    }
  }, [cashierScope,comboReady,changeReturn,returnCredit,allowNegativeStock, touchSaleV2Enabled,pendingCheckout,holdResumeRequest, products, inventoryError, loading, cart, customerInfo, isProcessing, isShiftLoading, shiftError, cashierShift, setShowShiftPanel, taxError, billingError, promotionResult.couponError, isPaymentValid, paymentValidationError, remainingAmount, selectedUser, subTotal, finalTotal, totalDiscount, deliveryChargeAmount, deliveryChargePercent, paidTotal, paymentAmounts, paymentReferences, totalGst, roundOff, currentUser, activePromotion, couponCode, billDiscount, flatDiscount, pointsDiscountVal, taxBreakdown, discountOverrideApprovalId, completeSavedCheckout]);

  const handleCompletePayment = useCallback(() => handleCheckout(getPaymentMethod(paymentAmounts)), [handleCheckout, paymentAmounts]);

  // --- Additional UI Logic (MOVE UP EARLIER TO AVOID REFERENCE ERROR) ---
  const productLookups = useMemo(() => ({ categories, brands }), [categories, brands]);
  const searchResults = useMemo(
    () => filterProductsBySearch(products, searchTerm, productLookups),
    [searchTerm, products, productLookups]
  );
  const filteredProducts = useMemo(
    () => filterProducts(products, { searchTerm, activeCategory, posFilter }, productLookups),
    [products, searchTerm, activeCategory, posFilter, productLookups]
  );

  const handleProductSelect = useCallback((product) => {
    handleAddToCart(product);
    setSearchTerm('');
    setShowSearchDropdown(false);
    setSelectedIndex(-1);
    setTimeout(() => searchInputRef.current?.focus(), 50);
  }, [handleAddToCart]);

  const handleSearchKeyDown = useCallback((e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation();
      setSelectedIndex(prev => (prev < searchResults.length - 1 ? prev + 1 : prev));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      setSelectedIndex(prev => (prev > 0 ? prev - 1 : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      if (selectedIndex >= 0 && searchResults[selectedIndex]) handleProductSelect(searchResults[selectedIndex]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setShowSearchDropdown(false);
      setSearchTerm('');
      barcodeInputRef.current?.focus();
    }
  }, [searchResults, selectedIndex, handleProductSelect, barcodeInputRef]);

  const openKeypad = useCallback((title, value, onConfirm) => {
    if (!isTouchMode) return;
    setKeypadContext({ title, value, onConfirm });
    setShowKeypad(true);
  }, [isTouchMode]);

  const canReviewHandoff=wantsHandoffReview && !pendingCheckout && !recoveryBusy && !isProcessing &&
    !showPaymentModal && !showReceiptDialog && !holdResumeRequest && !showHoldQueue &&
    !showOverride && !showDiscountPanel && !showVoidDialog && !showShiftPanel && !showTimeline && !showHardwareDashboard && !showKeypad;
  const reviewList = useCallback(()=>inspectSelfCheckout(counterCart,currentUser,products,appConfigRows,
    inventoryError || (loading?'Inventory is still loading.':'')),[counterCart,currentUser,products,appConfigRows,inventoryError,loading]);
  const handoffLatest=useRef(null);
  useLayoutEffect(()=>{handoffLatest.current={request:counterCart,readIncoming:reviewList};},[counterCart,reviewList]);
  const finishHandoff=async (choice)=>{
    if(!canReviewHandoff || handoffInFlight.current)return;
    if(choice!=='hold' && pendingHoldRef.current){
      setHandoffError('A hold is awaiting confirmation. Retry Hold before replacing this bill.');
      return;
    }
    handoffInFlight.current=true;
    setHandoffBusy(true);setHandoffError('');
    try {
      const result=await switchSelfCheckout(choice,{
        hasCurrent:cart.length>0,
        canChange:()=>{
          if(!mounted.current || checkoutInFlightRef.current || recoveryRef.current || handoffLatest.current?.request!==counterCart)return false;
          try{return !getPendingCheckout(currentUser);}catch{return false;}
        },
        readIncoming:()=>handoffLatest.current.readIncoming(),
        holdCurrent:()=>handleHoldBill({focusAfter:false}),
        replace:rows=>{
          clearCart();
          setCart(rows);
          setCounterCart?.(previous=>previous===counterCart?null:previous);
          toast.info('Self-checkout items loaded. Verify prices before taking payment.');
        }
      });
      if(result.error)setHandoffError(result.held?'Current bill is safely held. '+result.error:result.error);
    }catch {
      setHandoffError('Could not confirm the handoff. Check the current bill before trying again.');
    }finally {
      handoffInFlight.current=false;setHandoffBusy(false);
    }
  };
  const keepCurrentBill=()=>{
    if(handoffInFlight.current)return;
    setDismissedHandoff(counterCart);
    setHandoffError('');
  };

  useUnfocusedScanner({
    barcodeMap, submitBarcode,
    blocked: Boolean(isProcessing || pendingCheckout || canReviewHandoff || holdResumeRequest || showHoldQueue ||
      showPaymentModal || showReceiptDialog || showOverride || showDiscountPanel ||
      showVoidDialog || showShiftPanel || showTimeline || showHardwareDashboard || showKeypad)
  });

  // --- Keyboard Engine ---
  const keyboardWorkflow = useKeyboardWorkflow({
    checkoutStep, isProcessing, showReceiptDialog, showVoidDialog, showShiftPanel, showDiscountPanel,
    showTimeline, showHardwareDashboard, showPaymentModal, showHoldQueue, showOverride, showSearchDropdown, showCustDropdown,
    holdResumeBlocked: Boolean(holdResumeRequest||pendingCheckout||canReviewHandoff),
    cart, selectedCartId, setSelectedCartId, finalTotal, heldBills, filteredHeldBills, selectedHoldIdx, setSelectedHoldIdx,
    billDiscount, flatDiscount, discountInput, setDiscountInput, setPaymentAmounts, setPaymentError,
    setShowPaymentModal, setShowHoldQueue, setShowShiftPanel, setShowDiscountPanel, setShowTimeline, setShowHardwareDashboard,
    setShowOverride, setShowVoidDialog, handleHoldBill, resumeHoldBill: handleResumeHoldBill, handleCheckout,
    closeReceiptDialog, confirmVoidSale: handleConfirmVoidSale, handleDiscountChangeAttempt, handleClearCartAttempt, handleCompletePayment,
    removeFromCart, updateQty, applyLastQty, focusBillGrid, searchInputRef, custSearchRef, barcodeInputRef
  });
  const { handleGlobalKey } = keyboardWorkflow;

  useEffect(() => { setSelectedIndex(searchResults.length > 0 ? 0 : -1); }, [searchResults]);
  useEffect(() => { if (showPaymentModal) setTimeout(() => cashInputRef.current?.focus(), 100); else if (!showHoldQueue && !showReceiptDialog) barcodeInputRef.current?.focus(); }, [showPaymentModal, showHoldQueue, showReceiptDialog, barcodeInputRef]);
  useEffect(() => { if (!showOverride && lastFocusedElement.current) lastFocusedElement.current.focus(); }, [showOverride]);

  const exitLocked = Boolean(pendingCheckout || isProcessing || canReviewHandoff || holdResumeRequest || showPaymentModal || showReceiptDialog);
  const contextValue = useMemo(() => ({
    // Basic Data
    products, categories, brands, subcategories, units, uploadImage, canCreateItem, canOpenItemMaster, appConfig, appConfigRows, offers, coupons, orders, orderItems, fetchInitialData, setActiveTab,
    posLayoutSettings, savePOSLayoutSettings,
    inventoryLoading: loading, inventoryError, allowNegativeStock, canOpenReports, canOpenOrders, onExitCounter, exitLocked, orderSyncError,
    gstPricingMode, posSellerGstin, taxError, billingError, couponError: promotionResult.couponError, currentUser,
    cashierShift, pendingShiftClose, isShiftLoading, isShiftProcessing, shiftError,
    shiftActionError: shiftActionError?.scope === cashierScope ? shiftActionError.message : '',
    openCashierShift, recordCashierMovement, closeCashierShift, refreshCashierShift,

    // States
    cart, setCart, customerInfo, setCustomerInfo, searchTerm, setSearchTerm,
    activeCategory, setActiveCategory, billDiscount, setBillDiscount,
    deliveryChargePercent, setDeliveryChargePercent, flatDiscount, setFlatDiscount,
    couponCode, setCouponCode, activePromotion, promotionDiscount, handleApplyCoupon,
    selectedProduct, setSelectedProduct, showSearchDropdown, setShowSearchDropdown,
    selectedIndex, setSelectedIndex, selectedCartId, setSelectedCartId,
    lastAddedId, setLastAddedId,
    returnCredit, setReturnCredit, paymentAmounts, setPaymentAmounts, paymentReferences,setPaymentReferences,paymentError, setPaymentError,
    checkoutStep, setCheckoutStep, showReceiptDialog, setShowReceiptDialog,
    printStatus, setPrintStatus, showVoidDialog, setShowVoidDialog,
    voidForm, setVoidForm, isVoiding, setIsVoiding,
    showDiscountPanel, setShowDiscountPanel, discountInput, setDiscountInput,
    isTouchMode, setIsTouchMode, showKeypad, setShowKeypad,
    keypadContext, setKeypadContext, showOverride, setShowOverride,
    overrideAction, setOverrideAction, overrideData, setOverrideData,
    isApproving, setIsApproving, lastOrderData, setLastOrderData,
    lastSavedOrderId, invoiceLoading, invoiceError, retryInvoiceLoad: loadPersistedInvoice,
    posFilter, setPosFilter, showScanner, setShowScanner,
    isSplitPayment, setIsSplitPayment, showPaymentModal, setShowPaymentModal,
    isProcessing, setIsProcessing,

    // Refs
    cartContainerRef, searchInputRef, cashInputRef, custSearchRef, barcodeInputRef,

    // Calculated Values
    subTotal, totalGst, discountAmount, deliveryChargeAmount, flatDiscountVal,
    pointsDiscountVal, totalDiscount, manualDiscount, finalTotal, roundOff,
    savingAmount, newNetTotal, paidTotal, changeReturn, remainingToPay,
    taxBreakdown,
    remainingAmount, isPaymentValid, paymentValidationError, cartSummary, searchResults, filteredProducts,

    // Engine State
    sessionStartTime, sessionActivities, sessionOrders, showShiftPanel, sessionMetrics,
    showTimeline, timelineFilter, timelineSearch, showHardwareDashboard, hardwareLogs,
    lastHardwareAction, scanStatus, custSearch, showCustDropdown, selectedCustIdx,
    selectedUser, customerHistory, customerLoyalty, applyRewardBalance, customerDataLoading, customerDataError,
    redeemPoints, filteredUsers,
    customerStats, heldBills, showHoldQueue, holdSearch, holdSort, selectedHoldIdx,
    heldBillsLoading, heldBillsError, refreshHeldBills,
    holdResumeRequest, holdResumeBusy, confirmHoldResume, cancelHoldResume,
    holdSuccessMsg, filteredHeldBills, shiftStats, filteredTimeline, timelineStats,

    // Handlers
    clearCart, addToCart: handleAddToCart, removeFromCart, updateQty, changeQty, applyLastQty,
    handleHoldBill, resumeHoldBill: handleResumeHoldBill, deleteHeldBill,
    handleOverrideApprove, handlePriceChangeAttempt, handleDiscountChangeAttempt,
    handleClearCartAttempt, confirmVoidSale: handleConfirmVoidSale, handlePrintAgain, closeReceiptDialog,
    handleCheckout, handleCompletePayment, handleProductSelect, handleSearchKeyDown,
    openKeypad, handleGlobalKey, handleBarcodeScan, triggerScanFeedback,
    setCustSearch, setShowCustDropdown, setSelectedCustIdx, setSelectedUser,
    setRedeemPoints, selectCustomer, handleCustSearchKeyDown, setHoldSearch,
    setHoldSort, setSelectedHoldIdx, setShowHoldQueue, setShowShiftPanel,
    setTimelineFilter, setTimelineSearch, setShowTimeline, setShowHardwareDashboard,
    setSessionActivitiesCount, addSessionActivity, addHardwareLog,

    // Diagnostics
    renderCount: renderCount.current,
    uptime: Math.floor((Date.now() - mountTime.current) / 1000)
  }), [
    products, categories, brands, subcategories, units, uploadImage, canCreateItem, canOpenItemMaster, appConfig, appConfigRows, offers, coupons, orders, orderItems, fetchInitialData, setActiveTab, loading, inventoryError, allowNegativeStock, canOpenReports, canOpenOrders, onExitCounter, exitLocked, orderSyncError,
    posLayoutSettings, savePOSLayoutSettings,
    gstPricingMode, posSellerGstin, taxError, billingError, promotionResult.couponError, currentUser,
    cashierShift, pendingShiftClose, isShiftLoading, isShiftProcessing, shiftError, shiftActionError, cashierScope,
    openCashierShift, recordCashierMovement, closeCashierShift, refreshCashierShift,
    couponCode, activePromotion, promotionDiscount, handleApplyCoupon,
    cart, customerInfo, searchTerm, activeCategory, billDiscount,
    deliveryChargePercent, flatDiscount, selectedProduct, showSearchDropdown,
    selectedIndex, selectedCartId, lastAddedId,
    returnCredit, paymentAmounts,paymentReferences, paymentError, paymentValidationError, checkoutStep, showReceiptDialog,
    printStatus, showVoidDialog, voidForm, isVoiding,
    showDiscountPanel, discountInput, isTouchMode, showKeypad,
    keypadContext, showOverride, overrideAction, overrideData,
    isApproving, lastOrderData, lastSavedOrderId, invoiceLoading, invoiceError,
    loadPersistedInvoice, posFilter, showScanner,
    isSplitPayment, showPaymentModal, isProcessing,
    subTotal, totalGst, discountAmount, deliveryChargeAmount, flatDiscountVal,
    pointsDiscountVal, totalDiscount, manualDiscount, finalTotal, roundOff,
    savingAmount, newNetTotal, paidTotal, changeReturn, remainingToPay,
    remainingAmount, isPaymentValid, cartSummary, searchResults, filteredProducts, taxBreakdown,
    sessionStartTime, sessionActivities, sessionOrders, showShiftPanel, sessionMetrics,
    showTimeline, timelineFilter, timelineSearch, showHardwareDashboard, hardwareLogs,
    lastHardwareAction, scanStatus, custSearch, showCustDropdown, selectedCustIdx,
    selectedUser, customerHistory, customerLoyalty, applyRewardBalance, customerDataLoading, customerDataError,
    redeemPoints, filteredUsers,
    customerStats, heldBills, showHoldQueue, holdSearch, holdSort, selectedHoldIdx,
    heldBillsLoading, heldBillsError, refreshHeldBills,
    holdResumeRequest, holdResumeBusy, confirmHoldResume, cancelHoldResume,
    holdSuccessMsg, filteredHeldBills, shiftStats, filteredTimeline, timelineStats,
    clearCart, handleAddToCart, removeFromCart, updateQty, changeQty, applyLastQty,
    handleHoldBill, handleResumeHoldBill, deleteHeldBill,
    handleOverrideApprove, handlePriceChangeAttempt, handleDiscountChangeAttempt,
    handleClearCartAttempt, handleConfirmVoidSale, handlePrintAgain, closeReceiptDialog,
    handleCheckout, handleCompletePayment, handleProductSelect, handleSearchKeyDown,
    openKeypad, handleGlobalKey, handleBarcodeScan, triggerScanFeedback,
    setCustSearch, setShowCustDropdown, setSelectedCustIdx, setSelectedUser,
    setRedeemPoints, selectCustomer, handleCustSearchKeyDown, setHoldSearch,
    setHoldSort, setSelectedHoldIdx, setShowHoldQueue, setShowShiftPanel,
    setTimelineFilter, setTimelineSearch, setShowTimeline, setShowHardwareDashboard,
    setSessionActivitiesCount, addSessionActivity, addHardwareLog,
  ]);

  return (
    <PaymentProvider>
      <POSProvider value={contextValue}>
        {isLocalPosTestMode && (
          <div className="fixed top-2 left-1/2 z-50 -translate-x-1/2 rounded-lg bg-amber-100 px-4 py-2 text-xs font-bold text-amber-900 shadow-lg">
            LOCAL POS TEST MODE - LIVE CHECKOUT DISABLED
          </div>
        )}
        <div inert={pendingCheckout&&!isProcessing&&!showReceiptDialog?'':undefined}><POSLayout counterNavigationRef={counterNavigationRef} />
        </div>
        {waitingHandoff && !wantsHandoffReview && !exitLocked && <button type="button"
          onClick={()=>setDismissedHandoff(null)} className="fixed bottom-10 right-4 z-[120] rounded-lg border border-blue-200 bg-blue-900 px-4 py-3 font-bold text-white shadow">
          Review waiting Self Checkout items
        </button>}
        {canReviewHandoff&&<CounterDialog title="Review Self Checkout handoff" onClose={keepCurrentBill}>
          <div className="space-y-3 p-5">
            <p>{counterCart.lines.length} unpaid item line(s) are waiting from Self Checkout. No payment is taken by loading them.</p>
            {cart.length>0&&<p className="font-semibold">Your current bill has {cart.length} item line(s). Choose what to do before loading the new list.</p>}
            {handoffError&&<p role="alert" className="rounded bg-red-50 p-2 text-red-900">{handoffError}</p>}
            <button type="button" disabled={handoffBusy} onClick={keepCurrentBill} className="w-full rounded border px-3 py-2 font-bold">
              {cart.length?'Keep current bill':'Not now'}
            </button>
            {cart.length>0 ? <>
              <button type="button" disabled={handoffBusy} onClick={()=>void finishHandoff('hold')} className="w-full rounded bg-blue-800 px-3 py-2 font-bold text-white disabled:opacity-50">
                {handoffBusy?'Checking…':'Hold current bill and load'}
              </button>
              <button type="button" disabled={handoffBusy || Boolean(pendingHoldRef.current)} onClick={()=>void finishHandoff('replace')} className="w-full rounded border border-red-300 px-3 py-2 font-bold text-red-900 disabled:opacity-50">
                Discard current bill and replace
              </button>
              <p className="text-xs text-slate-600">Hold saves items, customer and pricing details. Recheck payment, credit and any manager approval when resuming.</p>
            </> : <button type="button" disabled={handoffBusy} onClick={()=>void finishHandoff('load')} className="w-full rounded bg-blue-800 px-3 py-2 font-bold text-white disabled:opacity-50">
                Load Self Checkout items
              </button>}
          </div>
        </CounterDialog>}
        {!isProcessing&&!showReceiptDialog&&<CheckoutRecoveryDialog pending={pendingCheckout} busy={recoveryBusy} message={recoveryMessage} canRetry={cart.length>0&&isPaymentValid&&Boolean(cashierShift)&&!isShiftLoading&&!shiftError} onCheck={()=>checkPreviousBill(false)} onRetry={handleCompletePayment} onAbandon={()=>checkPreviousBill(true)}/>}

        {/* Global POS Dialogs */}
        <div inert={pendingCheckout&&!isProcessing&&!showReceiptDialog?'':undefined}><Suspense fallback={null}>
          <ReceiptDialog />
          <HoldQueueDialog />
          <PaymentDialog />
          <ManagerOverrideDialog />
          <DiscountDialog />
          <VoidDialog />
          <ShiftDashboard key={cashierScope} />
          <AuditTimeline />
          <HardwareDashboard />
        </Suspense></div>
      </POSProvider>
    </PaymentProvider>
  );
}

export default function POSView(props) {
  const location = useLocation();
  const navigate = useNavigate();
  const [counterClosed, setCounterClosed] = useState(false);
  const onExitCounter = () => {
    if (props.isAllowed?.('Dashboard') && isCounterHome(location.search)) {
      navigate(counterWorkspacePath(location.pathname, 'dashboard') + COUNTER_HOME_QUERY, { replace: true });
    } else if (props.isAllowed?.('Dashboard')) props.setActiveTab?.('Dashboard');
    else setCounterClosed(true);
  };
  if (counterClosed) return (
    <main className="fixed inset-0 z-[110] grid place-items-center bg-slate-100 p-4">
      <section className="w-full max-w-md rounded-2xl border bg-white p-8 text-center shadow-sm">
        <p className="text-xs font-black uppercase tracking-wider text-blue-700">NM Mart</p>
        <h1 className="mt-2 text-2xl font-black text-blue-950">Touch Sale closed</h1>
        <p className="my-4 text-sm text-slate-600">Your sign-in and cashier shift are unchanged.</p>
        <button type="button" onClick={() => setCounterClosed(false)} className="min-h-12 rounded-lg bg-blue-800 px-6 font-bold text-white">Open Touch Sale</button>
      </section>
    </main>
  );
  return (
    <POSErrorBoundary>
      <POSViewContent {...props} onExitCounter={onExitCounter} />
    </POSErrorBoundary>
  );
}
