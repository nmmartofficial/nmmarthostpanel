import AdminBell from './pages/AdminBell';
import React, { useState, useEffect, useMemo, useRef, useCallback, memo, lazy, Suspense } from 'react';
import { 
  Package, Layers, Grid, List, Tag, Building2, 
  Users, Image as ImageIcon, CreditCard, 
  Search, Plus, Edit2, Trash2, 
  Save, X, ChevronDown, Menu, ShieldCheck,
  LayoutDashboard, LogOut, Home, ShoppingCart, 
  Wallet, Eye, EyeOff, FileText, Settings, 
  Bell, User, Download, Zap, CheckCircle2,
  ArrowUp, ArrowDown, DollarSign, Clock,
  PlusCircle, RefreshCw, Database, Printer, 
  Trash, Activity, Lock, History, GitBranch,
  Calculator, PieChart, BarChart3, Receipt,
  Box, MapPin, Truck, XCircle, MessageCircle, Book,
  Monitor, Maximize2, Minimize2, ChevronRight, Circle, FileJson,
  Upload, ExternalLink, ShoppingBag, IndianRupee, Flag, Mail,
  Repeat, Wrench, ArrowLeftRight, Key, QrCode,
  Pause, Bluetooth, Star, LayoutGrid, TrendingUp, TrendingDown, AlertTriangle, Sun, Moon, Bot, MessageSquare, Calendar, Gift, Palette, Sparkles, PartyPopper, Layout, Trophy, Coins, Award, Phone, Smartphone, AlertCircle, Loader2, CheckCircle, Hash
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { useLocation, useNavigate } from 'react-router-dom';
import { failedInputs, refreshStatus } from './utils/reportStatus';
import { storeZone } from './utils/reporting';
import { mayOpenTab } from './utils/workspaceAccess';
import { getTabIdFromRouteSegment, getTabRouteSegment } from './utils/tabRoutes';
import { dbSync } from './dbSync';
import { canReadProductCosts, withoutProductCosts } from './utils/productCostPrivacy';
import { DB_SCHEMA, roleForAdmin } from './dbSchema';
import { handleERPAction, ERP_MODULES, ACTION_TYPES, parseERPCSV, exportToExcel } from './erpController';
import { supabase, isSupabaseMock } from './supabase';
import { toast } from 'sonner';
import {
  sanitizeHTML, sanitizeText, validatePIN, validateEmail,
  validatePhone, validatePositiveNumber, sanitizeFormData,
  secureStorage, isSecureConnection, forceHTTPS,
  LoginRateLimiter, validateProduct, preventClickjacking,
  safeJsonParse
} from './utils/security';
import { processImageForUpload } from './utils/imageHandler';
import { loadSupabaseTables } from './utils/supabaseDataLoader';
import { shouldLoadInitialDataForScope, shouldSkipGlobalFetch } from './utils/fetchControl';
import { isLocalPosReadOnlyMode, isLocalPosTestMode } from './utils/localPosTestMode';
import {
  loadStoreDisplaySelection,
  saveStoreDisplaySelection
} from './utils/storeDisplayConfig';
import { buildThemeDraftChanges } from './utils/nmSahayak';
import {
  applyInventoryRealtimeChange,
  fetchAndReconcileInventoryRows,
  reconcileInventoryRows
} from './utils/inventorySync';
import {
  readProductSnapshot,
  syncProductSnapshot,
  writeProductDelta
} from './utils/productDeltaCache';
import { smartSync } from './utils/smartSync';
import { createSmartSyncSubscriptionManager, resolveSmartSyncScope } from './utils/smartSyncScope';
import {
  buildNewOrderNotificationOptions,
  claimNewOrderNotificationSound,
  isAuthorizedPushRecipient,
  playNewOrderNotificationChime
} from './utils/orderPushNotifications';

import MasterListView from './components/MasterListView';
import NmSahayakPanel from './components/NmSahayakPanel';
import WalletMasterView from './pages/WalletMasterView';
import { ModuleLoadingFallback, PaginationFooter, NavDropdown } from './components/appShell';
import { cn, generateUUID } from './utils/helpers';

const DEFAULT_NAVIGATION_CONFIG = {
  master: ['Products', 'Units', 'Categories', 'Subcategories', 'Brands', 'HSNMaster', 'Departments', 'Accounts', 'UserMaster', 'Banners', 'Credits', 'DeliveryBoys', 'DeliveryCustomers', 'Coupons', 'Offers', 'Pincodes', 'Addresses', 'WalletMaster', 'Suppliers'],
  inventory: ['Products', 'StockAlerts', 'StockReduction', 'PurchaseEntry', 'StockLogs', 'InventoryReconciliation'],
  reports: ['TouchSaleReports', 'CustomerAnalytics', 'LoyaltyManagement', 'ProfitLoss', 'Expenses'],
  views: ['Orders', 'POS', 'SelfCheckout', 'DigitalBills', 'Notifications'],
  tools: ['AppConfig', 'DigitalBills', 'StoreItemDisplay', 'StoreSubCatDisplay', 'StoreMainCatDisplay', 'TestBluetooth', 'AI', 'CompanyManagement', 'GSTCalculator']
};

const DEFAULT_APP_CONFIG = {};
const INACTIVITY_TIMEOUT_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_WARNING_MS = 60 * 1000;
const MAX_TIMEOUT_MS = 2_147_483_647;

const scheduleLongTimeout = (timeoutRef, delayMs, callback) => {
  const deadline = Date.now() + delayMs;
  const scheduleNext = () => {
    const remainingMs = deadline - Date.now();
    timeoutRef.current = window.setTimeout(
      remainingMs <= 0 ? callback : scheduleNext,
      Math.min(Math.max(remainingMs, 0), MAX_TIMEOUT_MS)
    );
  };
  scheduleNext();
};

const normalizeAppConfigRows = (rows) => {
  const settings = Object.fromEntries((Array.isArray(rows) ? rows : [])
    .filter((row) => row?.key)
    .map((row) => [row.key, row.value]));
  return Object.keys(settings).length > 0 ? settings : DEFAULT_APP_CONFIG;
};

const fetchTenantAppConfig = async (currentUser) => {
  if (!currentUser?.tenant_id || !currentUser?.company_code) {
    throw new Error('Company and tenant context are required to load configuration.');
  }
  let request = supabase.from(DB_SCHEMA.APP_CONFIG.table)
    .select('id,tenant_id,company_code,key,value,value_type,group_name,description,is_active,created_at,updated_at')
    .eq('tenant_id', currentUser.tenant_id)
    .eq('company_code', currentUser.company_code);
  ['%secret%', '%token%', '%api%key%', '%password%', '%pin%', '%private%key%'].forEach((pattern) => {
    request = request.not('key', 'ilike', pattern);
  });
  const { data, error } = await request;
  if (error) throw error;
  return data || [];
};

// Tables in the store's supabase_realtime publication. Other resources use refresh on focus and polling.
const REALTIME_TABLES = new Set(['products','categories','subcategories','brands','orders','wallet_master','coupons','banners','notifications']);
const GLOBAL_SYNC_RESOURCES = [
  DB_SCHEMA.PRODUCTS.table,
  DB_SCHEMA.ORDERS.table,
  DB_SCHEMA.USERS.table
];

const PAGE_SYNC_RESOURCES = {
  Dashboard: [DB_SCHEMA.PRODUCTS.table, DB_SCHEMA.CATEGORIES.table, DB_SCHEMA.WALLET_MASTER.table, DB_SCHEMA.ORDER_ITEMS.table],
  Products: [DB_SCHEMA.PRODUCTS.table, DB_SCHEMA.CATEGORIES.table, DB_SCHEMA.SUBCATEGORIES.table, DB_SCHEMA.BRANDS.table],
  Orders: [DB_SCHEMA.ORDERS.table, DB_SCHEMA.ORDER_ITEMS.table, DB_SCHEMA.PAYMENT_TRANSACTIONS.table, DB_SCHEMA.USERS.table, DB_SCHEMA.WALLET_MASTER.table, DB_SCHEMA.WALLET_TRANSACTIONS.table],
  POS: [DB_SCHEMA.ORDERS.table, DB_SCHEMA.ORDER_ITEMS.table, DB_SCHEMA.PAYMENT_TRANSACTIONS.table, DB_SCHEMA.PRODUCTS.table, DB_SCHEMA.USERS.table, DB_SCHEMA.WALLET_MASTER.table, DB_SCHEMA.WALLET_TRANSACTIONS.table],
  WalletMaster: [DB_SCHEMA.USERS.table, DB_SCHEMA.CUSTOMER_AUTH_LINKS.table, DB_SCHEMA.WALLET_MASTER.table, DB_SCHEMA.WALLET_TRANSACTIONS.table, DB_SCHEMA.ORDERS.table, DB_SCHEMA.ORDER_ITEMS.table, DB_SCHEMA.PAYMENT_TRANSACTIONS.table],
  UserMaster: [DB_SCHEMA.USERS.table, DB_SCHEMA.CUSTOMER_AUTH_LINKS.table, DB_SCHEMA.ADMIN_USERS.table, DB_SCHEMA.WALLET_MASTER.table],
  Users: [DB_SCHEMA.USERS.table, DB_SCHEMA.CUSTOMER_AUTH_LINKS.table],
  AdminUsers: [DB_SCHEMA.ADMIN_USERS.table],
  Categories: [DB_SCHEMA.CATEGORIES.table, DB_SCHEMA.PRODUCTS.table],
  Subcategories: [DB_SCHEMA.SUBCATEGORIES.table, DB_SCHEMA.CATEGORIES.table, DB_SCHEMA.PRODUCTS.table],
  Brands: [DB_SCHEMA.BRANDS.table, DB_SCHEMA.PRODUCTS.table],
  PurchaseEntry: [DB_SCHEMA.INVENTORY_LOGS.table, DB_SCHEMA.PURCHASES.table, DB_SCHEMA.PURCHASE_ITEMS.table, DB_SCHEMA.PRODUCTS.table, DB_SCHEMA.ACCOUNTS.table],
  Purchase: [DB_SCHEMA.PURCHASES.table, DB_SCHEMA.PURCHASE_ITEMS.table, DB_SCHEMA.ACCOUNTS.table],
  Suppliers: [DB_SCHEMA.PURCHASES.table, DB_SCHEMA.ACCOUNTS.table],
  StockAlerts: [DB_SCHEMA.STOCK_ALERTS.table, DB_SCHEMA.PRODUCTS.table],
  StockReduction: [DB_SCHEMA.PRODUCTS.table, DB_SCHEMA.INVENTORY_LOGS.table, DB_SCHEMA.STOCK_ALERTS.table],
  StockLogs: [DB_SCHEMA.INVENTORY_LOGS.table, DB_SCHEMA.PRODUCTS.table],
  InventoryReconciliation: [DB_SCHEMA.INVENTORY_LOGS.table, DB_SCHEMA.PRODUCTS.table, DB_SCHEMA.STOCK_ALERTS.table],
  Expenses: [DB_SCHEMA.EXPENSES.table, DB_SCHEMA.EXPENSE_CATEGORIES.table],
  LoyaltyManagement: [DB_SCHEMA.LOYALTY_POINTS.table, DB_SCHEMA.LOYALTY_TRANSACTIONS.table, DB_SCHEMA.LOYALTY_TIERS.table, DB_SCHEMA.ORDERS.table, DB_SCHEMA.USERS.table],
  Credits: [DB_SCHEMA.CREDITS.table],
  DeliveryBoys: [DB_SCHEMA.DELIVERY_BOYS.table],
  DeliveryCustomers: [DB_SCHEMA.DELIVERY_CUSTOMERS.table],
  Pincodes: [DB_SCHEMA.PINCODES.table],
  Analytics: [DB_SCHEMA.ORDERS.table, DB_SCHEMA.ORDER_ITEMS.table, DB_SCHEMA.PRODUCTS.table, DB_SCHEMA.USERS.table],
  CustomerAnalytics: [DB_SCHEMA.ORDERS.table, DB_SCHEMA.ORDER_ITEMS.table, DB_SCHEMA.USERS.table],
  ProfitLoss: [DB_SCHEMA.ORDERS.table, DB_SCHEMA.ORDER_ITEMS.table, DB_SCHEMA.PURCHASES.table, DB_SCHEMA.EXPENSES.table],
  SelfCheckout: [DB_SCHEMA.ORDERS.table, DB_SCHEMA.ORDER_ITEMS.table, DB_SCHEMA.PRODUCTS.table],
  Transaction: [DB_SCHEMA.ORDERS.table, DB_SCHEMA.PAYMENT_TRANSACTIONS.table, DB_SCHEMA.USERS.table],
  Banners: [DB_SCHEMA.BANNERS.table],
  Coupons: [DB_SCHEMA.COUPONS.table],
  Offers: [DB_SCHEMA.OFFERS.table],
  Addresses: [DB_SCHEMA.ADDRESSES.table, DB_SCHEMA.USERS.table],
  Notifications: [DB_SCHEMA.NOTIFICATIONS.table],
  AppConfig: [DB_SCHEMA.APP_CONFIG.table, DB_SCHEMA.HOME_CONFIG.table],
  Units: [DB_SCHEMA.UNITS.table],
  Departments: [DB_SCHEMA.DEPARTMENTS.table],
  Accounts: [DB_SCHEMA.ACCOUNTS.table],
  HSNMaster: [DB_SCHEMA.HSN_MASTER.table]
};

const SYNC_DEPENDENCIES = {
  [DB_SCHEMA.PRODUCTS.table]: [DB_SCHEMA.PRODUCTS.table, DB_SCHEMA.STOCK_ALERTS.table],
  [DB_SCHEMA.CATEGORIES.table]: [DB_SCHEMA.CATEGORIES.table, DB_SCHEMA.PRODUCTS.table],
  [DB_SCHEMA.SUBCATEGORIES.table]: [DB_SCHEMA.SUBCATEGORIES.table, DB_SCHEMA.PRODUCTS.table],
  [DB_SCHEMA.BRANDS.table]: [DB_SCHEMA.BRANDS.table, DB_SCHEMA.PRODUCTS.table],
  [DB_SCHEMA.ORDERS.table]: [DB_SCHEMA.ORDERS.table, DB_SCHEMA.ORDER_ITEMS.table, DB_SCHEMA.WALLET_MASTER.table, DB_SCHEMA.WALLET_TRANSACTIONS.table],
  [DB_SCHEMA.ORDER_ITEMS.table]: [DB_SCHEMA.ORDER_ITEMS.table, DB_SCHEMA.ORDERS.table],
  [DB_SCHEMA.PAYMENT_TRANSACTIONS.table]: [DB_SCHEMA.PAYMENT_TRANSACTIONS.table, DB_SCHEMA.ORDERS.table, DB_SCHEMA.WALLET_MASTER.table, DB_SCHEMA.WALLET_TRANSACTIONS.table],
  [DB_SCHEMA.USERS.table]: [DB_SCHEMA.USERS.table, DB_SCHEMA.WALLET_MASTER.table, DB_SCHEMA.WALLET_TRANSACTIONS.table],
  [DB_SCHEMA.CUSTOMER_AUTH_LINKS.table]: [DB_SCHEMA.CUSTOMER_AUTH_LINKS.table, DB_SCHEMA.USERS.table],
  [DB_SCHEMA.WALLET_MASTER.table]: [DB_SCHEMA.WALLET_MASTER.table, DB_SCHEMA.WALLET_TRANSACTIONS.table],
  [DB_SCHEMA.WALLET_TRANSACTIONS.table]: [DB_SCHEMA.WALLET_TRANSACTIONS.table, DB_SCHEMA.WALLET_MASTER.table],
  [DB_SCHEMA.PURCHASES.table]: [DB_SCHEMA.PURCHASES.table, DB_SCHEMA.PURCHASE_ITEMS.table, DB_SCHEMA.PRODUCTS.table, DB_SCHEMA.INVENTORY_LOGS.table],
  [DB_SCHEMA.PURCHASE_ITEMS.table]: [DB_SCHEMA.PURCHASE_ITEMS.table, DB_SCHEMA.PURCHASES.table, DB_SCHEMA.PRODUCTS.table],
  [DB_SCHEMA.INVENTORY_LOGS.table]: [DB_SCHEMA.INVENTORY_LOGS.table, DB_SCHEMA.PRODUCTS.table, DB_SCHEMA.STOCK_ALERTS.table],
  [DB_SCHEMA.STOCK_ALERTS.table]: [DB_SCHEMA.STOCK_ALERTS.table, DB_SCHEMA.PRODUCTS.table],
  [DB_SCHEMA.EXPENSES.table]: [DB_SCHEMA.EXPENSES.table],
  [DB_SCHEMA.EXPENSE_CATEGORIES.table]: [DB_SCHEMA.EXPENSE_CATEGORIES.table],
  [DB_SCHEMA.LOYALTY_POINTS.table]: [DB_SCHEMA.LOYALTY_POINTS.table, DB_SCHEMA.LOYALTY_TRANSACTIONS.table],
  [DB_SCHEMA.LOYALTY_TRANSACTIONS.table]: [DB_SCHEMA.LOYALTY_TRANSACTIONS.table, DB_SCHEMA.LOYALTY_POINTS.table],
  [DB_SCHEMA.LOYALTY_TIERS.table]: [DB_SCHEMA.LOYALTY_TIERS.table],
  [DB_SCHEMA.BANNERS.table]: [DB_SCHEMA.BANNERS.table],
  [DB_SCHEMA.COUPONS.table]: [DB_SCHEMA.COUPONS.table],
  [DB_SCHEMA.OFFERS.table]: [DB_SCHEMA.OFFERS.table],
  [DB_SCHEMA.ADDRESSES.table]: [DB_SCHEMA.ADDRESSES.table],
  [DB_SCHEMA.NOTIFICATIONS.table]: [DB_SCHEMA.NOTIFICATIONS.table],
  [DB_SCHEMA.APP_CONFIG.table]: [DB_SCHEMA.APP_CONFIG.table],
  [DB_SCHEMA.HOME_CONFIG.table]: [DB_SCHEMA.HOME_CONFIG.table],
  [DB_SCHEMA.UNITS.table]: [DB_SCHEMA.UNITS.table],
  [DB_SCHEMA.DEPARTMENTS.table]: [DB_SCHEMA.DEPARTMENTS.table],
  [DB_SCHEMA.ACCOUNTS.table]: [DB_SCHEMA.ACCOUNTS.table],
  [DB_SCHEMA.ADMIN_USERS.table]: [DB_SCHEMA.ADMIN_USERS.table],
  [DB_SCHEMA.CREDITS.table]: [DB_SCHEMA.CREDITS.table],
  [DB_SCHEMA.DELIVERY_BOYS.table]: [DB_SCHEMA.DELIVERY_BOYS.table],
  [DB_SCHEMA.DELIVERY_CUSTOMERS.table]: [DB_SCHEMA.DELIVERY_CUSTOMERS.table],
  [DB_SCHEMA.PINCODES.table]: [DB_SCHEMA.PINCODES.table],
  [DB_SCHEMA.CART.table]: [DB_SCHEMA.CART.table],
  [DB_SCHEMA.WISHLIST.table]: [DB_SCHEMA.WISHLIST.table],
  [DB_SCHEMA.LOYALTY_POINTS.table]: [DB_SCHEMA.LOYALTY_POINTS.table, DB_SCHEMA.LOYALTY_TRANSACTIONS.table],
  [DB_SCHEMA.LOYALTY_TRANSACTIONS.table]: [DB_SCHEMA.LOYALTY_TRANSACTIONS.table, DB_SCHEMA.LOYALTY_POINTS.table],
  [DB_SCHEMA.LOYALTY_TIERS.table]: [DB_SCHEMA.LOYALTY_TIERS.table],
  [DB_SCHEMA.UNITS.table]: [DB_SCHEMA.UNITS.table],
  [DB_SCHEMA.DEPARTMENTS.table]: [DB_SCHEMA.DEPARTMENTS.table]
};

const ProductsView = lazy(() => import('./features/inventory/ProductsView'));
const MRPStripPrinterView = lazy(() => import('./features/inventory/MRPStripPrinterView'));
const GstPurchaseCalculatorView = lazy(() => import('./features/inventory/GstPurchaseCalculatorView'));
const OrdersView = lazy(() => import('./features/orders/OrdersView'));
const DigitalBillsView = lazy(() => import('./pages/DigitalBillsView'));
const NotificationsView = lazy(() => import('./features/admin/NotificationsView'));
const SupportTicketsView = lazy(() => import('./features/admin/SupportTicketsView'));
const AppConfigView = lazy(() => import('./features/admin/AppConfigView'));
const TouchSaleReports = lazy(() => import('./pages/TouchSaleReports'));
const AnalyticsView = lazy(() => import('./features/analytics/AnalyticsView'));
const POSView = lazy(() => import('./features/pos/POSView'));
const ProfitLossView = lazy(() => import('./features/analytics/ProfitLossView'));
const EnhancedSuppliersView = lazy(() => import('./features/inventory/EnhancedSuppliersView'));
const PurchaseEntryView = lazy(() => import('./features/inventory/PurchaseEntryView'));
const StockLogsView = lazy(() => import('./pages/Inventory/StockLogsView'));
const StockAlertsView = lazy(() => import('./pages/Inventory/StockAlertsView'));
const CustomerAnalyticsView = lazy(() => import('./pages/CustomerAnalyticsView'));
const StockReductionView = lazy(() => import('./pages/Inventory/StockReductionView'));
const InventoryReconciliationView = lazy(() => import('./pages/Inventory/InventoryReconciliationView'));
const ExpensesView = lazy(() => import('./features/analytics/ExpensesView'));
const PurchaseView = lazy(() => import('./features/inventory/PurchaseView'));
const SelfCheckoutView = lazy(() => import('./pages/SelfCheckoutView'));
const LoyaltyManagementView = lazy(() => import('./pages/LoyaltyManagementView'));
const CompanyManagement = lazy(() => import('./pages/SuperAdmin/CompanyManagement'));

import DashboardView from './features/dashboard/DashboardView';
import { useAuthContext } from './context';

// --- Global Constants ---
const BRAND_NAME = "NM MART";
const PRIMARY_COLOR = "#0062FF"; // Enterprise Blue
const SECONDARY_COLOR = "#111827"; // Dark Slate

function GuardVerificationView({ orders, appConfig, fetchInitialData }) {
  const [scanTerm, setScanTerm] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [lastVerified, setLastVerified] = useState(null);

  const handleVerify = async (e) => {
    if (e) e.preventDefault();
    if (!scanTerm) return;
    setVerifying(true);

    try {
      // Find order by ID or Number
      const order = orders.find(o => o.id === scanTerm || o.order_number === scanTerm);
      if (!order) throw new Error("Order not found!");

      if (order.order_status === 'verified') {
        alert("This order is already verified!");
        setLastVerified(order);
      } else {
        await handleERPAction(DB_SCHEMA.ORDERS.table, ACTION_TYPES.UPDATE, {
          id: order.id,
          order_status: 'verified'
        });
        alert(`Order #${order.order_number} Verified Successfully!`);
        setLastVerified({ ...order, order_status: 'verified' });
        fetchInitialData(true, true);
      }
      setScanTerm('');
    } catch (err) {
      alert(err.message);
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto space-y-6 pt-10">
      <div className="bg-white p-10 rounded-[2.5rem] border-2 border-slate-100 shadow-2xl text-center space-y-8 relative overflow-hidden">
        <div className="absolute top-0 left-0 w-full h-2 bg-blue-600" />

        <div className="w-24 h-24 bg-blue-50 text-blue-600 rounded-3xl flex items-center justify-center mx-auto shadow-inner transform rotate-12">
          <ShieldCheck size={48} className="-rotate-12" />
        </div>

        <div className="space-y-2">
          <h2 className="text-3xl font-black text-slate-800 uppercase tracking-tighter">Guard Verification</h2>
          <p className="text-slate-400 text-[10px] font-black uppercase tracking-[0.2em] leading-relaxed">
            Scan Customer's Exit Pass to verify payment
          </p>
        </div>

        <form onSubmit={handleVerify} className="relative group max-w-sm mx-auto">
          <div className="absolute inset-0 bg-blue-600/5 blur-2xl rounded-full scale-150 opacity-0 group-focus-within:opacity-100 transition-all duration-500" />
          <input
            type="text"
            placeholder="Scan / Enter Order ID"
            className="relative w-full bg-slate-50 border-2 border-slate-100 rounded-3xl px-8 py-6 text-center text-xl font-black uppercase tracking-[0.1em] focus:bg-white focus:border-blue-500 focus:ring-0 transition-all outline-none shadow-inner"
            value={scanTerm}
            onChange={(e) => setScanTerm(e.target.value)}
            autoFocus
          />
          {verifying && <RefreshCw className="absolute right-6 top-1/2 -translate-y-1/2 animate-spin text-blue-500" size={24} />}
        </form>

        <div className="pt-6 border-t border-slate-50 flex justify-center gap-4">
          <div className="flex items-center gap-2 text-xs font-black text-emerald-600 uppercase bg-emerald-50 px-4 py-2 rounded-2xl border border-emerald-100">
            <div className="w-2 h-2 bg-emerald-500 rounded-full animate-pulse" />
            Scanner Active
          </div>
        </div>
      </div>

      <AnimatePresence>
        {lastVerified && (
          <motion.div
            initial={{ opacity: 0, scale: 0.9, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9 }}
            className="bg-emerald-600 text-white p-8 rounded-[2.5rem] shadow-2xl shadow-emerald-200 flex items-center justify-between relative overflow-hidden"
          >
            <div className="absolute top-0 right-0 w-32 h-32 bg-white/5 rounded-full -mr-16 -mt-16" />
            <div className="flex items-center gap-6 relative z-10">
              <div className="bg-white/20 p-4 rounded-2xl backdrop-blur-md"><CheckCircle size={32} /></div>
              <div>
                <p className="text-[10px] font-black uppercase opacity-70 tracking-[0.2em] mb-1">Last Verified Order</p>
                <h4 className="text-xl font-black tracking-tighter leading-none">#{lastVerified.order_number}</h4>
                <p className="text-sm font-bold opacity-90 mt-1 uppercase">{lastVerified.customer_name}</p>
              </div>
            </div>
            <div className="text-right relative z-10">
              <p className="text-[10px] font-black uppercase opacity-70 tracking-[0.2em] mb-1">Amount Paid</p>
              <h4 className="text-3xl font-black tracking-tighter">{lastVerified.total_amount}</h4>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// --- App Component ---
export default function App({ company, isTenantMode, companySlug }) {
  const {
    currentUser: authUser,
    currentCompany: authCompany,
    isAuthenticated,
    authLoading,
    logout
  } = useAuthContext();
  const navigate = useNavigate();
  const location = useLocation();
  // Initialize login rate limiter
  const loginRateLimiter = useMemo(() => new LoginRateLimiter(5, 5), []);

  // --- Initialize security on mount ---
  useEffect(() => {
    // Prevent clickjacking attacks
    preventClickjacking();

    // Force HTTPS in production (except localhost)
    forceHTTPS();

    // Warn if not on secure connection
    if (!isSecureConnection() && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
      toast.warning('⚠️ For security, please use HTTPS!', { duration: 5000 });
    }
  }, []);

  const isAuthorized = isAuthenticated;
  const currentUser = authUser;
  const syncSubscriptionManagerRef = useRef(null);
  if (!syncSubscriptionManagerRef.current) {
    syncSubscriptionManagerRef.current = createSmartSyncSubscriptionManager(smartSync);
  }
  const activeTab = getTabIdFromRouteSegment(location.pathname.split('/').filter(Boolean).at(-1));
  const isAllowed = useCallback(tab => mayOpenTab(authUser?.role, tab, isTenantMode),
    [authUser?.role, isTenantMode]);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [customerMode, setCustomerMode] = useState(false);
  const [showProfileOverlay, setShowProfileOverlay] = useState(false);
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [passwordForm, setPasswordForm] = useState({ old: '', new: '', confirm: '' });
  const [showTimeoutWarning, setShowTimeoutWarning] = useState(false);
  const sessionTimeoutRef = useRef(null);
  const warningTimeoutRef = useRef(null);
  const [pushReady,setPushReady]=useState(0);
  useEffect(()=>{
    const refresh=()=>setPushReady(x=>x+1);
    window.addEventListener('nm-push-ready',refresh);
    return ()=>window.removeEventListener('nm-push-ready',refresh);
  },[]);
  const orderNotificationSoundRef = useRef({
    audioContext: null,
    unlocked: false,
    playedOrderIds: new Set()
  });

  const setActiveTab = useCallback((nextTab) => {
    const tabId = typeof nextTab === 'function' ? nextTab(activeTab) : nextTab;
    if (!isAllowed(tabId)) return;
    const basePath = isTenantMode && companySlug ? `/${companySlug}` : '';
    navigate(`${basePath}/${getTabRouteSegment(tabId)}`);
  }, [activeTab, companySlug, isTenantMode, navigate, isAllowed]);

  useEffect(() => {
    const unlockNotificationAudio = async () => {
      const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextConstructor) return;

      try {
        let audioContext = orderNotificationSoundRef.current.audioContext;
        if (!audioContext || audioContext.state === 'closed') {
          audioContext = new AudioContextConstructor();
          orderNotificationSoundRef.current.audioContext = audioContext;
        }
        await audioContext.resume();
        if (audioContext.state === 'running') {
          orderNotificationSoundRef.current.unlocked = true;
          window.removeEventListener('pointerdown', unlockNotificationAudio);
          window.removeEventListener('keydown', unlockNotificationAudio);
        }
      } catch {
        // Keep browser autoplay restrictions in force; no prompt or retry loop.
      }
    };

    window.addEventListener('pointerdown', unlockNotificationAudio, { passive: true });
    window.addEventListener('keydown', unlockNotificationAudio);

    return () => {
      window.removeEventListener('pointerdown', unlockNotificationAudio);
      window.removeEventListener('keydown', unlockNotificationAudio);
      orderNotificationSoundRef.current.unlocked = false;
      orderNotificationSoundRef.current.playedOrderIds.clear();
      const audioContext = orderNotificationSoundRef.current.audioContext;
      orderNotificationSoundRef.current.audioContext = null;
      if (audioContext && audioContext.state !== 'closed') {
        audioContext.close().catch(() => {});
      }
    };
  }, []);

  useEffect(() => {
    if (
      !isAuthenticated ||
      !isAuthorizedPushRecipient(currentUser) ||
      typeof Notification === 'undefined' ||
      Notification.permission !== 'granted'
    ) {
      return undefined;
    }

    let isActive = true;
    let unsubscribe = () => {};

    const playOrderNotificationSound = (payload) => {
      const data=payload.data||{};
      if(String(data.tenant_id)!==String(currentUser?.tenant_id)||data.company_code!==currentUser?.company_code)return null;
      const presentation = buildNewOrderNotificationOptions(payload) ||
        (['cancelled','low_stock','test'].includes(data.notification_type) ? {
          title:payload.notification?.title||'NM Mart',
          options:{data,body:payload.notification?.body,tag:'nm-bell-'+data.order_id}
        }:null);
      if (!presentation) return null;

      const orderId = data.notification_type+':'+(data.order_id || data.order_number);
      const soundAlreadyPlayed = Boolean(
        orderId && orderNotificationSoundRef.current.playedOrderIds.has(String(orderId))
      );
      const audioContext = orderNotificationSoundRef.current.audioContext;
      const customSoundPlayed = Boolean(
        data.sound!=='false' && !soundAlreadyPlayed &&
        orderNotificationSoundRef.current.unlocked &&
        audioContext?.state === 'running' &&
        playNewOrderNotificationChime(audioContext)
      );

      if (customSoundPlayed && orderId) {
        claimNewOrderNotificationSound(orderId, orderNotificationSoundRef.current.playedOrderIds);
      }

      return { presentation, soundAlreadyPlayed, customSoundPlayed };
    };

    const subscribeToForegroundMessages = async () => {
      try {
        const [{ firebaseApp }, { getMessaging, isSupported, onMessage }] = await Promise.all([
          import('./lib/firebase.js'),
          import('firebase/messaging')
        ]);
        if (!isActive || !(await isSupported())) return;

        unsubscribe = onMessage(getMessaging(firebaseApp), async (payload) => {
          const soundResult = playOrderNotificationSound(payload);
          if (!soundResult) return;

          try {
            const registration = await navigator.serviceWorker.getRegistration('/firebase-messaging/');
            if (!registration || typeof registration.showNotification !== 'function') {
              throw new Error('Firebase messaging service worker is unavailable.');
            }

            await registration.showNotification(soundResult.presentation.title, {
              ...soundResult.presentation.options,
              silent: payload.data?.sound==='false' || soundResult.soundAlreadyPlayed || soundResult.customSoundPlayed
            });
          } catch (error) {
            console.error('Unable to show foreground new-order notification:', error);
          }
        });
      } catch {
        // Push initialization failures must not affect the Admin Panel.
      }
    };

    subscribeToForegroundMessages();
    return () => {
      isActive = false;
      unsubscribe();
    };
  }, [isAuthenticated, currentUser?.role,currentUser?.company_code,currentUser?.tenant_id,pushReady]);

  const handleLogout = useCallback(() => {
    secureStorage.clear();
    sessionStorage.removeItem('nm_active_tab');
    return logout(isTenantMode && companySlug ? companySlug : '').catch((error) => {
      console.error('Logout failed to revoke the Supabase session:', error);
      toast.error(`Local session cleared, but server sign-out failed: ${error.message || 'Please sign in again.'}`);
    });
  }, [logout, isTenantMode, companySlug]);

  const resetSessionTimer = useCallback(() => {
    if (!isAuthorized) return;
    if (sessionTimeoutRef.current) clearTimeout(sessionTimeoutRef.current);
    if (warningTimeoutRef.current) clearTimeout(warningTimeoutRef.current);

    scheduleLongTimeout(warningTimeoutRef, INACTIVITY_TIMEOUT_MS - SESSION_WARNING_MS, () => {
      setShowTimeoutWarning(true);
    });
    scheduleLongTimeout(sessionTimeoutRef, INACTIVITY_TIMEOUT_MS, handleLogout);
  }, [isAuthorized, handleLogout]);

  const extendSession = useCallback(() => {
    setShowTimeoutWarning(false);
    resetSessionTimer();
  }, [resetSessionTimer]);

  // --- Session Reset on User Activity ---
  useEffect(() => {
    if (!isAuthorized) return;
    const events = ['mousedown', 'mousemove', 'keydown', 'scroll', 'click', 'touchstart'];
    const handleUserActivity = () => {
      resetSessionTimer();
    };
    events.forEach(event => window.addEventListener(event, handleUserActivity));
    resetSessionTimer();
    return () => {
      events.forEach(event => window.removeEventListener(event, handleUserActivity));
      if (sessionTimeoutRef.current) clearTimeout(sessionTimeoutRef.current);
      if (warningTimeoutRef.current) clearTimeout(warningTimeoutRef.current);
    };
  }, [isAuthorized, resetSessionTimer]);

  // --- Data States ---
  const [stats, setStats] = useState({ products: 0, categories: 0, orders: 0, users: 0 });
  const [appConfig, setAppConfig] = useState(DEFAULT_APP_CONFIG);
  const [appConfigRows, setAppConfigRows] = useState([]);
  const [appConfigLoadError, setAppConfigLoadError] = useState('');
  const [banners, setBanners] = useState([]);
  const [categories, setCategories] = useState([]);
  const [subcategories, setSubcategories] = useState([]);
  const [brands, setBrands] = useState([]);
  const [adminUsers, setAdminUsers] = useState([]);
  const [credits, setCredits] = useState([]);
  const [deliveryBoys, setDeliveryBoys] = useState([]);
  const [deliveryCustomers, setDeliveryCustomers] = useState([]);
  const [purchases, setPurchases] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [units, setUnits] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [products, setProducts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [orderItems, setOrderItems] = useState([]);
  const [users, setUsers] = useState([]);
  const [coupons, setCoupons] = useState([]);
  const [offers, setOffers] = useState([]);
  const [pincodes, setPincodes] = useState([]);
  const [homeConfig, setHomeConfig] = useState([]);
  const [walletTx, setWalletTx] = useState([]);
  const [wallets, setWallets] = useState([]);
  const [addresses, setAddresses] = useState([]);
  const [cart, setCart] = useState([]);
  const [wishlist, setWishlist] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [inventoryLogs, setInventoryLogs] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [smartSyncStatus, setSmartSyncStatus] = useState({ state: 'synced', lastSyncedAt: null, error: null });
  const [hsnMaster, setHsnMaster] = useState([]);
  const [loyaltyPoints, setLoyaltyPoints] = useState([]);
  const [loyaltyTransactions, setLoyaltyTransactions] = useState([]);
  const [loyaltyTiers, setLoyaltyTiers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [reportStatus, setReportStatus] = useState({});
  const [reportReady, setReportReady] = useState(isLocalPosTestMode && !isLocalPosReadOnlyMode);
  const reportZone = storeZone(authCompany?.timezone);
  const [counterCart, setCounterCart] = useState([]);
  const [purchaseDraftIds, setPurchaseDraftIds] = useState([]);
  const [inventoryError, setInventoryError] = useState('');
  const productsRef = useRef(products);
  const productsScopeRef = useRef(null);
  const productsIncludeDeletedRef = useRef(false);
  const inventoryFetchPromiseRef = useRef(null);
  const inventoryRefreshPromiseRef = useRef(null);
  const pendingInventoryReconciliationRef = useRef(false);
  const pendingProductFullRefreshRef = useRef(false);
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const [mobileExpandedGroup, setMobileExpandedGroup] = useState(null);
  const [darkMode, setDarkMode] = useState(localStorage.getItem('nm_dark_mode') === 'true');
  const [festivals, setFestivals] = useState(() => {
    const saved = localStorage.getItem('nm_festivals');
    const parsed = safeJsonParse(saved, null);
    if (parsed) return parsed;
    const currentYear = new Date().getFullYear();
    return [
      {
        id: '1',
        name: 'Diwali 🪔',
        date: `${currentYear}-10-20`,
        primaryColor: '#FF6B35',
        secondaryColor: '#FFD93D',
        accentColor: '#FFF6E0',
        isActive: true,
        description: 'Festival of Lights',
        autoApply: true
      },
      {
        id: '2',
        name: 'Holi 🎨',
        date: `${currentYear}-03-24`,
        primaryColor: '#FF5E87',
        secondaryColor: '#9B59B6',
        accentColor: '#FDE2E7',
        isActive: true,
        description: 'Festival of Colors',
        autoApply: true
      },
      {
        id: '3',
        name: 'Christmas 🎄',
        date: `${currentYear}-12-25`,
        primaryColor: '#2E7D32',
        secondaryColor: '#C62828',
        accentColor: '#FFFDE7',
        isActive: true,
        description: 'Christmas Day',
        autoApply: true
      },
      {
        id: '4',
        name: 'Eid al-Fitr 🌙',
        date: `${currentYear}-05-01`,
        primaryColor: '#1976D2',
        secondaryColor: '#FFD54F',
        accentColor: '#E3F2FD',
        isActive: true,
        description: 'Festival of Breaking Fast',
        autoApply: true
      },
      {
        id: '5',
        name: 'Ganesh Chaturthi 🐘',
        date: `${currentYear}-09-07`,
        primaryColor: '#FF8F00',
        secondaryColor: '#FFD54F',
        accentColor: '#FFF3E0',
        isActive: true,
        description: 'Birth of Lord Ganesha',
        autoApply: true
      },
      {
        id: '6',
        name: 'Navratri & Durga Puja 🔺',
        date: `${currentYear}-10-03`,
        primaryColor: '#FF1744',
        secondaryColor: '#FF9100',
        accentColor: '#FFEBEE',
        isActive: true,
        description: 'Nine Nights of Goddess',
        autoApply: true
      },
      {
        id: '7',
        name: 'New Year 🎊',
        date: `${currentYear}-01-01`,
        primaryColor: '#00B8D4',
        secondaryColor: '#651FFF',
        accentColor: '#E0F7FA',
        isActive: true,
        description: 'New Year Celebration',
        autoApply: true
      },
      {
        id: '8',
        name: 'Independence Day 🇮🇳',
        date: `${currentYear}-08-15`,
        primaryColor: '#1565C0',
        secondaryColor: '#FF9800',
        accentColor: '#E3F2FD',
        isActive: true,
        description: 'Independence Day of India',
        autoApply: true
      },
      {
        id: '9',
        name: 'Republic Day 🇮🇳',
        date: `${currentYear}-01-26`,
        primaryColor: '#1B5E20',
        secondaryColor: '#D32F2F',
        accentColor: '#E8F5E9',
        isActive: true,
        description: 'Republic Day of India',
        autoApply: true
      },
      {
        id: '10',
        name: 'Raksha Bandhan 🎀',
        date: `${currentYear}-08-19`,
        primaryColor: '#E91E63',
        secondaryColor: '#9C27B0',
        accentColor: '#FCE4EC',
        isActive: true,
        description: 'Brother-Sister Bond',
        autoApply: true
      }
    ];
  });
  const [previewFestival, setPreviewFestival] = useState(null);
  const [activeFestival, setActiveFestival] = useState(null);

  // Helper function to check if a date is within a range (today ± daysBefore/After)
  const isDateInRange = (festivalDate, daysBefore = 7, daysAfter = 3) => {
    const today = new Date();
    today.setHours(0,0,0,0);

    const targetDate = new Date(festivalDate);
    targetDate.setHours(0,0,0,0);
    targetDate.setFullYear(today.getFullYear()); // Use current year

    const startDate = new Date(targetDate);
    startDate.setDate(startDate.getDate() - daysBefore);

    const endDate = new Date(targetDate);
    endDate.setDate(endDate.getDate() + daysAfter);

    return today >= startDate && today <= endDate;
  };

  // Auto-detect and apply active festival
  useEffect(() => {
    const checkAndApplyFestival = () => {
      const currentFestivals = festivals
        .filter(f => f.isActive && f.autoApply && isDateInRange(f.date))
        .sort((a,b) => Math.abs(new Date(a.date) - new Date()) - Math.abs(new Date(b.date) - new Date()));

      if (currentFestivals.length > 0) {
        const festival = currentFestivals[0];
        setActiveFestival(festival);

        // Only apply theme if not manually overridden
        const lastManualTheme = localStorage.getItem('nm_last_manual_theme');
        if (!lastManualTheme || Date.now() - parseInt(lastManualTheme) > 86400000) { // 24 hours
          setAppConfig(prev => ({
            ...prev,
            primaryColor: festival.primaryColor,
            secondaryColor: festival.secondaryColor
          }));
        }
      } else {
        setActiveFestival(null);
      }
    };

    checkAndApplyFestival();

    // Check every hour
    const intervalId = setInterval(checkAndApplyFestival, 3600000);
    return () => clearInterval(intervalId);
  }, [festivals]);

  // Apply Dark Mode to Document and Save to LocalStorage
  useEffect(() => {
    localStorage.setItem('nm_dark_mode', darkMode);
    if (darkMode) {
      document.documentElement.classList.add('dark');
      document.body.classList.add('bg-neutral-950', 'text-neutral-50');
      document.body.classList.remove('bg-neutral-50', 'text-neutral-900');
    } else {
      document.documentElement.classList.remove('dark');
      document.body.classList.add('bg-neutral-50', 'text-neutral-900');
      document.body.classList.remove('bg-neutral-950', 'text-neutral-50');
    }
  }, [darkMode]);

  // Save festivals to localStorage whenever they change
  useEffect(() => {
    localStorage.setItem('nm_festivals', JSON.stringify(festivals));
  }, [festivals]);

  // --- Refs for Stability (Infinite Loop Prevention) ---
  const isFetchingRef = useRef(false);
  const mountRef = useRef(false);
  const hasLoadedInitialDataRef = useRef(false);
  const initialDataScopeRef = useRef(null);
  const syncPauseRef = useRef({ scope: null, releases: [] });
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const fetchInitialDataRef = useRef(null);
  const smartSyncScope = useMemo(() => resolveSmartSyncScope({
    currentUser: authUser,
    currentCompany: authCompany,
    company
  }), [authUser, authCompany, company]);

  const storeKey = isAuthorized && smartSyncScope
    ? JSON.stringify([authUser?.id, smartSyncScope.tenantId, smartSyncScope.companyCode]) : null;
  const currentStore = useRef(storeKey);
  currentStore.current = storeKey;
  const commitInventoryRows = useCallback((rows) => {
    if (!storeKey || storeKey !== currentStore.current) throw new Error('Store selection changed');
    const reconciledRows = reconcileInventoryRows(productsRef.current, rows);
    productsRef.current = reconciledRows;
    productsScopeRef.current = smartSyncScope
      ? `${String(smartSyncScope.tenantId)}:${String(smartSyncScope.companyCode)}`
      : null;
    setProducts(reconciledRows);
    setInventoryError('');
    return reconciledRows;
  }, [smartSyncScope, storeKey]);

  const fetchInventoryRows = useCallback(async (query) => {
    while (inventoryFetchPromiseRef.current) {
      await Promise.allSettled([inventoryFetchPromiseRef.current]);
    }
    const includeDeleted = query?.includeDeleted === true;
    productsIncludeDeletedRef.current = includeDeleted;
    if (!smartSyncScope) {
      throw new Error('Tenant and store scope are required to synchronize products.');
    }
    const request = Promise.resolve().then(async () => {
      const cached = query?.forceFull === true
        ? null
        : await readProductSnapshot(smartSyncScope, { includeDeleted });
      if (cached && Array.isArray(cached.products) && productsRef.current.length === 0) {
        commitInventoryRows(cached.products);
      }
      return syncProductSnapshot({
        scope: smartSyncScope,
        currentProducts: productsScopeRef.current === `${String(smartSyncScope.tenantId)}:${String(smartSyncScope.companyCode)}`
          ? productsRef.current
          : [],
        includeDeleted,
        forceFull: query?.forceFull === true || query?.fullRefresh === true,
        fetchFull: () => dbSync.fetchProducts({ includeDeleted }),
        fetchDelta: (updatedAfter) => dbSync.fetchProductsUpdatedSince(updatedAfter)
      }).then(dbSync.fillProductCosts);
    });
    inventoryFetchPromiseRef.current = request;
    try {
      return await request;
    } catch (error) {
      setInventoryError('Inventory could not be refreshed. Previously loaded items are kept.');
      throw error;
    } finally {
      if (inventoryFetchPromiseRef.current === request) inventoryFetchPromiseRef.current = null;
    }
  }, [commitInventoryRows, smartSyncScope]);

  useEffect(() => {
    if (!smartSyncScope) return;
    const nextScopeKey = `${String(smartSyncScope.tenantId)}:${String(smartSyncScope.companyCode)}`;
    if (productsScopeRef.current && productsScopeRef.current !== nextScopeKey) {
      productsRef.current = [];
      productsScopeRef.current = nextScopeKey;
      setProducts([]);
    }
  }, [smartSyncScope]);

  // --- Targeted State Updates (Infinite Loop Prevention) ---
  // The App owns scoped Realtime subscriptions; shared context consumes its refresh events.

  const activeSyncResources = useMemo(() => new Set([
    ...GLOBAL_SYNC_RESOURCES,
    ...(PAGE_SYNC_RESOURCES[activeTab] || [])
  ]), [activeTab]);
  const loadSyncResource = useCallback(async (resource, options = {}) => {
    const fetchList = async (table, query) => {
      const rows = await dbSync.fetch(table, { ...query, throwOnError: true });
      if (!storeKey || storeKey !== currentStore.current) throw new Error('Store selection changed');
      if (!Array.isArray(rows)) throw new Error(`Invalid ${table} refresh response`);
      return rows;
    };
    let rows;
    switch (resource) {
      case DB_SCHEMA.PRODUCTS.table: {
        if (inventoryRefreshPromiseRef.current) return inventoryRefreshPromiseRef.current;
        const refreshPromise = (async () => {
          const query = {
            ...(options.productsIncludeDeleted ? { includeDeleted: true } : {}),
            ...(options.fullProductRefresh || options.fullRefresh || pendingProductFullRefreshRef.current
              ? { forceFull: true }
              : {}),
            throwOnError: true
          };
          pendingInventoryReconciliationRef.current = false;
          rows = await fetchAndReconcileInventoryRows(
            productsRef.current,
            () => fetchInventoryRows(query)
          );
          productsIncludeDeletedRef.current = Boolean(options.productsIncludeDeleted);
          rows = commitInventoryRows(rows);
          pendingProductFullRefreshRef.current = false;
          setStats((previous) => ({ ...previous, products: rows.length }));
          if (pendingInventoryReconciliationRef.current
            && hasLoadedInitialDataRef.current && document.visibilityState === 'visible') {
            pendingInventoryReconciliationRef.current = false;
            Promise.resolve().then(() => smartSync.invalidateResource(resource));
          }
          return rows;
        })();
        inventoryRefreshPromiseRef.current = refreshPromise;
        try {
          return await refreshPromise;
        } finally {
          if (inventoryRefreshPromiseRef.current === refreshPromise) {
            inventoryRefreshPromiseRef.current = null;
          }
        }
      }
      case DB_SCHEMA.CATEGORIES.table:
        rows = await fetchList(resource, { order: { column: 'name', ascending: true } });
        setCategories(rows);
        setStats((previous) => ({ ...previous, categories: rows.length }));
        break;
      case DB_SCHEMA.SUBCATEGORIES.table:
        rows = await fetchList(resource, { order: { column: 'name', ascending: true } });
        setSubcategories(rows);
        break;
      case DB_SCHEMA.BRANDS.table:
        rows = await fetchList(resource, { order: { column: 'name', ascending: true } });
        setBrands(rows);
        break;
      case DB_SCHEMA.ORDERS.table:
        rows = await fetchList(resource, { order: { column: 'created_at', ascending: false } });
        setOrders(rows);
        setStats((previous) => ({ ...previous, orders: rows.length }));
        break;
      case DB_SCHEMA.ORDER_ITEMS.table: {
        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
        rows = await fetchList(resource, { gte: {column:'created_at', value:thirtyDaysAgo.toISOString()} });
        setOrderItems(rows);
        break;
      }
      case DB_SCHEMA.USERS.table:
        rows = await fetchList(resource);
        setUsers(rows);
        setStats((previous) => ({ ...previous, users: rows.length }));
        break;
      case DB_SCHEMA.WALLET_MASTER.table:
        rows = await fetchList(resource);
        setWallets(rows);
        break;
      case DB_SCHEMA.WALLET_TRANSACTIONS.table:
        rows = await fetchList(resource, { order: { column: 'created_at', ascending: false } });
        setWalletTx(rows);
        break;
      case DB_SCHEMA.PURCHASES.table:
        rows = await fetchList(resource);
        setPurchases(rows);
        break;
      case DB_SCHEMA.INVENTORY_LOGS.table:
        rows = await fetchList(resource, { order: { column: 'created_at', ascending: false }, limit: 100 });
        setInventoryLogs(rows);
        break;
      case DB_SCHEMA.EXPENSES.table:
        rows = await fetchList(resource, { order: { column: 'date', ascending: false } });
        setExpenses(rows);
        break;
      case DB_SCHEMA.BANNERS.table:
        rows = await fetchList(resource);
        setBanners(rows);
        break;
      case DB_SCHEMA.COUPONS.table:
        rows = await fetchList(resource);
        setCoupons(rows);
        break;
      case DB_SCHEMA.OFFERS.table:
        rows = await fetchList(resource);
        setOffers(rows);
        break;
      case DB_SCHEMA.ADDRESSES.table:
        rows = await fetchList(resource);
        setAddresses(rows);
        break;
      case DB_SCHEMA.NOTIFICATIONS.table:
        rows = await fetchList(resource, { order: { column: 'created_at', ascending: false }, limit: 20 });
        setNotifications(rows);
        break;
      case DB_SCHEMA.APP_CONFIG.table: {
        const configRows = await fetchTenantAppConfig(currentUser);
        if (!storeKey || storeKey !== currentStore.current) throw new Error('Store selection changed');
        setAppConfigRows(configRows);
        setAppConfig(normalizeAppConfigRows(configRows));
        setAppConfigLoadError('');
        return configRows;
      }
      case DB_SCHEMA.HOME_CONFIG.table:
        rows = await fetchList(resource);
        setHomeConfig(rows);
        break;
      case DB_SCHEMA.UNITS.table:
        rows = await fetchList(resource, { includeDeleted: true });
        setUnits(rows);
        break;
      case DB_SCHEMA.DEPARTMENTS.table:
        rows = await fetchList(resource);
        setDepartments(rows);
        break;
      case DB_SCHEMA.ACCOUNTS.table:
        rows = await fetchList(resource);
        setAccounts(rows);
        break;
      case DB_SCHEMA.ADMIN_USERS.table:
        rows = await fetchList(resource);
        setAdminUsers(rows);
        break;
      case DB_SCHEMA.CREDITS.table:
        rows = await fetchList(resource);
        setCredits(rows);
        break;
      case DB_SCHEMA.DELIVERY_BOYS.table:
        rows = await fetchList(resource);
        setDeliveryBoys(rows);
        break;
      case DB_SCHEMA.DELIVERY_CUSTOMERS.table:
        rows = await fetchList(resource);
        setDeliveryCustomers(rows);
        break;
      case DB_SCHEMA.PINCODES.table:
        rows = await fetchList(resource);
        setPincodes(rows);
        break;
      case DB_SCHEMA.CART.table:
        rows = await fetchList(resource);
        setCart(rows);
        break;
      case DB_SCHEMA.WISHLIST.table:
        rows = await fetchList(resource);
        setWishlist(rows);
        break;
      case DB_SCHEMA.LOYALTY_POINTS.table:
        rows = await fetchList(resource);
        setLoyaltyPoints(rows);
        break;
      case DB_SCHEMA.LOYALTY_TRANSACTIONS.table:
        rows = await fetchList(resource);
        setLoyaltyTransactions(rows);
        break;
      case DB_SCHEMA.LOYALTY_TIERS.table:
        rows = await fetchList(resource);
        setLoyaltyTiers(rows);
        break;
      case DB_SCHEMA.HSN_MASTER.table:
        rows = await fetchList(resource);
        setHsnMaster(rows);
        break;
      case DB_SCHEMA.CUSTOMER_AUTH_LINKS.table:
        return null;
      default:
        return null;
    }
    return rows;
  }, [commitInventoryRows, currentUser?.company_code, currentUser?.tenant_id, fetchInventoryRows, storeKey]);

  const refreshSyncResource = useCallback(async (resource, options) => {
    try {
      const rows = await loadSyncResource(resource, options);
      if (storeKey === currentStore.current && Array.isArray(rows)) {
        setReportStatus(previous => refreshStatus(previous, resource, true));
      }
      return rows;
    } catch (error) {
      if (storeKey === currentStore.current) {
        setReportStatus(previous => refreshStatus(previous, resource, false));
      }
      throw error;
    }
  }, [loadSyncResource, storeKey]);

  const fetchInitialData = useCallback(async (force = false, silent = false, options = {}) => {
    if (isLocalPosTestMode && !isLocalPosReadOnlyMode) {
      setLoading(false);
      return;
    }

    if (force && silent && !options?.fullRefresh) {
      const syncResources = [...new Set([
        ...(PAGE_SYNC_RESOURCES[activeTabRef.current] || []),
        ...(options?.resources || [])
      ])];
      const refreshResults = await Promise.allSettled(syncResources.map(async (resource) => [
        resource,
        await refreshSyncResource(resource, options)
      ]));
      const refreshedData = {};
      let failedResource = '';
      refreshResults.forEach((result) => {
        if (result.status === 'fulfilled') {
          const [resource, data] = result.value;
          refreshedData[resource] = data;
        } else if (!failedResource) {
          failedResource = result.reason?.message || 'A resource failed to refresh';
        }
      });
      smartSync.publishResourceUpdates(refreshedData);
      if (failedResource) {
        console.error('[Smart Sync] Targeted refresh failed:', failedResource);
        toast.error('Some data could not refresh. Please retry this view.');
      }
      return;
    }

    const now = Date.now();
    if (shouldSkipGlobalFetch({
      isFetching: isFetchingRef.current,
      force,
      lastFetchedAt: mountRef.current,
      now,
      throttleMs: 5000
    })) {
      return;
    }

    isFetchingRef.current = true;
    mountRef.current = now;
    pendingInventoryReconciliationRef.current = false;

    if (!silent) setLoading(true);
    try {
      const supabaseLoadSummary = await loadSupabaseTables(['COMPANIES', 'CATEGORIES', 'ORDERS', 'USERS'], {
        limit: 5,
        onProgress: (event) => {
          if (import.meta.env.DEV) {
            console.info(`[Supabase load] ${event.tableKey} -> ${event.status}`, event.tableName);
          }
        }
      });

      if (import.meta.env.DEV) {
        console.info('[Supabase load summary]', supabaseLoadSummary);
      }
      // Calculate date 30 days ago for order items
      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
      const dateStr = thirtyDaysAgo.toISOString();

      const productsQuery = {
        ...(options?.productsIncludeDeleted ? { includeDeleted: true } : {}),
        ...(options?.fullProductRefresh || options?.fullRefresh ? { forceFull: true } : {}),
        throwOnError: true
      };

      const outcomes = new Map();
      const readTable = async (name, query = {}) => {
        outcomes.set(name, false);
        const rows = await dbSync.fetch(name, { ...query, throwOnError: true });
        if (!Array.isArray(rows)) throw new Error('Invalid list response for ' + name);
        outcomes.set(name, true);
        return rows;
      };
      const results = await Promise.allSettled([
        fetchInventoryRows(productsQuery),
        readTable(DB_SCHEMA.CATEGORIES.table, { order: { column: 'name', ascending: true } }),
        readTable(DB_SCHEMA.ORDERS.table, {
        throwOnError:true, order: { column: 'created_at', ascending: false }
        }),
        fetchTenantAppConfig(currentUser),
        readTable(DB_SCHEMA.BANNERS.table),
        readTable(DB_SCHEMA.SUBCATEGORIES.table, { order: { column: 'name', ascending: true } }),
        readTable(DB_SCHEMA.BRANDS.table, { order: { column: 'name', ascending: true } }),
        readTable(DB_SCHEMA.COUPONS.table),
        readTable(DB_SCHEMA.NOTIFICATIONS.table, { order: { column: 'created_at', ascending: false }, limit: 20 }),
        readTable(DB_SCHEMA.WALLET_MASTER.table),
        readTable(DB_SCHEMA.HOME_CONFIG.table),
        readTable(DB_SCHEMA.OFFERS.table),
        readTable(DB_SCHEMA.PINCODES.table),
        readTable(DB_SCHEMA.WALLET_TRANSACTIONS.table, { order: { column: 'created_at', ascending: false } }),
        readTable(DB_SCHEMA.ADDRESSES.table),
        readTable(DB_SCHEMA.CART.table),
        readTable(DB_SCHEMA.WISHLIST.table),
        readTable(DB_SCHEMA.ADMIN_USERS.table),
        readTable(DB_SCHEMA.CREDITS.table),
        readTable(DB_SCHEMA.DELIVERY_BOYS.table),
        readTable(DB_SCHEMA.DELIVERY_CUSTOMERS.table),
        readTable(DB_SCHEMA.PURCHASES.table),
        readTable(DB_SCHEMA.DEPARTMENTS.table),
        readTable(DB_SCHEMA.UNITS.table, { includeDeleted: true }),
        readTable(DB_SCHEMA.ACCOUNTS.table),
        readTable(DB_SCHEMA.INVENTORY_LOGS.table, { order: { column: 'created_at', ascending: false }, limit: 100 }),
        readTable(DB_SCHEMA.EXPENSES.table, { order: { column: 'date', ascending: false } }),
        // Fetch last 30 days of order items
        readTable(DB_SCHEMA.ORDER_ITEMS.table, { gte: { column:'created_at', value:dateStr }, throwOnError:true }),
        readTable(DB_SCHEMA.USERS.table),
        readTable(DB_SCHEMA.HSN_MASTER.table)
      ]);

      if (!storeKey || currentStore.current !== storeKey) return;
      const getData = (index, fallback = []) => {
        if (!results[index]) return fallback;
        if (results[index].status === 'fulfilled') {
          if (index === 3) return results[index].value || fallback;
          return results[index].value;
        }
        return fallback;
      };

      const productsData = getData(0);
      const categoriesData = getData(1);
      const ordersData = getData(2);
      const appConfigData = getData(3, {});
      const bannersData = getData(4);
      const subcategoriesData = getData(5);
      const brandsData = getData(6);
      const couponsData = getData(7);
      const notificationsData = getData(8);
      const usersData = getData(28);
      const homeConfigData = getData(10);
      const offersData = getData(11);
      const pincodesData = getData(12);
      const walletTxData = getData(13);
      const walletData = getData(9);
      const addressesData = getData(14);
      const cartData = getData(15);
      const wishlistData = getData(16);
      const adminUsersData = getData(17);
      const creditsData = getData(18);
      const deliveryBoysData = getData(19);
      const deliveryCustomersData = getData(20);
      const purchasesData = getData(21);
      const departmentsData = getData(22);
      const unitsData = getData(23);
      const accountsData = getData(24);
      const inventoryLogsData = getData(25);
      const expensesData = getData(26);
      const orderItemsData = getData(27);
      const hsnMasterData = getData(29);

      outcomes.set(DB_SCHEMA.PRODUCTS.table, false);
      let currentProducts = productsRef.current;
      if (results[0]?.status === 'fulfilled') {
        try {
          productsIncludeDeletedRef.current = Boolean(options?.productsIncludeDeleted);
          currentProducts = commitInventoryRows(productsData);
          outcomes.set(DB_SCHEMA.PRODUCTS.table, true);
        } catch (error) {
          pendingInventoryReconciliationRef.current = true;
          setInventoryError('Inventory could not be refreshed. Previously loaded items are kept.');
          console.error('[Inventory reconciliation] Invalid initial inventory response:', error);
          toast.error('Inventory could not be refreshed. Existing items were kept.');
        }
      } else {
        pendingInventoryReconciliationRef.current = true;
        setInventoryError('Inventory could not be refreshed. Retry before using stock data.');
        console.error('[Inventory fetch] Initial inventory refresh failed:', results[0]?.reason);
        toast.error('Inventory could not be refreshed. Existing items were kept.');
      }
      setReportStatus(previous => {
        let next = previous;
        for (const [name, ok] of outcomes) next = refreshStatus(next, name, ok);
        return { ...next, failed: false };
      });
      setReportReady(true);
      if (results[1].status === 'fulfilled') setCategories(categoriesData);
      if (results[2].status === 'fulfilled') setOrders(ordersData);
      if (results[27].status === 'fulfilled') setOrderItems(orderItemsData);
      if (results[2].status === 'rejected' || results[27].status === 'rejected') {
        toast.error('Order data could not fully refresh. Retry before acting on order totals.');
      }

      const appConfigResult = results[3];
      if (appConfigResult.status === 'fulfilled') {
        const rows = Array.isArray(appConfigData) ? appConfigData : [];
        setAppConfigRows(rows);
        setAppConfig(normalizeAppConfigRows(rows));
        setAppConfigLoadError('');
      } else {
        const message = appConfigResult.reason?.message || 'Configuration could not be loaded.';
        setAppConfigLoadError(message);
        toast.error('Configuration could not be loaded. Existing values were kept.');
      }
      if (results[4].status === 'fulfilled') setBanners(bannersData);
      if (results[5].status === 'fulfilled') setSubcategories(subcategoriesData);
      if (results[6].status === 'fulfilled') setBrands(brandsData);
      if (results[7].status === 'fulfilled') setCoupons(couponsData);
      if (results[8].status === 'fulfilled') setNotifications(notificationsData);
      if (results[28].status === 'fulfilled') setUsers(usersData);
      if (results[10].status === 'fulfilled') setHomeConfig(homeConfigData);
      if (results[11].status === 'fulfilled') setOffers(offersData);
      if (results[12].status === 'fulfilled') setPincodes(pincodesData);
      if (results[13].status === 'fulfilled') setWalletTx(walletTxData);
      if (results[9].status === 'fulfilled') setWallets(walletData);
      if (results[14].status === 'fulfilled') setAddresses(addressesData);
      if (results[15].status === 'fulfilled') setCart(cartData);
      if (results[16].status === 'fulfilled') setWishlist(wishlistData);
      if (results[17].status === 'fulfilled') setAdminUsers(adminUsersData);
      if (results[18].status === 'fulfilled') setCredits(creditsData);
      if (results[19].status === 'fulfilled') setDeliveryBoys(deliveryBoysData);
      if (results[20].status === 'fulfilled') setDeliveryCustomers(deliveryCustomersData);
      if (results[21].status === 'fulfilled') setPurchases(purchasesData);
      if (results[22].status === 'fulfilled') setDepartments(departmentsData);
      if (results[23].status === 'fulfilled') setUnits(unitsData);
      if (results[24].status === 'fulfilled') setAccounts(accountsData);
      if (results[25].status === 'fulfilled') setInventoryLogs(inventoryLogsData);
      if (results[26].status === 'fulfilled') setExpenses(expensesData);
      if (results[29].status === 'fulfilled') setHsnMaster(hsnMasterData);

      setStats(previous => ({
        products: currentProducts.length,
        categories: results[1].status === 'fulfilled' ? categoriesData.length : previous.categories,
        orders: results[2].status === 'fulfilled' ? ordersData.length : previous.orders,
        users: results[28].status === 'fulfilled' ? usersData.length : previous.users
      }));
      if (hasLoadedInitialDataRef.current) {
        smartSync.publishResourceUpdates({
          ...(results[0]?.status === 'fulfilled' ? { [DB_SCHEMA.PRODUCTS.table]: currentProducts } : {}),
          ...(results[1].status === 'fulfilled' ? { [DB_SCHEMA.CATEGORIES.table]: categoriesData } : {}),
          ...(results[2].status === 'fulfilled' ? { [DB_SCHEMA.ORDERS.table]: ordersData } : {}),
          ...(results[3].status === 'fulfilled' ? { [DB_SCHEMA.APP_CONFIG.table]: appConfigData } : {}),
          ...(results[4].status === 'fulfilled' ? { [DB_SCHEMA.BANNERS.table]: bannersData } : {}),
          ...(results[5].status === 'fulfilled' ? { [DB_SCHEMA.SUBCATEGORIES.table]: subcategoriesData } : {}),
          ...(results[6].status === 'fulfilled' ? { [DB_SCHEMA.BRANDS.table]: brandsData } : {}),
          ...(results[7].status === 'fulfilled' ? { [DB_SCHEMA.COUPONS.table]: couponsData } : {}),
          ...(results[8].status === 'fulfilled' ? { [DB_SCHEMA.NOTIFICATIONS.table]: notificationsData } : {}),
          ...(results[9].status === 'fulfilled' ? { [DB_SCHEMA.WALLET_MASTER.table]: walletData } : {}),
          ...(results[10].status === 'fulfilled' ? { [DB_SCHEMA.HOME_CONFIG.table]: homeConfigData } : {}),
          ...(results[11].status === 'fulfilled' ? { [DB_SCHEMA.OFFERS.table]: offersData } : {}),
          ...(results[12].status === 'fulfilled' ? { [DB_SCHEMA.PINCODES.table]: pincodesData } : {}),
          ...(results[13].status === 'fulfilled' ? { [DB_SCHEMA.WALLET_TRANSACTIONS.table]: walletTxData } : {}),
          ...(results[14].status === 'fulfilled' ? { [DB_SCHEMA.ADDRESSES.table]: addressesData } : {}),
          ...(results[15].status === 'fulfilled' ? { [DB_SCHEMA.CART.table]: cartData } : {}),
          ...(results[16].status === 'fulfilled' ? { [DB_SCHEMA.WISHLIST.table]: wishlistData } : {}),
          ...(results[17].status === 'fulfilled' ? { [DB_SCHEMA.ADMIN_USERS.table]: adminUsersData } : {}),
          ...(results[18].status === 'fulfilled' ? { [DB_SCHEMA.CREDITS.table]: creditsData } : {}),
          ...(results[19].status === 'fulfilled' ? { [DB_SCHEMA.DELIVERY_BOYS.table]: deliveryBoysData } : {}),
          ...(results[20].status === 'fulfilled' ? { [DB_SCHEMA.DELIVERY_CUSTOMERS.table]: deliveryCustomersData } : {}),
          ...(results[21].status === 'fulfilled' ? { [DB_SCHEMA.PURCHASES.table]: purchasesData } : {}),
          ...(results[22].status === 'fulfilled' ? { [DB_SCHEMA.DEPARTMENTS.table]: departmentsData } : {}),
          ...(results[23].status === 'fulfilled' ? { [DB_SCHEMA.UNITS.table]: unitsData } : {}),
          ...(results[24].status === 'fulfilled' ? { [DB_SCHEMA.ACCOUNTS.table]: accountsData } : {}),
          ...(results[25].status === 'fulfilled' ? { [DB_SCHEMA.INVENTORY_LOGS.table]: inventoryLogsData } : {}),
          ...(results[26].status === 'fulfilled' ? { [DB_SCHEMA.EXPENSES.table]: expensesData } : {}),
          ...(results[27].status === 'fulfilled' ? { [DB_SCHEMA.ORDER_ITEMS.table]: orderItemsData } : {}),
          ...(results[28].status === 'fulfilled' ? { [DB_SCHEMA.USERS.table]: usersData } : {}),
          ...(results[29].status === 'fulfilled' ? { [DB_SCHEMA.HSN_MASTER.table]: hsnMasterData } : {}),
        });
      } else {
        hasLoadedInitialDataRef.current = true;
      }
      if (pendingInventoryReconciliationRef.current) {
        pendingInventoryReconciliationRef.current = false;
        smartSync.invalidateResource(DB_SCHEMA.PRODUCTS.table);
      }
    } catch (error) {
      if (storeKey === currentStore.current) setReportStatus(previous => ({ ...previous, failed: true }));
      console.error('[Admin refresh]', error.message);
      toast.error('Store refresh failed. Check your connection and try again.');
    } finally {
      setLoading(false);
      isFetchingRef.current = false;
      if (currentStore.current && currentStore.current !== storeKey) {
        fetchInitialDataRef.current?.(true, false);
      }
    }
  }, [commitInventoryRows, fetchInventoryRows, refreshSyncResource, storeKey]);
  fetchInitialDataRef.current = fetchInitialData;

  // Apply theme colors from appConfig as CSS variables
  useEffect(() => {
    if (appConfig) {
      const root = document.documentElement;
      if (appConfig.primary_color) root.style.setProperty('--theme-primary', appConfig.primary_color);
      if (appConfig.secondary_color) root.style.setProperty('--theme-secondary', appConfig.secondary_color);
      if (appConfig.accent_color) root.style.setProperty('--theme-accent', appConfig.accent_color);
    }
  }, [appConfig]);

  useEffect(() => {
    const manager = syncSubscriptionManagerRef.current;
    if (authLoading) {
      manager.clear();
      setSmartSyncStatus((status) => ({ ...status, state: 'pending', error: null }));
      return undefined;
    }
    if (!isAuthorized || (isLocalPosTestMode && !isLocalPosReadOnlyMode)) {
      manager.clear();
      return undefined;
    }
    if (!smartSyncScope) {
      manager.clear();
      setSmartSyncStatus({ state: 'error', lastSyncedAt: null, error: 'Tenant and company scope unavailable; realtime sync is disabled' });
      return undefined;
    }

    const releaseRegistrations = [];
    const staleWhileHidden = new Set();
    const refreshResources = ({ includeProducts = true } = {}) => {
      [...activeSyncResources]
        .filter((resource) => includeProducts || resource !== DB_SCHEMA.PRODUCTS.table)
        .forEach((resource) => smartSync.invalidateResource(resource));
    };
    const onWindowOffline = () => smartSync.setConnectionState(false);
    const onWindowOnline = () => {
      smartSync.setConnectionState(true);
      refreshResources();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      staleWhileHidden.clear();
      refreshResources({ includeProducts: pendingInventoryReconciliationRef.current });
    };
    const releaseEditPauses = () => {
      syncPauseRef.current.releases.forEach((release) => release());
      syncPauseRef.current = { scope: null, releases: [] };
    };
    const onFocusIn = (event) => {
      const scope = event.target?.closest?.('form,[role="dialog"]');
      if (!scope || syncPauseRef.current.scope === scope) return;
      releaseEditPauses();
      syncPauseRef.current = {
        scope,
        releases: [...activeSyncResources].map((resource) => smartSync.pauseSyncDuringEdit(resource))
      };
    };
    const onFocusOut = (event) => {
      const scope = event.target?.closest?.('form,[role="dialog"]');
      if (!scope || scope !== syncPauseRef.current.scope) return;
      window.setTimeout(() => {
        if (!scope.contains(document.activeElement)) releaseEditPauses();
      }, 0);
    };

    releaseRegistrations.push(smartSync.subscribeStatus(setSmartSyncStatus));
    activeSyncResources.forEach((resource) => {
      releaseRegistrations.push(smartSync.registerResource(resource, () => refreshSyncResource(resource)));
    });
    const watchableResources = [...activeSyncResources].filter((resource) => (
      REALTIME_TABLES.has(resource)
      && Object.values(DB_SCHEMA).some((entry) => entry.table === resource && entry.tenantColumn)
    ));
    manager.configure({
      scope: smartSyncScope,
      resources: watchableResources,
      subscribe: (resource, onChange, onStatus, scope) => dbSync.subscribe(resource, onChange, {
        tenantId: scope.tenantId,
        companyCode: scope.companyCode,
        onStatus: (status) => {
          onStatus(status);
          if (resource !== DB_SCHEMA.PRODUCTS.table) return;
          if (['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(status)) {
            pendingInventoryReconciliationRef.current = true;
            pendingProductFullRefreshRef.current = true;
          } else if (status === 'SUBSCRIBED' && pendingInventoryReconciliationRef.current) {
            if (document.visibilityState === 'visible' && hasLoadedInitialDataRef.current
              && !isFetchingRef.current) {
              pendingInventoryReconciliationRef.current = false;
              smartSync.invalidateResource(resource);
            }
          }
        }
      }),
      onChange: (resource, payload) => {
          if (document.visibilityState !== 'visible') {
            staleWhileHidden.add(resource);
            if (resource === DB_SCHEMA.PRODUCTS.table) {
              pendingInventoryReconciliationRef.current = true;
              if (String(payload?.eventType || '').toUpperCase() === 'DELETE') {
                pendingProductFullRefreshRef.current = true;
              }
            }
            return;
          }
          if (resource === DB_SCHEMA.PRODUCTS.table) {
            const isDeleteEvent = String(payload?.eventType || '').toUpperCase() === 'DELETE';
            if (isDeleteEvent && (!hasLoadedInitialDataRef.current || isFetchingRef.current || inventoryRefreshPromiseRef.current)) {
              pendingProductFullRefreshRef.current = true;
            }
            if (syncPauseRef.current.scope) {
              smartSync.invalidateResource(resource);
              return;
            }
            const existing=payload?.new && productsRef.current.find(p=>String(p.id)===String(payload.new.id));
            const withCosts=canReadProductCosts(authUser);
            const incoming=payload?.new && String(payload.new.tenant_id)==='1' && payload.new.company_code==='NMM001'
              ? {...payload,new:{...withoutProductCosts(payload.new),...(withCosts && existing && {
                purchase_rate:existing.purchase_rate,purcrate:existing.purcrate,cost_price:existing.cost_price
              })}}
              : payload;
            const result = applyInventoryRealtimeChange(productsRef.current, incoming, {
              scope: smartSyncScope,
              includeDeleted: productsIncludeDeletedRef.current
            });
            if (result.requiresReconciliation) {
              if (isDeleteEvent) pendingProductFullRefreshRef.current = true;
              pendingInventoryReconciliationRef.current = true;
              if (hasLoadedInitialDataRef.current && !isFetchingRef.current) {
                pendingInventoryReconciliationRef.current = false;
                smartSync.invalidateResource(resource);
              }
              return;
            }
            if (!hasLoadedInitialDataRef.current || isFetchingRef.current || inventoryRefreshPromiseRef.current) {
              pendingInventoryReconciliationRef.current = true;
            }
            const isDelete = String(payload?.eventType || '').toUpperCase() === 'DELETE';
            const changedProduct = isDelete ? payload?.old : payload?.new;
            const eventMatchesScope = changedProduct?.tenant_id != null
              && changedProduct?.company_code != null
              && String(changedProduct.tenant_id) === String(smartSyncScope?.tenantId)
              && String(changedProduct.company_code) === String(smartSyncScope?.companyCode);
            if (!result.requiresReconciliation && eventMatchesScope) {
              const changedProducts = isDelete ? [] : payload?.new ? [payload.new] : [];
              const deletedIds = isDelete ? [payload.old?.id] : [];
              void Promise.all([
                writeProductDelta(smartSyncScope, changedProducts, { deletedIds }),
                writeProductDelta(smartSyncScope, changedProducts, { includeDeleted: true, deletedIds })
              ]).catch((error) => {
                console.error('[Inventory cache] Realtime product update could not be cached:', error);
              });
            }
            if (result.changed) {
              const rows = commitInventoryRows(result.rows);
              setStats((previous) => ({ ...previous, products: rows.length }));
              smartSync.publishResourceUpdates({ [resource]: rows });
              if(withCosts && !isDelete) smartSync.invalidateResource(resource);
            }
            return;
          }
          (SYNC_DEPENDENCIES[resource] || [resource])
            .forEach((dependentResource) => smartSync.invalidateResource(dependentResource));
      }
    });

    smartSync.setConnectionState(navigator.onLine);
    window.addEventListener('offline', onWindowOffline);
    window.addEventListener('online', onWindowOnline);
    document.addEventListener('visibilitychange', onVisibilityChange);
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);
    const reconciliationTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine) refreshResources({ includeProducts: true });
    }, 10 * 60 * 1000);

    return () => {
      window.clearInterval(reconciliationTimer);
      window.removeEventListener('offline', onWindowOffline);
      window.removeEventListener('online', onWindowOnline);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('focusout', onFocusOut, true);
      releaseEditPauses();
      manager.clear();
      releaseRegistrations.forEach((release) => release());
    };
  }, [activeSyncResources, authLoading, authUser, commitInventoryRows, isAuthorized, refreshSyncResource, smartSyncScope]);

  // Load the authenticated tenant once; later updates use scoped Realtime and targeted refreshes.
  useEffect(() => {
    if (authLoading) return;
    if (!isAuthorized || !currentUser || !smartSyncScope) {
      initialDataScopeRef.current = null;
      hasLoadedInitialDataRef.current = false;
      return;
    }
    const scopeKey = [
      authUser?.id || currentUser.id || 'authenticated-user',
      smartSyncScope.tenantId,
      smartSyncScope.companyCode
    ].join(':');
    if (!shouldLoadInitialDataForScope(scopeKey, initialDataScopeRef.current)) return;
    initialDataScopeRef.current = scopeKey;
    // Do not retain another store's snapshot when the next request fails.
    productsRef.current = [];
    productsScopeRef.current = null;
    hasLoadedInitialDataRef.current = false;
    [setCounterCart,setPurchaseDraftIds,setOrders,setOrderItems,setUsers,setProducts,setCategories,setSubcategories,setBrands,
      setWallets,setWalletTx,setAdminUsers,setCoupons,setOffers,setPincodes,setCart,setWishlist,
      setNotifications,setInventoryLogs,setExpenses,setLoyaltyPoints,setLoyaltyTransactions,
      setLoyaltyTiers,setBanners,setCredits,setDeliveryBoys,setDeliveryCustomers,setPurchases,
      setDepartments,setAccounts,setUnits,setHsnMaster,setHomeConfig,setAddresses,setAppConfigRows]
      .forEach(reset=>reset([]));
    setAppConfig(DEFAULT_APP_CONFIG);
    setStats({products:0,categories:0,orders:0,users:0});
    fetchInitialDataRef.current?.(true, false);
  }, [
    authLoading,
    authUser?.id,
    currentUser,
    isAuthorized,
    smartSyncScope?.companyCode,
    smartSyncScope?.tenantId
  ]);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen();
      setIsFullscreen(true);
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen();
        setIsFullscreen(false);
      }
    }
  };

  // --- Storage Helper ---
  const uploadImage = async (file, bucket, processAsSquare = true) => {
    try {
      if (!file) throw new Error("No file selected");

      let fileToUpload = file;

      // Process image if it's an image file and processing is enabled
      if (processAsSquare && file.type.startsWith('image/')) {
        try {
          const processedBlob = await processImageForUpload(file);
          // Determine the correct extension based on the blob type
          const newExt = processedBlob.type.includes('webp') ? 'webp' : 'jpg';
          // Create a File object from the Blob
          fileToUpload = new File(
            [processedBlob],
            `${Date.now()}-${Math.random().toString(36).substring(2)}.${newExt}`,
            {
              type: processedBlob.type,
              lastModified: Date.now()
            }
          );
        } catch (processError) {
          if (import.meta.env.DEV) console.warn('Image processing failed, using original file:', processError);
          fileToUpload = file;
        }
      }

      // Check if supabase.storage is available
      if (!supabase.storage) {
        const errMsg = 'Supabase storage not available';
        if (import.meta.env.DEV) console.warn(errMsg);
        return { url: null, error: new Error(errMsg) };
      }

      const originalExtension = fileToUpload.name.includes('.')
        ? fileToUpload.name.slice(fileToUpload.name.lastIndexOf('.')).toLowerCase()
        : '';
      const filePath = `${Date.now()}-${Math.random().toString(36).slice(2, 12)}${originalExtension}`;

      const { error: uploadError } = await supabase.storage
        .from(bucket)
        .upload(filePath, fileToUpload, {
          cacheControl: '3600',
          upsert: true
        });

      if (uploadError) {
        console.error(uploadError);
        if (import.meta.env.DEV) console.error(`Supabase Upload Error [Bucket: ${bucket}]:`, uploadError);
        return { url: null, error: uploadError };
      }

      const { data: { publicUrl } } = supabase.storage
        .from(bucket)
        .getPublicUrl(filePath);

      if (!publicUrl) {
        const errMsg = 'Failed to generate public URL';
        if (import.meta.env.DEV) console.warn(errMsg);
        return { url: null, error: new Error(errMsg) };
      }

      return { url: publicUrl, error: null };
    } catch (error) {
      console.error(error);
      if (import.meta.env.DEV) console.error("Critical Upload error:", error);
      return { url: null, error };
    }
  };



  // --- RBAC: Filter Navigation Items (Hooks must be before conditional return) ---
  const userRole = authUser?.role;
  const roleData = useMemo(() => roleForAdmin(userRole), [userRole]);

  const navigationConfig = useMemo(() => {
    const raw = appConfig?.navigation_config ?? appConfig?.nav_config ?? appConfig?.menu_config ?? DEFAULT_NAVIGATION_CONFIG;
    let parsed = raw;

    if (typeof raw === 'string') {
      try {
        parsed = JSON.parse(raw);
      } catch (e) {
        parsed = DEFAULT_NAVIGATION_CONFIG;
      }
    }

    return {
      master: Array.isArray(parsed?.master) ? parsed.master : DEFAULT_NAVIGATION_CONFIG.master,
      inventory: Array.isArray(parsed?.inventory) ? parsed.inventory : DEFAULT_NAVIGATION_CONFIG.inventory,
      reports: Array.isArray(parsed?.reports) ? parsed.reports : DEFAULT_NAVIGATION_CONFIG.reports,
      views: Array.from(new Set([
        ...(Array.isArray(parsed?.views) ? parsed.views : DEFAULT_NAVIGATION_CONFIG.views),
        'DigitalBills',
        'Notifications'
      ])),
      tools: Array.from(new Set([
        ...(Array.isArray(parsed?.tools) ? parsed.tools : DEFAULT_NAVIGATION_CONFIG.tools),
        'DigitalBills',
        'Notifications'
      ]))
    };
  }, [appConfig]);

  const masterDefaultItems = [
    { id: 'Products', label: 'Item Master', icon: <Package size={14} />, shortcut: 'F1' },
    { id: 'Units', label: 'Item Unit Master', icon: <ShoppingCart size={14} /> },
    { id: 'Categories', label: 'Item Main Category', icon: <Grid size={14} />, shortcut: 'F2' },
    { id: 'Subcategories', label: 'Item Sub Category', icon: <Layers size={14} />, shortcut: 'F3' },
    { id: 'Brands', label: 'Brand Master', icon: <Tag size={14} />, shortcut: 'F4' },
    { id: 'HSNMaster', label: 'HSN Master', icon: <Hash size={14} /> },
    { id: 'Departments', label: 'Department Master', icon: <GitBranch size={14} /> },
    { id: 'Accounts', label: 'Account Master', icon: <User size={14} /> },
    { id: 'UserMaster', label: 'User Master', icon: <User size={14} /> },
    { id: 'Banners', label: 'Banner Master', icon: <ImageIcon size={14} /> },
    { id: 'Credits', label: 'Credit Master', icon: <CreditCard size={14} /> },
    { id: 'DeliveryBoys', label: 'Delivery Boy Master', icon: <Truck size={14} /> },
    { id: 'DeliveryCustomers', label: 'Delivery Customer Master', icon: <Users size={14} /> },
    { id: 'Coupons', label: 'Coupon Master', icon: <Tag size={14} /> },
    { id: 'Offers', label: 'Offers Master', icon: <Zap size={14} /> },
    { id: 'Pincodes', label: 'Pincode Master', icon: <MapPin size={14} /> },
    { id: 'Addresses', label: 'Address Master', icon: <MapPin size={14} /> },
    { id: 'WalletMaster', label: 'Wallet Master', icon: <Wallet size={14} /> },
    { id: 'Suppliers', label: 'Supplier Master', icon: <Users size={14} /> },
  ];

  const inventoryDefaultItems = [
    { id: 'Products', label: 'Current Stock & Inventory', icon: <Package size={14} />, shortcut: 'F1' },
    { id: 'StockAlerts', label: 'Low Stock & Expiry Alerts', icon: <AlertTriangle size={14} /> },
    { id: 'StockReduction', label: 'Damage / Expiry / Wastage', icon: <Trash2 size={14} /> },
    { id: 'PurchaseEntry', label: 'Purchase Entry (Stock In)', icon: <ShoppingBag size={14} /> },
    { id: 'StockLogs', label: 'Stock Movement History', icon: <History size={14} /> },
    { id: 'InventoryReconciliation', label: 'Inventory Reconciliation', icon: <RefreshCw size={14} /> },
  ];

  const reportDefaultItems = [
    { id: 'TouchSaleReports', label: 'Touch Sale Reports', icon: <Receipt size={14} /> },
    { id: 'CustomerAnalytics', label: 'Customer Analytics', icon: <Users size={14} /> },
    { id: 'LoyaltyManagement', label: 'Loyalty Management', icon: <Trophy size={14} /> },
    { id: 'ProfitLoss', label: 'Profit & Loss Analysis', icon: <TrendingUp size={14} /> },
    { id: 'Expenses', label: 'Expense Management', icon: <Receipt size={14} /> },
  ];

  const viewDefaultItems = [
    { id: 'Orders', label: 'Orders', icon: <QrCode size={14} />, shortcut: 'F9' },
    { id: 'POS', label: 'Point of Sale', icon: <ShoppingCart size={14} /> },
    { id: 'SelfCheckout', label: 'Self Checkout', icon: <Monitor size={14} /> },
    { id: 'DigitalBills', label: 'Digital Bills', icon: <Receipt size={14} /> },
  ];

  const toolsDefaultItems = [
    { id: 'AppConfig', label: 'Configuration', icon: <Settings size={14} /> },
    { id: 'Notifications', label: 'Push Notifications', icon: <Bell size={14} /> },
    { id: 'DigitalBills', label: 'WhatsApp', icon: <MessageCircle size={14} /> },
    { id: 'StoreItemDisplay', label: 'Store Item Display', icon: <Package size={14} /> },
    { id: 'StoreSubCatDisplay', label: 'Store Sub-Cat Display', icon: <Layers size={14} /> },
    { id: 'StoreMainCatDisplay', label: 'Store Main-Cat Display', icon: <Grid size={14} /> },
    { id: 'TestBluetooth', label: 'Test Bluetooth', icon: <Bluetooth size={14} /> },
    { id: 'GSTCalculator', label: 'GST Calculator', icon: <Calculator size={14} /> },
    { id: 'AI', label: 'AI Assistant', icon: <Bot size={14} /> },
    ...(!isTenantMode && currentUser?.role === 'super_admin'
      ? [{ id: 'CompanyManagement', label: 'Company Management', icon: <Building2 size={14} /> }]
      : []),
  ];

  const masterItems = masterDefaultItems.filter(item =>
    isAllowed(item.id) && (!navigationConfig.master.length || navigationConfig.master.includes(item.id))
  );

  const inventoryItems = inventoryDefaultItems.filter(item =>
    isAllowed(item.id) && (!navigationConfig.inventory.length || navigationConfig.inventory.includes(item.id))
  );

  const reportItemsNav = reportDefaultItems.filter(item =>
    isAllowed(item.id) && (item.id === 'TouchSaleReports' || !navigationConfig.reports.length || navigationConfig.reports.includes(item.id))
  );

  const viewItems = viewDefaultItems.filter(item =>
    isAllowed(item.id) && (!navigationConfig.views.length || navigationConfig.views.includes(item.id))
  );

  const storeItems = [];

  const toolsItems = toolsDefaultItems.filter(item =>
    isAllowed(item.id) && (!navigationConfig.tools.length || navigationConfig.tools.includes(item.id))
  );

  const syncStatusLabel = {
    synced: 'Connected',
    syncing: 'Syncing',
    pending: 'Pending',
    offline: 'Offline',
    error: 'Delayed'
  }[smartSyncStatus.state] || 'Pending';
  const syncStatusColor = smartSyncStatus.state === 'synced'
    ? 'text-emerald-400'
    : smartSyncStatus.state === 'offline' || smartSyncStatus.state === 'error'
      ? 'text-amber-400'
      : 'text-blue-400';
  const refreshActiveView = () => {
    if (isSupabaseMock || !smartSyncScope || !navigator.onLine || loading) return;
    activeSyncResources.forEach(resource => smartSync.invalidateResource(resource));
  };
  const tabLabel = activeTab.replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').replace(/([a-z])([A-Z])/g, '$1 $2');
  const orderAppMode =
    activeTab === 'Orders' &&
    (
      new URLSearchParams(window.location.search).get('mode') === 'app' ||
      window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: fullscreen)').matches
    );

  return (
    customerMode ? (
      <div className="min-h-screen w-full bg-gradient-to-br from-indigo-50 via-white to-purple-50 font-sans antialiased">
        {/* Exit Button for Admin */}
        <button
          onClick={() => setCustomerMode(false)}
          className="absolute top-4 right-4 z-50 flex items-center gap-2 px-4 py-2 bg-slate-800 text-white rounded-lg text-xs font-black uppercase tracking-wider shadow-lg hover:bg-slate-700 transition-all"
        >
          <Minimize2 size={14} />
          Exit Customer Mode
        </button>

        {/* Self Checkout in Full Screen */}
        <Suspense fallback={<ModuleLoadingFallback title="Loading Self Checkout..." />}>
          <SelfCheckoutView products={products} appConfigRows={appConfigRows} inventoryError={inventoryError} />
        </Suspense>
      </div>
    ) : (
      <div className={cn("h-screen flex flex-col font-sans antialiased transition-colors duration-200 overflow-hidden", darkMode ? "bg-neutral-950" : "bg-neutral-50")}>
      {/* --- Top Navigation Bar --- */}
      {!orderAppMode && (
      <header className={cn("border-b z-[100] shadow-sm select-none flex-shrink-0", darkMode ? "bg-neutral-900 border-neutral-800" : "bg-white border-neutral-200")}>
        <div className="max-w-full mx-auto px-3 lg:px-4 min-h-14 py-1.5 flex items-center justify-between">
          <div className="flex min-w-0 items-center gap-3">
            {/* Brand: desktop stays unchanged; mobile matches the reference header */}
            <div className="flex items-center gap-2">
              <div className="hidden lg:flex w-8 h-8 bg-blue-600 rounded-lg items-center justify-center shadow-md">
                <ShoppingBag size={16} className="text-white" />
              </div>
              <button
                type="button"
                onClick={() => setActiveTab(isAllowed('Dashboard') ? 'Dashboard' : 'POS')}
                aria-label="Go to dashboard"
                className="lg:hidden flex items-center gap-2 text-blue-800 dark:text-white"
              >
                <Home size={31} fill="currentColor" strokeWidth={2.5} />
                <span className="text-[21px] font-medium tracking-tight">NM MART</span>
              </button>
              <h1 className="hidden lg:block whitespace-nowrap text-sm font-black text-blue-900 uppercase tracking-tighter">{BRAND_NAME} ADMIN</h1>
            </div>

            {/* Home Button: desktop only; mobile home is beside the brand */}
            <button
              onClick={() => setActiveTab(isAllowed('Dashboard') ? 'Dashboard' : 'POS')}
              className="hidden lg:flex items-center gap-1.5 bg-blue-600 text-white px-3 py-1.5 rounded-md text-xs font-black uppercase tracking-tighter hover:bg-blue-700 transition-all shadow-md"
            >
              <Home size={14} />
              <span>Home</span>
            </button>

            {/* Desktop Navigation Menus (Hidden on Mobile) */}
            <nav className="hidden lg:flex min-w-0 flex-wrap items-center gap-1 ml-1">
              {masterItems.length > 0 && (
                <NavDropdown
                  label="Master"
                  icon={<Monitor size={14} className="mr-1.5" />}
                  items={masterItems}
                  activeTab={activeTab}
                  setActiveTab={setActiveTab}
                />
              )}

              {isAllowed('POS') && (
                <button
                  onClick={() => setActiveTab('POS')}
                  className={cn(
                    "flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-black transition-all whitespace-nowrap uppercase tracking-tighter",
                    activeTab === 'POS' ? "text-blue-700 bg-blue-50" : "text-slate-700 hover:bg-slate-100"
                  )}
                >
                  <ShoppingCart size={14} className="text-slate-500" />
                  <span>Sale Entry</span>
                </button>
              )}
              {isAllowed('SelfCheckout') && (
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => setActiveTab('SelfCheckout')}
                    className={cn(
                      "flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-black transition-all whitespace-nowrap uppercase tracking-tighter",
                      activeTab === 'SelfCheckout' ? "text-indigo-700 bg-indigo-50" : "text-slate-700 hover:bg-slate-100"
                    )}
                  >
                    <Smartphone size={14} className="text-slate-500" />
                    <span>Self Checkout</span>
                  </button>
                  <button
                    onClick={() => {
                      setActiveTab('SelfCheckout');
                      setCustomerMode(true);
                    }}
                    className="flex items-center justify-center w-8 h-8 rounded-md bg-green-600 text-white hover:bg-green-700 transition-all shadow-sm"
                    title="Open Customer Mode (Full Screen)"
                  >
                    <Maximize2 size={14} />
                  </button>
                </div>
              )}

              {inventoryItems.length > 0 && (
                <NavDropdown
                  label="Inventory"
                  icon={<Package size={14} className="mr-1.5" />}
                  items={inventoryItems}
                  activeTab={activeTab}
                  setActiveTab={setActiveTab}
                />
              )}

              {isAllowed('Purchase') && (
                <button
                  onClick={() => setActiveTab('Purchase')}
                  className={cn(
                    "flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-black transition-all whitespace-nowrap uppercase tracking-tighter",
                    activeTab === 'Purchase' ? "text-blue-700 bg-blue-50" : "text-slate-700 hover:bg-slate-100"
                  )}
                >
                  <Package size={14} className="text-slate-500" />
                  <span>Purchase History</span>
                </button>
              )}

              {viewItems.length > 0 && (
                <NavDropdown
                  label="View"
                  icon={<List size={14} className="mr-1.5" />}
                  items={viewItems}
                  activeTab={activeTab}
                  setActiveTab={setActiveTab}
                />
              )}

              {reportItemsNav.length > 0 && (
                <NavDropdown
                  label="Report"
                  icon={<FileText size={14} className="mr-1.5" />}
                  items={reportItemsNav}
                  activeTab={activeTab}
                  setActiveTab={setActiveTab}
                />
              )}

              {storeItems.length > 0 && (
                <NavDropdown
                  label="Store"
                  icon={<Building2 size={14} className="mr-1.5" />}
                  items={storeItems}
                  activeTab={activeTab}
                  setActiveTab={setActiveTab}
                />
              )}

              {isAllowed('Transaction') && (
                <button
                  onClick={() => setActiveTab('Transaction')}
                  className={cn(
                    "flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-black transition-all whitespace-nowrap uppercase tracking-tighter",
                    activeTab === 'Transaction' ? "text-blue-700 bg-blue-50" : "text-slate-700 hover:bg-slate-100"
                  )}
                >
                  <RefreshCw size={14} className="text-slate-500" />
                  <span>Transaction</span>
                </button>
              )}

              {toolsItems.length > 0 && (
                <NavDropdown
                  label="Tools"
                  icon={<Wrench size={14} className="mr-1.5" />}
                  items={[...toolsItems.filter(i => !i.hidden), { id: 'Logout', label: 'LOGOUT SYSTEM', icon: <LogOut size={14} /> }]}
                  activeTab={activeTab}
                  setActiveTab={(tab) => {
                    if (tab === 'Logout') {
                      if (window.confirm("Are you sure you want to Logout?")) {
                        handleLogout();
                      }
                    } else if (tab === 'DatabaseBackup') {
                      handleERPAction(DB_SCHEMA.PRODUCTS.table, ACTION_TYPES.MAINTENANCE_EXPORT, { fileName: 'Full_System_Backup' });
                    } else if (tab === 'ClearCache') {
                      // Immediate cache clear without confirmation
                      handleERPAction(null, ACTION_TYPES.CLEAR_CACHE);
                    } else {
                      setActiveTab(tab);
                    }
                  }}
                />
              )}

              {isAllowed('MRPStripPrinter') && (
                <button
                  onClick={() => setActiveTab('MRPStripPrinter')}
                  className={cn(
                    "flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-black transition-all whitespace-nowrap uppercase tracking-tighter",
                    activeTab === 'MRPStripPrinter' ? "text-blue-700 bg-blue-50" : "text-slate-700 hover:bg-slate-100"
                  )}
                  aria-current={activeTab === 'MRPStripPrinter' ? 'page' : undefined}
                >
                  <Printer size={14} className="text-slate-500" />
                  <span>MRP STRIP</span>
                </button>
              )}
            </nav>
          </div>

          <div className="flex items-center gap-3">
            {isAllowed('Notifications') && (isAuthorizedPushRecipient(currentUser)
              ? <AdminBell key={[currentUser?.id,currentUser?.tenant_id,currentUser?.company_code].join(':')}
                  user={currentUser} onOpen={()=>setActiveTab('Notifications')} unread={notifications.filter(n=>!n.is_read).length}/>
              : <button aria-label="Notifications" onClick={()=>setActiveTab('Notifications')}><Bell size={18}/></button>)}
            {/* Mobile Hamburger Button */}
            <button
              onClick={() => {
                setShowMobileMenu(!showMobileMenu);
                if (!showMobileMenu) setMobileExpandedGroup(null);
              }}
              aria-label={showMobileMenu ? "Close navigation menu" : "Open navigation menu"}
              className="lg:hidden p-3 text-slate-700 border border-slate-300 bg-slate-100 rounded-xl transition-all"
            >
              <Menu size={28} />
            </button>

            <div className="hidden lg:flex items-center gap-1 border-r border-slate-200 pr-3 mr-1">
              <button
                onClick={() => setDarkMode(!darkMode)}
                className="p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-md transition-all"
                title="Toggle Dark Mode"
              >
                {darkMode ? <Sun size={16} /> : <Moon size={16} />}
              </button>
              <button
                onClick={toggleFullscreen}
                className="p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-md transition-all hidden lg:flex"
                title="Toggle Fullscreen"
              >
                <Maximize2 size={16} />
              </button>

            </div>

            {/* Profile Section on Right */}
            <div
              onClick={() => setShowProfileOverlay(true)}
              className="hidden lg:flex shrink-0 items-center gap-2 group cursor-pointer pl-2"
            >
              <div className="w-8 h-8 rounded-full bg-blue-600 flex items-center justify-center text-white shadow-md group-hover:scale-105 transition-transform ring-2 ring-blue-50">
                <User size={16} fill="currentColor" />
              </div>
              <div className="flex flex-col hidden lg:flex">
                <span className="max-w-32 truncate text-xs font-black text-blue-900 uppercase tracking-tighter leading-none">{currentUser?.username || BRAND_NAME}</span>
                <span className="text-[8px] font-black text-slate-800 uppercase tracking-widest leading-tight">
                  {roleData.label}
                </span>
              </div>
            </div>
          </div>
        </div>
      </header>
      )}

      {/* Mobile navigation drawer: overlays the page from the left without pushing dashboard content down */}
      <AnimatePresence initial={false}>
        {showMobileMenu && (
          <>
            <motion.button
              type="button"
              aria-label="Close navigation menu"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowMobileMenu(false)}
              className="fixed inset-0 top-14 z-[900] bg-black/35 lg:hidden"
            />
            <motion.nav
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'tween', duration: 0.22 }}
              className="fixed left-0 top-14 bottom-0 z-[901] w-[min(82vw,320px)] overflow-y-auto overscroll-contain bg-[#e9edf1] border-r border-slate-300 shadow-2xl lg:hidden"
              aria-label="Mobile main navigation"
            >
              <div className="py-1 pb-8">
                {[
                  { key: 'Master', label: 'Master', icon: <Package size={24} />, items: masterItems },
                  { key: 'POS', label: 'Sale Entry', icon: <ShoppingBag size={24} />, direct: 'POS' },
                  { key: 'SelfCheckout', label: 'Self checkout', icon: <ShoppingCart size={24} />, direct: 'SelfCheckout' },
                  { key: 'Inventory', label: 'Inventory', icon: <Package size={24} />, items: inventoryItems },
                  { key: 'Purchase', label: 'Purchase', icon: <ShoppingCart size={24} />, direct: 'Purchase' },
                  { key: 'View', label: 'View', icon: <List size={24} />, items: viewItems },
                  { key: 'Report', label: 'Report', icon: <Flag size={24} />, items: reportItemsNav },
                  { key: 'Store', label: 'Store', icon: <ChevronRight size={24} />, items: storeItems },
                  { key: 'Transaction', label: 'Transaction', icon: <RefreshCw size={24} />, direct: 'Transaction' },
                  { key: 'Tools', label: 'Tools', icon: <Wrench size={24} />, items: toolsItems.filter(item => !item.hidden) },
                  ...(isAllowed('MRPStripPrinter')
                    ? [{ key: 'MRPStripPrinter', label: 'MRP STRIP', icon: <Printer size={24} />, direct: 'MRPStripPrinter' }]
                    : [])
                ].filter(group => group.direct ? isAllowed(group.direct) : group.items?.length).map(group => (
                  <div key={group.key}>
                    <button
                      onClick={() => {
                        if (group.direct) {
                          setActiveTab(group.direct);
                          setShowMobileMenu(false);
                        } else {
                          setMobileExpandedGroup(current => current === group.key ? null : group.key);
                        }
                      }}
                      aria-expanded={group.direct ? undefined : mobileExpandedGroup === group.key}
                      className={cn(
                        "w-full flex items-center justify-between gap-3 px-5 py-[17px] text-left text-[18px] font-normal",
                        (group.direct === activeTab || group.items?.some(item => item.id === activeTab))
                          ? "text-blue-700"
                          : "text-slate-900"
                      )}
                    >
                      <span className="flex items-center gap-3">{group.icon}<span>{group.label}</span></span>
                      {!group.direct && <ChevronDown size={18} className={cn("transition-transform", mobileExpandedGroup === group.key && "rotate-180")} />}
                    </button>
                    {group.items && mobileExpandedGroup === group.key && (
                      <div className="bg-white/70 border-y border-slate-200 py-1">
                        {group.items.map(item => (
                          <button
                            key={item.id}
                            onClick={() => {
                              if (item.id === 'Logout') {
                                if (window.confirm('Are you sure you want to Logout?')) handleLogout();
                                setShowMobileMenu(false);
                              } else if (item.id === 'DatabaseBackup') {
                                handleERPAction(DB_SCHEMA.PRODUCTS.table, ACTION_TYPES.MAINTENANCE_EXPORT, { fileName: 'Full_System_Backup' });
                                setShowMobileMenu(false);
                              } else if (item.id === 'ClearCache') {
                                handleERPAction(null, ACTION_TYPES.CLEAR_CACHE);
                                setShowMobileMenu(false);
                              } else {
                                setActiveTab(item.id);
                                setShowMobileMenu(false);
                              }
                            }}
                            className={cn(
                              "w-full flex items-center gap-3 pl-14 pr-5 py-3 text-left text-sm",
                              activeTab === item.id ? "text-blue-700 font-bold bg-blue-50" : "text-slate-800"
                            )}
                          >
                            {item.icon}<span>{item.label}</span>
                          </button>
                        ))}
                        {group.key === 'Tools' && (
                          <button
                            onClick={() => {
                              if (window.confirm('Are you sure you want to Logout?')) handleLogout();
                              setShowMobileMenu(false);
                            }}
                            className="w-full flex items-center gap-3 pl-14 pr-5 py-3 text-left text-sm text-red-700"
                          >
                            <LogOut size={18} /> Logout
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
                <div className="border-t border-slate-300 mt-1 pt-1">
                  <button
                    onClick={() => { setShowMobileMenu(false); setShowProfileOverlay(true); }}
                    className="w-full flex items-center gap-3 px-5 py-3 text-left text-[17px] font-medium text-blue-700"
                  >
                    <User size={24} /> {BRAND_NAME}
                  </button>
                </div>
              </div>
            </motion.nav>
          </>
        )}
      </AnimatePresence>

      {/* Session Timeout Warning */}
      <AnimatePresence>
        {showTimeoutWarning && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[2000] flex items-center justify-center bg-slate-900/70 backdrop-blur-md p-4"
          >
            <motion.div
              initial={{ scale: 0.9, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.9, y: 20 }}
              className="bg-white rounded-[32px] p-8 flex flex-col items-center gap-6 shadow-2xl border border-slate-200 w-full max-w-md"
            >
              <div className="flex flex-col items-center gap-2">
                <div className="w-20 h-20 bg-amber-100 rounded-3xl flex items-center justify-center">
                  <Clock size={48} className="text-amber-600" />
                </div>
                <h3 className="text-2xl font-black text-slate-800 uppercase tracking-tighter">Session Expiring Soon!</h3>
                <p className="text-slate-500 font-bold text-center">Your session will automatically end in 1 minute due to inactivity!</p>
              </div>

              <div className="flex gap-4 w-full">
                <button
                  onClick={extendSession}
                  className="flex-1 bg-blue-600 text-white py-3 rounded-xl font-black text-sm uppercase tracking-widest flex items-center justify-center gap-2 hover:bg-blue-700 transition-all shadow-lg shadow-blue-200"
                >
                  <RefreshCw size={16} /> Extend Session
                </button>
                <button
                  onClick={handleLogout}
                  className="flex-1 bg-white border-2 border-slate-800 text-slate-800 py-3 rounded-xl font-black text-sm uppercase tracking-widest flex items-center justify-center gap-2 hover:bg-slate-50 transition-all"
                >
                  <LogOut size={16} /> Logout Now
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Profile/Logout Overlay matching User Screenshot */}
      <AnimatePresence>
        {showProfileOverlay && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4"
          >
            <motion.div
              initial={{ scale: 0.9, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.9, y: 20 }}
              className="bg-white/90 rounded-[32px] p-10 flex flex-col items-center gap-8 shadow-2xl border border-white/20 w-full max-w-sm"
            >
              {/* Print QR Button */}
              <button
                onClick={() => window.print()}
                className="flex items-center gap-2 px-4 py-1.5 border border-slate-400 rounded-lg text-slate-700 text-xs font-bold hover:bg-slate-50 transition-all bg-white shadow-sm"
              >
                <QrCode size={14} /> Print QR
              </button>

              {/* Logout/Password Toggle View */}
              {!showChangePassword ? (
                <>
                  {/* Large Logout Icon & Text */}
                  <div className="flex flex-col items-center gap-2">
                    <div className="flex items-center gap-4 text-slate-800">
                      <LogOut size={48} className="stroke-[2.5px]" />
                      <span className="text-5xl font-black tracking-tight">Logout</span>
                    </div>
                  </div>

                  {/* Change Password Toggle Button */}
                  <button
                    onClick={() => setShowChangePassword(true)}
                    className="flex items-center gap-2 px-6 py-2 border border-slate-400 rounded-lg text-slate-700 text-sm font-bold hover:bg-slate-50 transition-all bg-white shadow-sm"
                  >
                    <Key size={14} /> Change Password
                  </button>

                  {/* Action Buttons Row */}
                  <div className="flex gap-4 w-full">
                    <button
                      onClick={() => {
                        handleLogout();
                        setShowProfileOverlay(false);
                      }}
                      className="flex-1 bg-blue-600 text-white py-3 rounded-xl font-black text-sm uppercase tracking-widest flex items-center justify-center gap-2 hover:bg-blue-700 transition-all shadow-lg shadow-blue-200"
                    >
                      <Lock size={14} fill="currentColor" /> Logout
                    </button>
                    <button
                      onClick={() => setShowProfileOverlay(false)}
                      className="flex-1 bg-white border-2 border-slate-800 text-slate-800 py-3 rounded-xl font-black text-sm uppercase tracking-widest flex items-center justify-center gap-2 hover:bg-slate-50 transition-all shadow-sm"
                    >
                      <LogOut size={14} className="rotate-180" /> Cancel
                    </button>
                  </div>
                </>
              ) : (
                /* Change Password Form View */
                <div className="w-full space-y-4">
                  <h3 className="text-xl font-black text-slate-800 text-center uppercase tracking-widest">Change Password</h3>
                  <div className="space-y-3">
                    <input
                      type="password"
                      placeholder="Old Password"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm font-bold outline-none focus:ring-2 focus:ring-blue-500/20"
                      value={passwordForm.old}
                      onChange={e => setPasswordForm({...passwordForm, old: e.target.value})}
                    />
                    <input
                      type="password"
                      placeholder="New Password"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm font-bold outline-none focus:ring-2 focus:ring-blue-500/20"
                      value={passwordForm.new}
                      onChange={e => setPasswordForm({...passwordForm, new: e.target.value})}
                    />
                    <input
                      type="password"
                      placeholder="Confirm New Password"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm font-bold outline-none focus:ring-2 focus:ring-blue-500/20"
                      value={passwordForm.confirm}
                      onChange={e => setPasswordForm({...passwordForm, confirm: e.target.value})}
                    />
                  </div>
                  <div className="flex gap-3">
                    <button
                      onClick={async () => {
                        if (!passwordForm.old || !passwordForm.new || !passwordForm.confirm) return alert("Fill all fields");
                        if (passwordForm.new !== passwordForm.confirm) return alert("Passwords don't match");
                        if (passwordForm.new.length < 8) return alert("New password must be at least 8 characters");

                        try {
                          const { data: authResult, error: authError } = await supabase.auth.getUser();
                          if (authError) throw authError;
                          if (!authResult?.user?.email) throw new Error('The authenticated account email is unavailable.');
                          const { error: verifyError } = await supabase.auth.signInWithPassword({
                            email: authResult.user.email,
                            password: passwordForm.old
                          });
                          if (verifyError) throw new Error('Current password is incorrect.');
                          const { error: updateError } = await supabase.auth.updateUser({ password: passwordForm.new });
                          if (updateError) throw updateError;
                          alert("Password Changed Successfully!");
                          setShowChangePassword(false);
                          setPasswordForm({ old: '', new: '', confirm: '' });
                        } catch (e) {
                          alert("Failed: " + e.message);
                        }
                      }}
                      className="flex-1 bg-blue-600 text-white py-3 rounded-xl font-black text-xs uppercase tracking-widest hover:bg-blue-700 transition-all shadow-lg"
                    >
                      Update
                    </button>
                    <button
                      onClick={() => setShowChangePassword(false)}
                      className="flex-1 bg-slate-100 text-slate-700 py-3 rounded-xl font-black text-xs uppercase tracking-widest hover:bg-slate-200 transition-all"
                    >
                      Back
                    </button>
                  </div>
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* --- Main Dashboard Area --- */}
      {orderAppMode && (
        <header className="z-[100] flex h-14 flex-shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4 shadow-sm">
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-white shadow-md">
              <ShoppingBag size={18} />
            </div>
            <div>
              <p className="text-[9px] font-black uppercase tracking-[0.18em] text-blue-600">NM MART</p>
              <h1 className="text-base font-black text-slate-900">Orders</h1>
            </div>
          </div>
          <button
            type="button"
            onClick={refreshActiveView}
            disabled={loading || smartSyncStatus.state === "offline" || smartSyncStatus.state === "syncing"}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-600 disabled:opacity-50"
            aria-label="Refresh orders"
          >
            <RefreshCw size={16} />
          </button>
        </header>
      )}
      <main className={cn(
        "flex-1 max-w-full mx-auto w-full flex flex-col overflow-y-auto custom-scrollbar min-h-0",
        orderAppMode ? "p-2" : "p-3 md:p-4"
      )}>
        {/* Breadcrumb / Page Title */}
        {!orderAppMode && (
        <div className="mb-3 flex shrink-0 items-center justify-between gap-3 rounded-xl bg-gradient-to-r from-blue-800 via-blue-700 to-blue-600 px-4 py-2.5 text-white shadow-sm">
          <div className="flex min-w-0 items-center gap-3">
            <h2 className="truncate text-base font-bold tracking-tight">{tabLabel}</h2>
            <span className="hidden border-l border-blue-400 pl-3 text-xs text-blue-100 sm:block">{smartSyncScope?.companyCode}</span>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <span className="flex items-center gap-1.5 text-xs font-semibold" role="status">
              <span className={cn('h-2 w-2 rounded-full', smartSyncStatus.state==='synced' && !isSupabaseMock ? 'bg-emerald-300' : 'bg-amber-300')} />
              {isSupabaseMock ? 'Demo' : syncStatusLabel}
            </span>
            <button type="button" aria-label="Refresh store data" title="Refresh store data"
              className="inline-flex items-center gap-2 rounded-lg bg-white/15 p-2 text-xs font-semibold hover:bg-white/25 disabled:opacity-60"
              onClick={refreshActiveView} disabled={isSupabaseMock || !smartSyncScope || loading || ['offline','syncing'].includes(smartSyncStatus.state)}>
              <RefreshCw size={15} className={loading || smartSyncStatus.state==='syncing' ? 'animate-spin' : ''}/>
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </div>
        </div>
        )}

        {/* Tab Content Rendering */}
        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 5 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -5 }}
            transition={{ duration: 0.1 }}
            className="flex-1 flex flex-col min-h-0"
          >
            <Suspense fallback={<ModuleLoadingFallback title={`Loading ${activeTab}...`} />}>
              {renderTabContent(activeTab, {
                  activeTab, setActiveTab, currentUser,
                  isAllowed, isTenantMode, reportStatus, reportReady, reportZone, counterCart, setCounterCart, purchaseDraftIds, setPurchaseDraftIds,
                  stats, appConfig, appConfigRows, appConfigLoadError, banners, categories, subcategories, brands, products, orders, orderItems: orderItems || [], users, coupons, dataReady: hasLoadedInitialDataRef.current, loading, inventoryError,
                  offers, pincodes, homeConfig, walletTx, wallets, addresses, cart, wishlist, adminUsers, credits, deliveryBoys, deliveryCustomers,
                  purchases, departments, units, accounts, inventoryLogs, expenses, festivals, previewFestival, activeFestival,
                  loyaltyPoints, loyaltyTransactions, loyaltyTiers, hsnMaster,
                  setAppConfig, setAppConfigRows, setBanners, setCategories, setSubcategories, setBrands, setProducts, setOrders, setOrderItems: setOrderItems || (() => {}), setUsers, setCoupons,
                  setAdminUsers, setCredits, setDeliveryBoys, setDeliveryCustomers, setPurchases, setDepartments, setUnits, setAccounts,
                  setFestivals, setPreviewFestival, setLoyaltyPoints, setLoyaltyTransactions, setLoyaltyTiers,
                  uploadImage, fetchInitialData, setLoading,
                  customerMode, setCustomerMode
                })}
            </Suspense>
          </motion.div>
        </AnimatePresence>
      </main>

      {/* --- Footer Status Bar --- */}
      {!orderAppMode && (
      <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 bg-slate-900 px-4 py-2 text-xs font-medium text-slate-200">
        <span className="flex items-center gap-2" title={smartSyncStatus.error || undefined}>
          <Circle size={8} fill="currentColor" className={isSupabaseMock?'text-amber-400':syncStatusColor}/>
          {isSupabaseMock ? 'Demo data' : 'Supabase · '+syncStatusLabel}
          {!isSupabaseMock && smartSyncStatus.lastSyncedAt && <span className="hidden text-slate-300 md:inline">
            Last refresh {new Date(smartSyncStatus.lastSyncedAt).toLocaleTimeString('en-IN')}
          </span>}
        </span>
        <span>{Number(stats.products || 0).toLocaleString('en-IN')} products loaded</span>
        <span className="hidden text-blue-200 sm:inline">{BRAND_NAME} · {smartSyncScope?.companyCode}</span>
      </footer>
      )}
      </div>
    )
  );
}

function TestBluetoothView() {
  const [status, setStatus] = useState('Ready to test');
  const [deviceName, setDeviceName] = useState('');
  const [busy, setBusy] = useState(false);
  const handleSearch = async () => {
    setDeviceName('');
    if (!window.isSecureContext) {
      setStatus('Bluetooth discovery requires a secure HTTPS connection (localhost is also allowed).');
      return;
    }
    if (!navigator.bluetooth || typeof navigator.bluetooth.requestDevice !== 'function') {
      setStatus('This browser does not expose Web Bluetooth. Try a supported desktop Chromium browser; iOS browsers generally do not support Web Bluetooth.');
      return;
    }
    setBusy(true);
    setStatus('Waiting for you to choose a nearby Bluetooth device…');
    try {
      const device = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: [] });
      setDeviceName(device.name || 'Unnamed Bluetooth device');
      setStatus('Device discovery succeeded. No connection or printer protocol has been tested.');
    } catch (error) {
      if (error?.name === 'NotFoundError') {
        setStatus('No device was selected.');
      } else if (error?.name === 'NotAllowedError' || error?.name === 'SecurityError') {
        setStatus('Bluetooth permission was denied or blocked by browser policy.');
      } else if (error?.name === 'NotSupportedError') {
        setStatus('This device or browser does not support the requested Bluetooth discovery.');
      } else {
        setStatus(`Bluetooth discovery failed: ${error?.message || 'Unknown browser error.'}`);
      }
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-6 shadow-sm md:p-10">
      <div className="flex items-center gap-3">
        <Bluetooth size={28} className="text-blue-600" />
        <div>
          <h1 className="text-2xl font-bold text-slate-800">Bluetooth Device Test</h1>
          <p className="text-sm text-slate-500">Discovery is requested only after you press the button.</p>
        </div>
      </div>
      <button type="button" onClick={handleSearch} disabled={busy} className="rounded-lg bg-blue-600 px-5 py-3 font-semibold text-white disabled:opacity-50">
        {busy ? 'Waiting…' : 'Find Bluetooth Device'}
      </button>
      {deviceName && <p className="text-sm text-slate-700">Discovered device: <strong>{deviceName}</strong></p>}
      <p role="status" aria-live="polite" className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">{status}</p>
      <p className="text-xs text-amber-700">Discovery is not a connection or a print test. Browser support, iPhone limitations, and printer protocols vary.</p>
    </div>
  );
}

function StoreDisplaySelectionView({
  kind,
  title,
  sourceItems = [],
  categories = [],
  subcategories = [],
  currentUser,
  dataReady = false
}) {
  const [items, setItems] = useState([]);
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [subcategoryId, setSubcategoryId] = useState('');
  const [status, setStatus] = useState('Waiting for store records to load.');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const savedIdsRef = useRef(new Set());
  const key = `store_display_${kind}`;
  const idOf = (item) => String(item.id);
  const nameOf = (item) => item.name
    || item.product_name
    || item.item_name
    || item.itname
    || item.category_name
    || item.subcategory_name
    || `Record ${item.id}`;
  const categoryNameOf = (item) => (
    item.category_name
    || item.itc
    || categories.find((category) => String(category.id) === String(item.category_id))?.name
    || ''
  );
  const subcategoryNameOf = (item) => (
    item.subcategory_name
    || item.sub_category_name
    || subcategories.find((subcategory) => String(subcategory.id) === String(item.subcategory_id))?.name
    || ''
  );

  const load = useCallback(async () => {
    if (!dataReady) return;
    setLoading(true);
    setStatus('Loading records and saved selection…');
    try {
      if (!currentUser?.tenant_id || !currentUser?.company_code) {
        throw new Error('Company and tenant context are missing. Sign in again before managing store display.');
      }
      const savedIds = new Set(await loadStoreDisplaySelection(
        supabase,
        {
          tenantId: currentUser.tenant_id,
          companyCode: currentUser.company_code
        },
        key
      ));
      const records = (Array.isArray(sourceItems) ? sourceItems : [])
        .filter((item) => item && item.id != null);
      savedIdsRef.current = savedIds;
      setItems(records.map((item) => ({ ...item, isSelected: savedIds.has(idOf(item)) })));
      setStatus(`Loaded ${records.length} records. ${savedIds.size} saved selections restored.`);
    } catch (error) {
      if (import.meta.env.DEV) {
        console.error('[Store Display persistence error]', {
          table: error.table || DB_SCHEMA.HOME_CONFIG.table,
          operation: error.operation || 'select',
          key,
          tenantId: currentUser?.tenant_id ?? null,
          companyCode: currentUser?.company_code ?? null,
          code: error.code || null,
          message: error.message || 'Unknown database error',
          details: error.details || null,
          hint: error.hint || null,
          status: error.status || null
        });
      }
      setStatus(`Load failed: ${error.message || 'Unable to load store records.'}`);
      toast.error(`Could not load ${title}: ${error.message || 'Unknown database error'}`);
    } finally {
      setLoading(false);
    }
  }, [
    categories,
    currentUser?.company_code,
    currentUser?.tenant_id,
    dataReady,
    key,
    sourceItems,
    subcategories,
    title
  ]);

  useEffect(() => {
    setItems([]);
    savedIdsRef.current = new Set();
    setSearch('');
    setCategoryId('');
    setSubcategoryId('');
  }, [kind, currentUser?.company_code, currentUser?.tenant_id]);

  useEffect(() => {
    if (dataReady) load();
  }, [dataReady, load]);

  const toggle = (id) => setItems((previous) => previous.map((item) => (
    idOf(item) === String(id) ? { ...item, isSelected: !item.isSelected } : item
  )));
  const availableSubcategories = subcategories.filter((subcategory) => (
    !categoryId || String(subcategory.category_id) === categoryId
  ));
  const filtered = items.filter((item) => {
    const query = search.trim().toLowerCase();
    const categoryMatch = !categoryId || String(item.category_id) === categoryId
      || (kind === 'main_category' && idOf(item) === categoryId);
    const subcategoryMatch = !subcategoryId || String(item.subcategory_id) === subcategoryId
      || (kind === 'subcategory' && idOf(item) === subcategoryId);
    const searchable = [
      nameOf(item),
      item.barcode,
      item.item_code,
      item.code,
      categoryNameOf(item),
      subcategoryNameOf(item)
    ].filter(Boolean).join(' ').toLowerCase();
    return categoryMatch && subcategoryMatch && (!query || searchable.includes(query));
  });
  const selectAll = (selected) => {
    const ids = new Set(filtered.map(idOf));
    setItems((previous) => previous.map((item) => (
      ids.has(idOf(item)) ? { ...item, isSelected: selected } : item
    )));
  };
  const save = async () => {
    setSaving(true);
    setStatus('Saving selection to Supabase…');
    try {
      if (isSupabaseMock) throw new Error('Supabase is in mock mode; selection was not saved.');
      if (!currentUser?.tenant_id || !currentUser?.company_code) {
        throw new Error('Company and tenant context are required to save this selection.');
      }
      const selectedIds = await saveStoreDisplaySelection(supabase, {
        scope: {
          tenantId: currentUser.tenant_id,
          companyCode: currentUser.company_code
        },
        key,
        title,
        selectedIds: items.filter((item) => item.isSelected).map(idOf),
        updatedBy: currentUser.id || currentUser.user_id || null
      });
      savedIdsRef.current = new Set(selectedIds);
      setStatus(`Saved successfully. ${selectedIds.length} records selected.`);
      toast.success(`${title} selection saved`);
    } catch (error) {
      if (import.meta.env.DEV) {
        console.error('[Store Display persistence error]', {
          table: error.table || DB_SCHEMA.HOME_CONFIG.table,
          operation: error.operation || 'unknown',
          key,
          tenantId: currentUser?.tenant_id ?? null,
          companyCode: currentUser?.company_code ?? null,
          code: error.code || null,
          message: error.message || 'Unknown database error',
          details: error.details || null,
          hint: error.hint || null,
          status: error.status || null
        });
      }
      setStatus(`Save failed: ${error.message || 'Unable to save selection.'}`);
      toast.error(`Could not save ${title}: ${error.message || 'Unknown database error'}`);
    } finally {
      setSaving(false);
    }
  };
  const cancel = () => {
    setItems((previous) => previous.map((item) => ({
      ...item,
      isSelected: savedIdsRef.current.has(idOf(item))
    })));
    setSearch('');
    setCategoryId('');
    setSubcategoryId('');
    setStatus('Unsaved changes cancelled. Previously saved selections restored.');
  };
  const selectedCount = items.filter((item) => item.isSelected).length;

  return (
    <div className="flex h-[calc(100vh-12rem)] min-h-[420px] flex-col">
      <div className="flex flex-1 flex-col gap-4 overflow-hidden rounded-xl border border-slate-200 bg-white p-4 shadow-sm md:p-6">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-blue-600">NM Mart · Store Display</p>
          <h1 className="text-2xl font-bold text-slate-800">{title}</h1>
          <p className="mt-1 text-sm text-slate-500">
            Saved selections are stored in this tenant&apos;s home configuration. The customer-facing storefront in this project does not currently read these selection keys.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search name, code, or barcode…"
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            aria-label="Search store records"
          />
          {kind !== 'main_category' && (
            <select
              value={categoryId}
              onChange={(event) => {
                setCategoryId(event.target.value);
                setSubcategoryId('');
              }}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              aria-label="Filter by main category"
            >
              <option value="">All main categories</option>
              {categories.map((category) => (
                <option key={category.id} value={String(category.id)}>{category.name}</option>
              ))}
            </select>
          )}
          {kind === 'item' && (
            <select
              value={subcategoryId}
              onChange={(event) => setSubcategoryId(event.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              aria-label="Filter by subcategory"
            >
              <option value="">All subcategories</option>
              {availableSubcategories.map((subcategory) => (
                <option key={subcategory.id} value={String(subcategory.id)}>{subcategory.name}</option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={load}
            disabled={loading || !dataReady}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold disabled:opacity-50"
          >
            {loading ? 'Loading…' : 'Reload records'}
          </button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
          <span>{selectedCount} selected · {filtered.length} shown</span>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => selectAll(true)} disabled={!filtered.length || loading} className="rounded-lg bg-slate-100 px-3 py-2 font-semibold disabled:opacity-50">
              Select all shown
            </button>
            <button type="button" onClick={() => selectAll(false)} disabled={!filtered.length || loading} className="rounded-lg bg-slate-100 px-3 py-2 font-semibold disabled:opacity-50">
              Clear shown
            </button>
            <button type="button" onClick={() => selectAll(false)} disabled={!items.length || loading} className="rounded-lg bg-slate-100 px-3 py-2 font-semibold disabled:opacity-50">
              Clear selection
            </button>
          </div>
        </div>
        <div className="flex-1 overflow-auto border-t border-slate-100 pt-3">
          {loading && <p className="p-8 text-center text-sm text-slate-500">Loading records and saved selection…</p>}
          {!loading && items.length === 0 && dataReady && (
            <p className="p-8 text-center text-sm text-slate-500">No records are available for this company.</p>
          )}
          {!loading && filtered.length === 0 && items.length > 0 && (
            <p className="p-8 text-center text-sm text-slate-500">No records match these filters.</p>
          )}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.map((item) => {
              const code = item.barcode || item.item_code || item.code || item.sku;
              return (
                <label key={idOf(item)} className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 p-3 hover:bg-slate-50">
                  <input type="checkbox" checked={Boolean(item.isSelected)} onChange={() => toggle(item.id)} className="mt-0.5 h-4 w-4" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-slate-800">{nameOf(item)}</span>
                    {kind === 'item' && (
                      <span className="mt-1 block text-xs text-slate-500">
                        Code: {code || '—'} · {categoryNameOf(item) || 'No category'} / {subcategoryNameOf(item) || 'No subcategory'}
                      </span>
                    )}
                    {kind !== 'item' && (
                      <span className="mt-1 block text-xs text-slate-500">
                        {kind === 'subcategory'
                          ? `Main category: ${categories.find((category) => String(category.id) === String(item.category_id))?.name || '—'}`
                          : `Current status: ${item.is_active === false ? 'Inactive' : 'Active'}`}
                      </span>
                    )}
                    <span className={`mt-1 block text-[10px] font-bold uppercase ${item.isSelected ? 'text-blue-700' : 'text-slate-400'}`}>
                      {item.isSelected ? 'Selected for store display' : 'Not selected'}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        </div>
        <div className="flex flex-col justify-between gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center">
          <p role="status" aria-live="polite" className="text-xs text-slate-600">{status}</p>
          <div className="flex gap-2">
            <button type="button" onClick={cancel} disabled={saving || loading} className="rounded-lg bg-slate-500 px-4 py-2 text-sm text-white disabled:opacity-50">Cancel</button>
            <button type="button" onClick={save} disabled={saving || loading || !dataReady} className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-bold text-white disabled:opacity-50">
              {saving ? 'Saving…' : 'Save selection'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function FreeThemeControlView({ currentUser, isTenantMode }) {
  const [publishedTheme, setPublishedTheme] = useState(null);
  const [baseTheme, setBaseTheme] = useState(null);
  const [draftTheme, setDraftTheme] = useState(null);
  const [hasSavedDraft, setHasSavedDraft] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const editableKeys = [
    'primaryColor', 'secondaryColor', 'backgroundColor', 'textColor',
    'highlightColor', 'accentColor', 'fontFamily', 'headingFont', 'bodyFont',
    'fontSizeBase', 'letterSpacing', 'lineHeight', 'bannerRadius', 'cardRadius',
    'buttonRadius', 'categoryCardStyle', 'bannerTextPosition', 'bannerCtaStyle',
    'productCardStyle', 'headerStyle', 'footerStyle', 'buttonStyle',
    'animationSpeed', 'shadowStyle', 'announcementText', 'announcementVisible',
    'animationsEnabled'
  ];
  const fonts = ['Inter', 'Roboto', 'Open Sans', 'Lato', 'Poppins', 'Montserrat', 'Raleway', 'Playfair Display', 'Oswald', 'Ubuntu', 'Merriweather'];
  const styles = {
    categoryCardStyle: ['soft', 'glass', 'bold'],
    bannerTextPosition: ['left', 'center', 'right'],
    bannerCtaStyle: ['solid', 'outline', 'pill'],
    productCardStyle: ['compact', 'premium', 'offer'],
    headerStyle: ['classic', 'minimal', 'modern', 'centered'],
    footerStyle: ['simple', 'detailed', 'modern'],
    buttonStyle: ['flat', 'gradient', 'outline', 'shadow'],
    animationSpeed: ['slow', 'normal', 'fast'],
    shadowStyle: ['none', 'soft', 'bold', 'glow']
  };
  const numberRanges = {
    fontSizeBase: [10, 22, 1],
    lineHeight: [1, 2, 0.1],
    bannerRadius: [0, 32, 1],
    cardRadius: [0, 32, 1],
    buttonRadius: [0, 32, 1]
  };

  const invokeControl = async (payload) => {
    const { data, error: invokeError } = await supabase.functions.invoke('admin-ai-control', { body: payload });
    if (invokeError) {
      let details = null;
      try {
        details = await invokeError.context?.clone?.().json();
      } catch {
        details = null;
      }
      throw new Error(details?.error || invokeError.message || 'Theme backend request failed.');
    }
    if (!data || data.error) throw new Error(data?.error || 'Theme backend returned an empty response.');
    return data;
  };

  const loadTheme = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await invokeControl({ action: 'load_theme' });
      const published = result.publishedTheme || {};
      const draft = result.draftTheme || published;
      setPublishedTheme(published);
      setBaseTheme(draft);
      setDraftTheme(draft);
      setHasSavedDraft(Boolean(result.hasDraft));
      setNotice(result.hasDraft ? 'Saved draft loaded from Supabase.' : 'Published theme loaded from Supabase.');
    } catch (failure) {
      if (import.meta.env.DEV) console.error('[Free Theme Control]', { operation: 'load_theme', message: failure.message });
      setError(failure.message || 'Could not load the theme.');
      setNotice('');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadTheme(); }, [loadTheme]);

  const changes = Object.fromEntries(editableKeys
    .filter((key) => baseTheme && draftTheme && JSON.stringify(baseTheme[key]) !== JSON.stringify(draftTheme[key]))
    .map((key) => [key, draftTheme[key]]));
  const changeCount = Object.keys(changes).length;
  const isDirty = changeCount > 0;
  const canPublish = hasSavedDraft && !isDirty && !busy && !loading;

  const updateValue = (key, value) => {
    setDraftTheme((previous) => ({ ...previous, [key]: value }));
    setNotice('');
    setError('');
  };

  const saveDraft = async () => {
    if (!isDirty || changeCount > 12 || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await invokeControl({ action: 'save_draft', changes });
      setBaseTheme(result.theme);
      setDraftTheme(result.theme);
      setHasSavedDraft(true);
      setNotice('Draft saved and verified by Supabase. It is not published.');
    } catch (failure) {
      if (import.meta.env.DEV) console.error('[Free Theme Control]', { operation: 'save_draft', message: failure.message });
      setError(failure.message || 'Could not save the theme draft.');
    } finally {
      setBusy(false);
    }
  };

  const publishDraft = async () => {
    if (!canPublish || !window.confirm('Publish this website theme globally? The Android app will not change.')) return;
    setBusy(true);
    setError('');
    try {
      const result = await invokeControl({ action: 'publish_draft' });
      setPublishedTheme(result.theme);
      setNotice('Website theme published and verified by Supabase. Android is unchanged.');
    } catch (failure) {
      if (import.meta.env.DEV) console.error('[Free Theme Control]', { operation: 'publish_draft', message: failure.message });
      setError(failure.message || 'Could not publish the theme.');
    } finally {
      setBusy(false);
    }
  };

  const saveSahayakTheme = async (targetTheme) => {
    if (isTenantMode || currentUser?.role !== 'super_admin') {
      throw new Error('Only a platform super-admin can save the global website theme.');
    }
    if (!baseTheme || busy || loading) throw new Error('Theme settings are not ready to save.');
    const changes = buildThemeDraftChanges(baseTheme, targetTheme, editableKeys);
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await invokeControl({ action: 'save_draft', changes });
      setBaseTheme(result.theme);
      setDraftTheme(result.theme);
      setHasSavedDraft(true);
      setNotice('NM Sahayak proposal saved and verified as a draft. It is not published.');
      return result.theme;
    } catch (failure) {
      if (import.meta.env.DEV) console.error('[NM Sahayak Theme Save]', { message: failure.message });
      setError(failure.message || 'Could not save the NM Sahayak proposal.');
      throw failure;
    } finally {
      setBusy(false);
    }
  };

  const renderPreview = (label, theme) => (
    <div className="rounded-lg border border-slate-200 bg-white p-3">
      <p className="mb-2 text-xs font-bold uppercase text-slate-500">{label}</p>
      <div className="rounded-lg p-4" style={{ backgroundColor: theme?.backgroundColor || '#F8FAFC', color: theme?.textColor || '#111827' }}>
        <p className="font-semibold" style={{ fontFamily: theme?.headingFont || theme?.fontFamily || 'Inter', letterSpacing: theme?.letterSpacing || '0em' }}>NM Mart</p>
        {theme?.announcementVisible && <p className="mt-1 text-xs">{theme?.announcementText}</p>}
        <button type="button" className="mt-3 rounded px-3 py-1 text-xs font-semibold text-white" style={{ backgroundColor: theme?.primaryColor || '#155EEF', borderRadius: `${theme?.buttonRadius ?? 8}px`, boxShadow: theme?.shadowStyle === 'none' ? 'none' : undefined }}>Sample button</button>
        <div className="mt-3 rounded border p-2 text-xs" style={{ borderRadius: `${theme?.cardRadius ?? 12}px`, borderColor: theme?.highlightColor || '#DBEAFE', backgroundColor: theme?.secondaryColor || '#EFF6FF' }}>Sample product card · {theme?.productCardStyle || 'compact'}</div>
        <p className="mt-2 text-xs" style={{ fontFamily: theme?.bodyFont || theme?.fontFamily || 'Inter', fontSize: `${theme?.fontSizeBase || 14}px`, lineHeight: theme?.lineHeight || 1.5, letterSpacing: theme?.letterSpacing || '0em' }}>Theme-token preview · {theme?.headerStyle || 'classic'} header · {theme?.footerStyle || 'simple'} footer</p>
      </div>
    </div>
  );

  const renderSetting = (key, label) => {
    const value = draftTheme?.[key];
    if (key.endsWith('Color')) {
      return <label key={key} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 text-sm"><span>{label}</span><input type="color" value={/^#[0-9a-f]{6}$/i.test(value || '') ? value : '#155EEF'} onChange={(event) => updateValue(key, event.target.value.toUpperCase())} aria-label={label} className="h-9 w-12" /></label>;
    }
    if (['fontFamily', 'headingFont', 'bodyFont'].includes(key)) {
      return <label key={key} className="space-y-1 text-sm"><span className="font-medium">{label}</span><select value={value || 'Inter'} onChange={(event) => updateValue(key, event.target.value)} className="w-full rounded-lg border border-slate-300 p-2">{fonts.map((font) => <option key={font}>{font}</option>)}</select></label>;
    }
    if (styles[key]) {
      return <label key={key} className="space-y-1 text-sm"><span className="font-medium">{label}</span><select value={value || styles[key][0]} onChange={(event) => updateValue(key, event.target.value)} className="w-full rounded-lg border border-slate-300 p-2">{styles[key].map((option) => <option key={option}>{option}</option>)}</select></label>;
    }
    if (numberRanges[key]) {
      const [min, max, step] = numberRanges[key];
      return <label key={key} className="space-y-1 text-sm"><span className="font-medium">{label}: {value ?? min}</span><input type="range" min={min} max={max} step={step} value={value ?? min} onChange={(event) => updateValue(key, Number(event.target.value))} className="w-full" /></label>;
    }
    if (key === 'letterSpacing') {
      const options = ['0em', '0.01em', '0.02em', '0.04em', '0.06em'];
      return <label key={key} className="space-y-1 text-sm"><span className="font-medium">{label}</span><select value={options.includes(value) ? value : '0em'} onChange={(event) => updateValue(key, event.target.value)} className="w-full rounded-lg border border-slate-300 p-2">{options.map((option) => <option key={option}>{option}</option>)}</select></label>;
    }
    if (key === 'announcementText') {
      return <label key={key} className="space-y-1 text-sm"><span className="font-medium">{label}</span><input value={value || ''} maxLength={240} onChange={(event) => updateValue(key, event.target.value)} className="w-full rounded-lg border border-slate-300 p-2" /></label>;
    }
    return <label key={key} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(value)} onChange={(event) => updateValue(key, event.target.checked)} />{label}</label>;
  };

  const colorLabels = [
    ['primaryColor', 'Primary'], ['secondaryColor', 'Secondary'], ['backgroundColor', 'Background'],
    ['textColor', 'Text'], ['highlightColor', 'Highlight'], ['accentColor', 'Accent']
  ];
  const fontLabels = [['fontFamily', 'Default font'], ['headingFont', 'Heading font'], ['bodyFont', 'Body font']];

  return (
    <div className="mx-auto flex h-[calc(100vh-12rem)] min-h-[520px] max-w-6xl flex-col gap-4 overflow-y-auto rounded-xl border border-slate-200 bg-white p-4 shadow-sm md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div><h1 className="text-2xl font-bold text-slate-800">Free Theme Control Center</h1><p className="text-sm text-slate-500">Manual website theme controls · platform super-admin access required</p></div>
        <button type="button" onClick={loadTheme} disabled={loading || busy} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold disabled:opacity-50">{loading ? 'Loading…' : 'Reload from Supabase'}</button>
      </div>
      <NmSahayakPanel
        currentUser={currentUser}
        isAuthorized={!isTenantMode && currentUser?.role === 'super_admin'}
        currentTheme={draftTheme}
        canSave={!loading && !busy && Boolean(baseTheme) && !isTenantMode && currentUser?.role === 'super_admin'}
        onApproveProposal={(changes) => saveSahayakTheme({ ...draftTheme, ...changes })}
        onRestoreTheme={saveSahayakTheme}
      />
      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</p>}
      {!loading && draftTheme && (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(280px,0.8fr)]">
          <div className="space-y-5">
            <fieldset disabled={busy || loading} className="space-y-5 disabled:opacity-70">
            <section className="space-y-3"><h2 className="font-bold">Colors</h2><div className="grid gap-3 sm:grid-cols-2">{colorLabels.map(([key, label]) => renderSetting(key, label))}</div></section>
            <section className="space-y-3"><h2 className="font-bold">Typography</h2><div className="grid gap-3 sm:grid-cols-2">{fontLabels.map(([key, label]) => renderSetting(key, label))}{renderSetting('fontSizeBase', 'Base font size')}{renderSetting('lineHeight', 'Line height')}{renderSetting('letterSpacing', 'Letter spacing')}</div></section>
            <section className="space-y-3"><h2 className="font-bold">Buttons, cards and layout</h2><div className="grid gap-3 sm:grid-cols-2">{[
              ['buttonStyle', 'Button style'], ['buttonRadius', 'Button radius'],
              ['categoryCardStyle', 'Category card style'], ['productCardStyle', 'Product card style'],
              ['cardRadius', 'Card radius'], ['bannerRadius', 'Banner radius'],
              ['bannerTextPosition', 'Banner text position'], ['bannerCtaStyle', 'Banner button style'],
              ['headerStyle', 'Header style'], ['footerStyle', 'Footer style'],
              ['animationSpeed', 'Animation speed'], ['shadowStyle', 'Shadow style']
            ].map(([key, label]) => renderSetting(key, label))}</div></section>
            <section className="space-y-3"><h2 className="font-bold">Announcement</h2>{renderSetting('announcementText', 'Announcement text')}<div className="flex flex-wrap gap-5">{renderSetting('announcementVisible', 'Show announcement')}{renderSetting('animationsEnabled', 'Enable animations')}</div></section>
            </fieldset>
            <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
              <button type="button" onClick={saveDraft} disabled={!isDirty || changeCount > 12 || busy} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Working…' : 'Save draft'}</button>
              <button type="button" onClick={publishDraft} disabled={!canPublish} className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Publish saved draft</button>
              <button type="button" onClick={() => { setDraftTheme(baseTheme); setError(''); setNotice('Unsaved changes discarded.'); }} disabled={!isDirty || busy} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold disabled:opacity-50">Discard unsaved edits</button>
              <span className="text-xs text-slate-500">{changeCount} changed; maximum 12 per save.</span>
            </div>
            <p className="text-xs text-slate-500">Save and publish require the authenticated Edge Function to be deployed. No deployment or production write is performed by this code change.</p>
          </div>
          <aside className="space-y-3"><h2 className="font-bold">Token preview (not full storefront)</h2>{renderPreview('Published website', publishedTheme)}{renderPreview(isDirty ? 'Unsaved local preview' : hasSavedDraft ? 'Saved draft preview' : 'Draft preview', draftTheme)}<p className="text-xs text-slate-500">Website only. Android, banners, offers, products, and unrelated configuration are unchanged.</p></aside>
        </div>
      )}
      {!loading && !draftTheme && !error && <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-600">No theme loaded. Verify the Edge Function deployment and active super-admin session.</p>}
    </div>
  );
}

function TransactionView({ users, fetchInitialData, currentUser }) {
  const [showForm, setShowForm] = useState(false);
  const [fromDate, setFromDate] = useState(new Date().toISOString().split('T')[0]);
  const [toDate, setToDate] = useState(new Date().toISOString().split('T')[0]);
  const [searchTerm, setSearchTerm] = useState('');
  const [reportData, setReportData] = useState([]);
  const [isGenerating, setIsGenerating] = useState(false);

  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(20);

  const filteredData = useMemo(() => {
    return reportData.filter(row =>
      (row.ledgerName || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (row.vNo || '').toLowerCase().includes(searchTerm.toLowerCase())
    );
  }, [reportData, searchTerm]);

  const totalPages = Math.ceil(filteredData.length / rowsPerPage);
  const paginatedData = filteredData.slice((currentPage - 1) * rowsPerPage, currentPage * rowsPerPage);

  // Form States matching Screenshot 2
  const [formData, setFormData] = useState({
    type: 'Receipt',
    date: new Date().toISOString().split('T')[0],
    account: 'Not Selected',
    items: []
  });

  const [currentItem, setCurrentItem] = useState({ party_id: '', name: '', amount: '', remarks: '' });
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleShow = async () => {
    setIsGenerating(true);
    try {
      const transactions = await dbSync.fetch(DB_SCHEMA.WALLET_TRANSACTIONS.table, {
        order: { column: 'created_at', ascending: false }
      });

      const mapped = (transactions || []).map(tx => {
        const user = users.find(u => u.id === tx.user_id);
        return {
          id: tx.id,
          date: new Date(tx.created_at).toLocaleDateString(),
          vNo: tx.id.substring(0, 8).toUpperCase(),
          type: tx.type === 'credit' ? 'CR' : 'DR',
          time: new Date(tx.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          ledgerName: user ? (user.name || user.mobile) : 'Unknown',
          dr: tx.type === 'debit' ? parseFloat(tx.amount) : 0,
          cr: tx.type === 'credit' ? parseFloat(tx.amount) : 0,
        };
      });

      setReportData(mapped);
    } catch (error) {
      console.error("Error fetching transactions:", error);
    } finally {
      setIsGenerating(false);
    }
  };

  useEffect(() => {
    if (!showForm) handleShow();
  }, [fromDate, toDate, showForm]);

  const addItem = () => {
    if (!currentItem.party_id || !currentItem.amount) return alert("Select Party and Enter Amount");
    setFormData({
      ...formData,
      items: [...formData.items, { ...currentItem, amount: parseFloat(currentItem.amount) }]
    });
    setCurrentItem({ party_id: '', name: '', amount: '', remarks: '' });
  };

  const removeItem = (index) => {
    setFormData({ ...formData, items: formData.items.filter((_, i) => i !== index) });
  };

  const totalAmount = formData.items.reduce((sum, i) => sum + i.amount, 0);

  const handleSave = async (isPrint = false) => {
    if (formData.items.length === 0) return alert("Add at least one item");
    setIsSubmitting(true);
    try {
      // Create wallet transactions for each party
      for (const item of formData.items) {
        await handleERPAction(DB_SCHEMA.WALLET_MASTER.table, ACTION_TYPES.WALLET_ADJUST, {
          user_id: item.party_id,
          tenant_id: currentUser?.tenant_id,
          company_code: currentUser?.company_code,
          amount: item.amount,
          type: formData.type === 'Receipt' ? 'credit' : 'debit',
          reason: item.remarks || `${formData.type} Voucher`
        });
      }

      alert(isPrint ? "Transaction Saved & Print Triggered!" : "Transaction Saved Successfully!");
      setShowForm(false);
      fetchInitialData();
    } catch (error) {
      alert("Error: " + error.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCreateNew = () => {
    setShowForm(true);
  };

  if (showForm) {
    return (
      <div className="h-[calc(100vh-12rem)] flex flex-col space-y-4 animate-in fade-in zoom-in-95 duration-300">
        {/* Form Header matching Screenshot 2 */}
        <div className="bg-slate-600 p-3 rounded-t-xl flex justify-between items-center text-white shadow-lg flex-shrink-0">
          <div className="flex items-center gap-2">
            <RefreshCw size={18} />
            <h2 className="text-sm font-black uppercase tracking-widest">Transaction</h2>
          </div>
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-3">
              <span className="text-[10px] font-bold uppercase tracking-widest">Transaction Type</span>
              <select
                value={formData.type}
                onChange={e => setFormData({...formData, type: e.target.value})}
                className="bg-white text-slate-800 rounded px-4 py-1.5 text-xs font-bold outline-none min-w-[200px]"
              >
                <option value="Receipt">Receipt</option>
                <option value="Payment">Payment</option>
                <option value="Contra">Contra</option>
                <option value="Journal">Journal</option>
              </select>
            </div>
          </div>
        </div>

        <div className="flex-1 bg-white p-6 rounded-b-xl border border-slate-200 shadow-sm space-y-6 flex flex-col overflow-hidden">
          {/* Voucher Info */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-12 flex-shrink-0">
            <div className="flex items-center justify-end gap-6">
              <label className="text-xs font-bold text-slate-500 uppercase tracking-widest">Voucher Date</label>
              <input
                type="date"
                value={formData.date}
                onChange={e => setFormData({...formData, date: e.target.value})}
                className="border border-slate-300 rounded-lg px-4 py-1.5 text-xs font-bold outline-none w-48"
              />
            </div>
            <div className="flex items-center gap-6">
              <label className="text-xs font-bold text-slate-500 uppercase tracking-widest">Account</label>
              <select
                value={formData.account}
                onChange={e => setFormData({...formData, account: e.target.value})}
                className="border border-slate-300 rounded-lg px-4 py-1.5 text-xs font-bold outline-none w-48 bg-white"
              >
                <option value="Not Selected">Not Selected</option>
                <option value="Cash">Cash</option>
                <option value="Bank">Bank</option>
              </select>
            </div>
          </div>

          {/* Item Input Row */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end pt-4 flex-shrink-0">
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Party Name</label>
              <select
                value={currentItem.party_id}
                onChange={e => {
                  const u = users.find(user => user.id === e.target.value);
                  setCurrentItem({...currentItem, party_id: e.target.value, name: u?.name || u?.mobile || ''});
                }}
                className="w-full border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold outline-none focus:ring-2 focus:ring-blue-500/10"
              >
                <option value="">Search for Party...</option>
                {users.map(u => <option key={u.id} value={u.id}>{u.name || u.mobile}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Amount</label>
              <input
                type="number"
                value={currentItem.amount}
                onChange={e => setCurrentItem({...currentItem, amount: e.target.value})}
                placeholder="0.00"
                className="w-full border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold outline-none"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Remarks</label>
              <input
                type="text"
                value={currentItem.remarks}
                onChange={e => setCurrentItem({...currentItem, remarks: e.target.value})}
                className="w-full border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold outline-none"
              />
            </div>
            <button
              onClick={addItem}
              className="bg-red-300 text-black px-6 py-2 rounded-lg text-xs font-black uppercase hover:bg-red-400 transition-all flex items-center justify-center gap-2 mb-0.5"
            >
              <PlusCircle size={14} fill="black" /> Add
            </button>
          </div>

          {/* Items Table */}
          <div className="flex-1 overflow-hidden border border-slate-200 rounded-lg flex flex-col">
            <div className="flex-1 overflow-auto">
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 z-10">
                  <tr className="bg-gradient-to-r from-cyan-400/60 via-red-300/60 to-cyan-400/60 backdrop-blur-sm">
                    <th className="px-4 py-2.5 text-[10px] font-black uppercase tracking-widest">Party Name</th>
                    <th className="px-4 py-2.5 text-[10px] font-black uppercase tracking-widest text-right">Amount</th>
                    <th className="px-4 py-2.5 text-[10px] font-black uppercase tracking-widest">Remarks</th>
                    <th className="px-4 py-2.5 text-[10px] font-black uppercase tracking-widest text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {formData.items.map((item, i) => (
                    <tr key={i} className="hover:bg-slate-50 transition-colors">
                      <td className="px-4 py-2 text-xs font-black text-slate-800 uppercase">{item.name}</td>
                      <td className="px-4 py-2 text-xs font-black text-right text-slate-900">{item.amount.toFixed(2)}</td>
                      <td className="px-4 py-2 text-xs font-medium text-slate-500 italic">{item.remarks}</td>
                      <td className="px-4 py-2 text-center">
                        <button onClick={() => removeItem(i)} className="text-red-500 hover:bg-red-50 p-1.5 rounded-lg transition-all">
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {/* Total Row Fixed at bottom of table */}
            <div className="bg-slate-700 text-white font-black flex justify-between px-4 py-2 items-center flex-shrink-0">
               <span className="text-[10px] uppercase tracking-widest">Total Items: {formData.items.length}</span>
               <div className="flex gap-10">
                  <span className="text-[10px] uppercase tracking-widest">Total Amount:</span>
                  <span className="text-xs">₹{totalAmount.toFixed(2)}</span>
               </div>
            </div>
          </div>

          {/* Footer Buttons */}
          <div className="flex justify-between items-center pt-6 border-t border-slate-100 flex-shrink-0">
            <div className="flex gap-3">
              <button
                onClick={() => handleSave(true)}
                disabled={isSubmitting}
                className="bg-blue-600 text-white px-6 py-2 rounded-lg text-xs font-black uppercase hover:bg-blue-700 transition-all shadow-lg"
              >
                Save & Print
              </button>
              <button
                onClick={() => handleSave(false)}
                disabled={isSubmitting}
                className="bg-blue-600 text-white px-8 py-2 rounded-lg text-xs font-black uppercase hover:bg-blue-700 transition-all shadow-lg"
              >
                Save
              </button>
              <button
                onClick={() => setShowForm(false)}
                className="border-2 border-blue-600 text-blue-600 px-8 py-2 rounded-lg text-xs font-black uppercase hover:bg-blue-50 transition-all"
              >
                Cancel
              </button>
            </div>

            <div className="bg-black text-white p-3 rounded-lg min-w-[200px] text-right">
              <div className="flex justify-between items-center gap-8">
                <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">Net Payable :</span>
                <span className="text-xl font-black tracking-tighter">₹{totalAmount.toFixed(2)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-[calc(100vh-12rem)] flex flex-col space-y-4 animate-in fade-in duration-300">
      {/* List View matching User Screenshot 1 */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex flex-wrap justify-between items-center gap-4 flex-shrink-0">
        <div className="flex items-center gap-3">
          <div className="p-1.5 bg-blue-50 rounded text-blue-600">
            <RefreshCw size={18} />
          </div>
          <h2 className="text-sm font-black text-blue-600 uppercase tracking-tighter">Transaction</h2>
        </div>

        <div className="flex flex-1 min-w-[300px] items-center gap-4">
          <div className="flex-1 relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
            <input
              type="text"
              placeholder="Search"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              className="w-full bg-slate-100 border-none rounded-lg pl-9 pr-4 py-1.5 text-xs font-bold outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold text-slate-500 uppercase">From :</span>
            <input
              type="date"
              value={fromDate}
              onChange={e => setFromDate(e.target.value)}
              className="bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs font-bold outline-none"
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold text-slate-500 uppercase">To :</span>
            <input
              type="date"
              value={toDate}
              onChange={e => setToDate(e.target.value)}
              className="bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs font-bold outline-none"
            />
          </div>
        </div>

        <button
          onClick={handleCreateNew}
          className="flex items-center gap-2 px-4 py-1.5 border-2 border-blue-600 text-blue-600 rounded-lg text-xs font-black uppercase hover:bg-blue-50 transition-all shadow-sm"
        >
          <Plus size={14} /> Transaction
        </button>
      </div>

      <div className="flex-1 bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm flex flex-col">
        <div className="flex-1 overflow-auto">
          <table className="w-full text-left border-collapse min-w-[1000px]">
            <thead className="sticky top-0 z-10 bg-white shadow-sm">
              <tr className="border-b border-slate-100 bg-white">
                <th className="px-6 py-4 text-xs font-black text-slate-800 uppercase tracking-tight text-center">Date</th>
                <th className="px-6 py-4 text-xs font-black text-slate-800 uppercase tracking-tight text-center">V No</th>
                <th className="px-6 py-4 text-xs font-black text-slate-800 uppercase tracking-tight text-center">Type</th>
                <th className="px-6 py-4 text-xs font-black text-slate-800 uppercase tracking-tight text-center">Time</th>
                <th className="px-6 py-4 text-xs font-black text-slate-800 uppercase tracking-tight text-center">Ledger Name</th>
                <th className="px-6 py-4 text-xs font-black text-slate-800 uppercase tracking-tight text-center">Dr</th>
                <th className="px-6 py-4 text-xs font-black text-slate-800 uppercase tracking-tight text-center">Cr</th>
                <th className="px-6 py-4 text-xs font-black text-slate-800 uppercase tracking-tight text-center">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {paginatedData.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-6 py-20 text-center text-slate-400 text-xs font-bold uppercase tracking-widest italic">
                    No transactions found
                  </td>
                </tr>
              ) : (
                paginatedData.map((row, index) => (
                  <tr key={index} className="hover:bg-slate-50/50 transition-colors">
                    <td className="px-6 py-3 text-xs font-bold text-slate-600 text-center">{row.date}</td>
                    <td className="px-6 py-3 text-xs font-black text-blue-700 text-center">{row.vNo}</td>
                    <td className="px-6 py-3 text-center">
                      <span className={cn(
                        "text-[9px] font-black px-2 py-0.5 rounded",
                        row.type === 'CR' ? "bg-emerald-100 text-emerald-600" : "bg-red-100 text-red-600"
                      )}>{row.type}</span>
                    </td>
                    <td className="px-6 py-3 text-xs font-medium text-slate-500 text-center">{row.time}</td>
                    <td className="px-6 py-3 text-xs font-black text-slate-800 uppercase text-center">{row.ledgerName}</td>
                    <td className="px-6 py-3 text-xs font-bold text-red-600 text-center">{row.dr > 0 ? row.dr.toFixed(2) : ''}</td>
                    <td className="px-6 py-3 text-xs font-bold text-emerald-600 text-center">{row.cr > 0 ? row.cr.toFixed(2) : ''}</td>
                    <td className="px-6 py-3 text-center">
                      <div className="flex justify-center gap-2">
                        <button className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg transition-all"><Edit2 size={14} /></button>
                        <button className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg transition-all"><Trash2 size={14} /></button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex-shrink-0">
          <PaginationFooter
            currentPage={currentPage}
            totalPages={totalPages}
            rowsPerPage={rowsPerPage}
            setRowsPerPage={setRowsPerPage}
            setCurrentPage={setCurrentPage}
            totalRecords={filteredData.length}
          />
        </div>
      </div>
    </div>
  );
}


function WastageReportView({ products }) {
  const [fromDate, setFromDate] = useState(new Date().toISOString().split('T')[0]);
  const [toDate, setToDate] = useState(new Date().toISOString().split('T')[0]);
  const [reportData, setReportData] = useState([]);
  const [isGenerating, setIsGenerating] = useState(false);

  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(20);

  const filteredData = reportData;
  const totalPages = Math.ceil(filteredData.length / rowsPerPage);
  const paginatedData = filteredData.slice((currentPage - 1) * rowsPerPage, currentPage * rowsPerPage);

  const handleShow = async () => {
    setIsGenerating(true);
    try {
      // Logic for fetching wastage report
      setReportData([]);
    } catch (error) {
      console.error("Error fetching wastage report:", error);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleExcel = async () => {
    if (reportData.length === 0) return alert("No data to export");
    const XLSX = await import('xlsx');
    const ws = XLSX.utils.json_to_sheet(reportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Wastage Report");
    XLSX.writeFile(wb, `Wastage_Report_${fromDate}_to_${toDate}.xlsx`);
  };

  const handlePDF = async () => {
    if (reportData.length === 0) return alert("No data to export");
    const { jsPDF } = await import('jspdf');
    await import('jspdf-autotable');
    const doc = new jsPDF();
    doc.text("Wastage Report", 14, 15);
    doc.text(`Period: ${fromDate} to ${toDate}`, 14, 22);

    const tableColumn = ["Date", "Item Name", "Qty", "Rate", "Amount", "Unit", "Remarks"];
    const tableRows = reportData.map(row => [
      row.date,
      row.itemName,
      row.qty,
      row.rate,
      row.amount,
      row.unit,
      row.remarks
    ]);

    doc.autoTable({
      head: [tableColumn],
      body: tableRows,
      startY: 30,
      theme: 'grid'
    });
    doc.save(`Wastage_Report_${fromDate}_to_${toDate}.pdf`);
  };

  return (
    <div className="h-[calc(100vh-12rem)] flex flex-col space-y-4 animate-in fade-in duration-300">
      {/* Filter Header matching New Screenshot */}
      <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm space-y-6 flex-shrink-0">
        <div className="flex flex-col md:flex-row justify-between items-start gap-4">
          <div className="flex items-center gap-2 text-blue-600 font-black uppercase text-sm">
            <Trash2 size={18} /> Wastage Report
          </div>

          <div className="flex flex-wrap items-center gap-x-8 gap-y-4">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold text-slate-500 uppercase">From Date:</span>
              <input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-bold outline-none" />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold text-slate-500 uppercase">To Date:</span>
              <input type="date" value={toDate} onChange={e => setToDate(e.target.value)} className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-bold outline-none" />
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2">
          <button onClick={handleShow} className="flex items-center gap-2 px-4 py-1.5 border border-blue-600 text-blue-600 rounded-lg text-xs font-black uppercase hover:bg-blue-50 transition-all">
            <Search size={14} /> Show
          </button>
          <button onClick={handleExcel} className="flex items-center gap-2 px-4 py-1.5 border border-blue-600 text-blue-600 rounded-lg text-xs font-black uppercase hover:bg-blue-50 transition-all">
            <FileJson size={14} /> Excel
          </button>
          <button onClick={handlePDF} className="flex items-center gap-2 px-4 py-1.5 border border-blue-600 text-blue-600 rounded-lg text-xs font-black uppercase hover:bg-blue-50 transition-all">
            <Printer size={14} /> PDF
          </button>
        </div>
      </div>

      <div className="flex-1 bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm flex flex-col">
        <div className="flex-1 overflow-auto">
          <table className="w-full text-left border-collapse min-w-[1000px]">
            <thead className="sticky top-0 z-10 bg-slate-50">
              <tr className="border-b border-slate-200">
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest">Date</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest">Item Name</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-center">Qty</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-right">Rate</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-right">Amount</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest">Unit</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest">Remarks</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <tr className="bg-cyan-50/50 font-black text-slate-900 sticky top-[41px] z-[5]">
                <td colSpan={2} className="px-4 py-2.5 text-right text-[10px] uppercase tracking-widest">Total QTY:</td>
                <td className="px-4 py-2.5 text-xs text-center">0</td>
                <td className="px-4 py-2.5 text-xs text-right">0</td>
                <td colSpan={3} />
              </tr>
              {paginatedData.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-20 text-center text-slate-400 text-xs font-bold uppercase tracking-widest italic">
                    No records found
                  </td>
                </tr>
              ) : (
                paginatedData.map((row, index) => (
                  <tr key={index} className="hover:bg-slate-50/50 transition-colors">
                    {/* Rows data */}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex-shrink-0">
          <PaginationFooter
            currentPage={currentPage}
            totalPages={totalPages}
            rowsPerPage={rowsPerPage}
            setRowsPerPage={setRowsPerPage}
            setCurrentPage={setCurrentPage}
            totalRecords={filteredData.length}
          />
        </div>
      </div>
    </div>
  );
}

function RequisitionReportROView({ products }) {
  const [fromDate, setFromDate] = useState(new Date().toISOString().split('T')[0]);
  const [toDate, setToDate] = useState(new Date().toISOString().split('T')[0]);
  const [searchItem, setSearchItem] = useState('');
  const [reportData, setReportData] = useState([]);
  const [isGenerating, setIsGenerating] = useState(false);

  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(20);

  const filteredData = reportData;
  const totalPages = Math.ceil(filteredData.length / rowsPerPage);
  const paginatedData = filteredData.slice((currentPage - 1) * rowsPerPage, currentPage * rowsPerPage);

  const handleShow = async () => {
    setIsGenerating(true);
    try {
      // Logic for fetching Requisition report data
      setReportData([]);
    } catch (error) {
      console.error("Error fetching Requisition report:", error);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleExcel = async () => {
    if (reportData.length === 0) return alert("No data to export");
    const XLSX = await import('xlsx');
    const ws = XLSX.utils.json_to_sheet(reportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Requisition Report");
    XLSX.writeFile(wb, `Requisition_Report_${fromDate}_to_${toDate}.xlsx`);
  };

  return (
    <div className="space-y-4 animate-in fade-in duration-300">
      {/* Filter Header matching Screenshot */}
      <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm space-y-6">
        <div className="flex flex-col md:flex-row justify-between items-start gap-4">
          <div className="flex items-center gap-2 text-blue-600 font-black uppercase text-sm">
            <FileText size={18} /> Requisition Order Report
          </div>

          <div className="flex flex-wrap items-center gap-x-8 gap-y-4">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold text-slate-500 uppercase">From Date:</span>
              <input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-bold outline-none" />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold text-slate-500 uppercase">To Date:</span>
              <input type="date" value={toDate} onChange={e => setToDate(e.target.value)} className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-bold outline-none" />
            </div>
          </div>
        </div>

        <div className="flex justify-between items-center gap-4">
          <div className="flex-1 max-w-md">
            <input
              type="text"
              placeholder="Search for items..."
              value={searchItem}
              onChange={e => setSearchItem(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-bold outline-none"
            />
          </div>
          <div className="flex gap-2">
            <button onClick={handleShow} className="flex items-center gap-2 px-4 py-1.5 border border-blue-600 text-blue-600 rounded-lg text-xs font-black uppercase hover:bg-blue-50 transition-all">
              <Search size={14} /> Show
            </button>
            <button onClick={handleExcel} className="flex items-center gap-2 px-4 py-1.5 border border-blue-600 text-blue-600 rounded-lg text-xs font-black uppercase hover:bg-blue-50 transition-all">
              <FileJson size={14} /> Excel
            </button>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[1000px]">
            <thead>
              <tr className="border-b border-slate-200 bg-cyan-50/50">
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest">Item Name</th>
                <th colSpan={2} className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-center">Ord Qty Unit</th>
                <th colSpan={2} className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-center">Rec Qty Unit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {reportData.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-20 text-center text-slate-400 text-xs font-bold uppercase tracking-widest italic">
                    No records found
                  </td>
                </tr>
              ) : (
                reportData.map((row, index) => (
                  <tr key={index} className="hover:bg-slate-50/50 transition-colors">
                    {/* Rows */}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function PurchaseReportROView({ products }) {
  const [fromDate, setFromDate] = useState(new Date().toISOString().split('T')[0]);
  const [toDate, setToDate] = useState(new Date().toISOString().split('T')[0]);
  const [reportData, setReportData] = useState([]);
  const [isGenerating, setIsGenerating] = useState(false);

  const handleShow = async () => {
    setIsGenerating(true);
    try {
      // Logic for fetching RO report data
      setReportData([]);
    } catch (error) {
      console.error("Error fetching RO report:", error);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleExcel = async () => {
    if (reportData.length === 0) return alert("No data to export");
    const XLSX = await import('xlsx');
    const ws = XLSX.utils.json_to_sheet(reportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Purchase Report");
    XLSX.writeFile(wb, `Purchase_Report_${fromDate}_to_${toDate}.xlsx`);
  };

  const handlePDF = async () => {
    if (reportData.length === 0) return alert("No data to export");
    const { jsPDF } = await import('jspdf');
    await import('jspdf-autotable');
    const doc = new jsPDF();
    doc.text("(RO) Purchase Report", 14, 15);
    doc.text(`Period: ${fromDate} to ${toDate}`, 14, 22);

    const tableColumn = ["Date", "RO No", "Item Name", "Qty", "Rate", "Amount"];
    const tableRows = reportData.map(row => [
      row.date,
      row.roNo,
      row.itemName,
      row.qty,
      row.rate,
      row.amount
    ]);

    doc.autoTable({
      head: [tableColumn],
      body: tableRows,
      startY: 30,
      theme: 'grid'
    });
    doc.save(`Purchase_Report_${fromDate}_to_${toDate}.pdf`);
  };

  return (
    <div className="space-y-4 animate-in fade-in duration-300">
      {/* Filter Header matching standard Report Style */}
      <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm space-y-6">
        <div className="flex flex-col md:flex-row justify-between items-start gap-4">
          <div className="flex items-center gap-2 text-blue-600 font-black uppercase text-sm">
            <FileText size={18} /> (RO) Purchase Report
          </div>

          <div className="flex flex-wrap items-center gap-x-8 gap-y-4">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold text-slate-500 uppercase">From Date:</span>
              <input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-bold outline-none" />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold text-slate-500 uppercase">To Date:</span>
              <input type="date" value={toDate} onChange={e => setToDate(e.target.value)} className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-bold outline-none" />
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2">
          <button onClick={handleShow} className="flex items-center gap-2 px-4 py-1.5 border border-blue-600 text-blue-600 rounded-lg text-xs font-black uppercase hover:bg-blue-50 transition-all">
            <Search size={14} /> Show
          </button>
          <button onClick={handleExcel} className="flex items-center gap-2 px-4 py-1.5 border border-blue-600 text-blue-600 rounded-lg text-xs font-black uppercase hover:bg-blue-50 transition-all">
            <FileJson size={14} /> Excel
          </button>
          <button onClick={handlePDF} className="flex items-center gap-2 px-4 py-1.5 border border-blue-600 text-blue-600 rounded-lg text-xs font-black uppercase hover:bg-blue-50 transition-all">
            <Printer size={14} /> PDF
          </button>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[1000px]">
            <thead>
              <tr className="border-b border-slate-200 bg-cyan-50/50">
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest">Date</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest">RO No</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest">Item Name</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-center">Qty</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-right">Rate</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <tr className="bg-cyan-50/30 font-black text-slate-900">
                <td colSpan={3} className="px-4 py-2.5 text-right text-[10px] uppercase tracking-widest">Total:</td>
                <td className="px-4 py-2.5 text-xs text-center">0</td>
                <td />
                <td className="px-4 py-2.5 text-xs text-right">0.00</td>
              </tr>
              {reportData.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-20 text-center text-slate-400 text-xs font-bold uppercase tracking-widest italic">
                    No records found
                  </td>
                </tr>
              ) : (
                reportData.map((row, index) => (
                  <tr key={index} className="hover:bg-slate-50/50 transition-colors">
                    {/* Rows */}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function PurchaseOrderView({ products, departments }) {
  const [showForm, setShowForm] = useState(false);
  const [fromDate, setFromDate] = useState(new Date().toISOString().split('T')[0]);
  const [toDate, setToDate] = useState(new Date().toISOString().split('T')[0]);
  const [reportData, setReportData] = useState([]); // PO List
  const [formData, setFormData] = useState({
    date: new Date().toISOString().split('T')[0],
    department: 'NA',
    items: []
  });
  const [currentItem, setCurrentItem] = useState({ product_id: '', name: '', barcode: '', qty: 1, unit: '', rate: 0 });
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleCreateNew = () => {
    setFormData({
      date: new Date().toISOString().split('T')[0],
      department: 'NA',
      items: []
    });
    setShowForm(true);
  };

  const addItem = () => {
    if (!currentItem.product_id) return alert("Select an item first");
    setFormData({
      ...formData,
      items: [...formData.items, { ...currentItem, amount: currentItem.qty * currentItem.rate }]
    });
    setCurrentItem({ product_id: '', name: '', barcode: '', qty: 1, unit: '', rate: 0 });
  };

  const removeItem = (index) => {
    const newItems = formData.items.filter((_, i) => i !== index);
    setFormData({ ...formData, items: newItems });
  };

  const totalQty = formData.items.reduce((sum, item) => sum + Number(item.qty || 0), 0);
  const totalAmount = formData.items.reduce((sum, item) => sum + Number(item.amount || 0), 0);

  if (showForm) {
    return (
      <div className="h-[calc(100vh-12rem)] flex flex-col space-y-4 animate-in fade-in duration-300">
        {/* Form Header matching Screenshot 2 */}
        <div className="bg-gradient-to-r from-cyan-400 to-blue-400 p-3 rounded-t-xl flex justify-between items-center text-white shadow-lg flex-shrink-0">
          <div className="flex items-center gap-2">
            <FileText size={18} />
            <h2 className="text-sm font-black uppercase tracking-widest">Purchase order</h2>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold uppercase">Date :</span>
            <input type="date" value={formData.date} onChange={e => setFormData({...formData, date: e.target.value})} className="bg-white/20 border border-white/30 rounded px-2 py-1 text-xs font-bold outline-none" />
          </div>
        </div>

        <div className="flex-1 bg-white p-6 rounded-b-xl border border-slate-200 shadow-sm space-y-6 flex flex-col overflow-hidden">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-6 items-end flex-shrink-0">
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase">Department :</label>
              <select value={formData.department} onChange={e => setFormData({...formData, department: e.target.value})} className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold outline-none">
                <option value="NA">NA</option>
                {departments.map(d => <option key={d.id} value={d.name}>{d.name}</option>)}
              </select>
            </div>
          </div>

          {/* Item Add Section */}
          <div className="grid grid-cols-1 md:grid-cols-6 gap-3 items-end bg-slate-50 p-4 rounded-xl border border-slate-100 flex-shrink-0">
            <div className="md:col-span-2 space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase">Item Name</label>
              <select
                value={currentItem.product_id}
                onChange={e => {
                  const p = products.find(prod => prod.id === e.target.value);
                  setCurrentItem({...currentItem, product_id: e.target.value, name: p?.name || '', barcode: p?.barcode || '', unit: p?.unit || '', rate: p?.purchase_rate || 0});
                }}
                className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold outline-none"
              >
                <option value="">Search for items...</option>
                {products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase">Barcode</label>
              <input type="text" value={currentItem.barcode} readOnly className="w-full bg-slate-100 border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold text-slate-500 outline-none" />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase">Qty</label>
              <input type="number" value={currentItem.qty} onChange={e => setCurrentItem({...currentItem, qty: e.target.value})} className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold outline-none" />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase">Unit</label>
              <input type="text" value={currentItem.unit} readOnly className="w-full bg-slate-100 border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold text-slate-500 outline-none" />
            </div>
            <div className="flex gap-2 items-end">
              <div className="flex-1 space-y-1">
                <label className="text-[10px] font-bold text-slate-500 uppercase">Rate</label>
                <input type="number" value={currentItem.rate} onChange={e => setCurrentItem({...currentItem, rate: e.target.value})} className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold outline-none" />
              </div>
              <button onClick={addItem} className="bg-red-400 text-white p-2 rounded-lg hover:bg-red-500 transition-all flex items-center justify-center gap-1 text-[10px] font-black uppercase mb-0.5">
                <Circle size={10} fill="currentColor" /> Add
              </button>
            </div>
          </div>

          {/* Table */}
          <div className="flex-1 overflow-hidden border border-slate-200 rounded-xl flex flex-col min-h-0">
            <div className="flex-1 overflow-auto">
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 z-10">
                  <tr className="bg-gradient-to-r from-cyan-400/80 to-blue-400/80 text-white shadow-sm">
                    <th className="px-4 py-2.5 text-[10px] font-black uppercase tracking-widest">Item Name</th>
                    <th className="px-4 py-2.5 text-[10px] font-black uppercase tracking-widest">Barcode</th>
                    <th className="px-4 py-2.5 text-[10px] font-black uppercase tracking-widest text-center">Qty</th>
                    <th className="px-4 py-2.5 text-[10px] font-black uppercase tracking-widest text-center">Unit</th>
                    <th className="px-4 py-2.5 text-[10px] font-black uppercase tracking-widest text-right">Rate</th>
                    <th className="px-4 py-2.5 text-[10px] font-black uppercase tracking-widest text-right">Amount</th>
                    <th className="px-4 py-2.5 text-[10px] font-black uppercase tracking-widest text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {formData.items.map((item, i) => (
                    <tr key={i} className="hover:bg-slate-50">
                      <td className="px-4 py-2 text-xs font-black text-slate-800 uppercase">{item.name}</td>
                      <td className="px-4 py-2 text-xs font-medium text-slate-500">{item.barcode}</td>
                      <td className="px-4 py-2 text-xs font-bold text-center">{item.qty}</td>
                      <td className="px-4 py-2 text-xs font-bold text-center uppercase">{item.unit}</td>
                      <td className="px-4 py-2 text-xs font-bold text-right">{parseFloat(item.rate).toFixed(2)}</td>
                      <td className="px-4 py-2 text-xs font-black text-right text-blue-700">{parseFloat(item.amount).toFixed(2)}</td>
                      <td className="px-4 py-2 text-center">
                        <button onClick={() => removeItem(i)} className="text-red-500 hover:bg-red-50 p-1.5 rounded-lg transition-all"><Trash2 size={14} /></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {/* Total Row Fixed */}
            <div className="bg-slate-800 text-white font-black flex justify-between px-4 py-2 items-center flex-shrink-0">
               <span className="text-[10px] uppercase tracking-widest">Total Items: {formData.items.length}</span>
               <div className="flex gap-10">
                  <div className="flex gap-2 items-center">
                    <span className="text-[9px] uppercase tracking-widest opacity-60">Total Qty:</span>
                    <span className="text-xs">{totalQty.toFixed(2)}</span>
                  </div>
                  <div className="flex gap-2 items-center border-l border-white/20 pl-6">
                    <span className="text-[9px] uppercase tracking-widest opacity-60">Net Amount:</span>
                    <span className="text-xs">₹{totalAmount.toFixed(2)}</span>
                  </div>
               </div>
            </div>
          </div>

          {/* Footer Buttons */}
          <div className="flex justify-end gap-3 pt-4 border-t border-slate-100 flex-shrink-0">
            <button onClick={() => { alert("Purchase Order Saved!"); setShowForm(false); }} className="bg-blue-600 text-white px-6 py-2 rounded-lg text-xs font-black uppercase hover:bg-blue-700 transition-all shadow-md shadow-blue-200">Save</button>
            <button onClick={() => setShowForm(false)} className="border border-blue-600 text-blue-600 px-6 py-2 rounded-lg text-xs font-black uppercase hover:bg-blue-50 transition-all">Cancel</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-[calc(100vh-12rem)] flex flex-col space-y-4 animate-in fade-in duration-300">
      {/* List View matching Screenshot 1 */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex flex-wrap justify-between items-center gap-4 flex-shrink-0">
        <div className="flex items-center gap-2 text-slate-800 font-black uppercase text-sm">
          <FileText size={18} /> Purchase order (PO)
        </div>

        <div className="flex flex-1 min-w-[300px] items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold text-slate-500 uppercase">From :</span>
            <input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} className="bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-xs font-bold outline-none" />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold text-slate-500 uppercase">To :</span>
            <input type="date" value={toDate} onChange={e => setToDate(e.target.value)} className="bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-xs font-bold outline-none" />
          </div>
        </div>

        <button onClick={handleCreateNew} className="flex items-center gap-2 px-4 py-2 border border-blue-600 text-blue-600 rounded-lg text-xs font-black uppercase hover:bg-blue-50 transition-all">
          <Plus size={14} /> Create New
        </button>
      </div>

      <div className="flex-1 bg-white rounded-xl border border-slate-200 shadow-sm flex flex-col overflow-hidden min-h-0">
        <div className="flex-1 overflow-auto">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 z-10 bg-slate-50">
              <tr className="border-b border-slate-200">
                <th className="px-6 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest">Po No</th>
                <th className="px-6 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest">Date</th>
                <th className="px-6 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest">From</th>
                <th className="px-6 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest">Total Qty</th>
                <th className="px-6 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-right">Total Amount</th>
                <th className="px-6 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-center">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {reportData.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-20 text-center text-slate-400 text-xs font-bold uppercase tracking-widest italic">No records found</td>
                </tr>
              ) : (
                reportData.map((po, index) => (
                  <tr key={po.id} className="hover:bg-slate-50/50">
                    <td className="px-6 py-3 text-xs font-black text-blue-700 uppercase">{po.poNo}</td>
                    <td className="px-6 py-3 text-xs font-medium text-slate-600">{po.date}</td>
                    <td className="px-6 py-3 text-xs font-bold text-slate-500 uppercase">{po.department}</td>
                    <td className="px-6 py-3 text-xs font-black text-slate-900">{po.totalQty.toFixed(2)}</td>
                    <td className="px-6 py-3 text-xs font-black text-right text-emerald-600">{po.totalAmount.toFixed(2)}</td>
                    <td className="px-6 py-3 text-center">
                      <button className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg transition-all"><Edit2 size={14} /></button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function WastageEntryView({ products }) {
  const [showForm, setShowForm] = useState(false);
  const [fromDate, setFromDate] = useState(new Date().toISOString().split('T')[0]);
  const [toDate, setToDate] = useState(new Date().toISOString().split('T')[0]);
  const [reportData, setReportData] = useState([]); // Wastage List
  const [formData, setFormData] = useState({
    date: new Date().toISOString().split('T')[0],
    items: []
  });
  const [currentItem, setCurrentItem] = useState({ product_id: '', name: '', barcode: '', qty: 1, rate: 0, remarks: '', current_stock: 0 });
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleCreateNew = () => {
    setFormData({
      date: new Date().toISOString().split('T')[0],
      items: []
    });
    setShowForm(true);
  };

  const addItem = () => {
    if (!currentItem.product_id) return alert("Select an item first");
    setFormData({
      ...formData,
      items: [...formData.items, { ...currentItem }]
    });
    setCurrentItem({ product_id: '', name: '', barcode: '', qty: 1, rate: 0, remarks: '', current_stock: 0 });
  };

  const removeItem = (index) => {
    const newItems = formData.items.filter((_, i) => i !== index);
    setFormData({ ...formData, items: newItems });
  };

  const totalQty = formData.items.reduce((sum, item) => sum + Number(item.qty || 0), 0);

  if (showForm) {
    return (
      <div className="space-y-4 animate-in fade-in duration-300">
        {/* Form Header matching Screenshot 2 */}
        <div className="bg-gradient-to-r from-cyan-400 to-blue-400 p-3 rounded-t-xl flex justify-between items-center text-white shadow-lg">
          <div className="flex items-center gap-2">
            <Trash2 size={18} />
            <h2 className="text-sm font-black uppercase tracking-widest">Wastage</h2>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold uppercase">Date :</span>
            <input type="date" value={formData.date} onChange={e => setFormData({...formData, date: e.target.value})} className="bg-white/20 border border-white/30 rounded px-2 py-1 text-xs font-bold outline-none" />
          </div>
        </div>

        <div className="bg-white p-6 rounded-b-xl border border-slate-200 shadow-sm space-y-6">
          {/* Item Add Section */}
          <div className="grid grid-cols-1 md:grid-cols-6 gap-3 items-end bg-slate-50 p-4 rounded-xl border border-slate-100">
            <div className="md:col-span-2 space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase">Item Name</label>
              <select
                value={currentItem.product_id}
                onChange={e => {
                  const p = products.find(prod => prod.id === e.target.value);
                  setCurrentItem({...currentItem, product_id: e.target.value, name: p?.name || '', barcode: p?.barcode || '', rate: p?.purchase_rate || 0, current_stock: p?.stock || 0});
                }}
                className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold outline-none"
              >
                <option value="">Search for items...</option>
                {products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase">Barcode</label>
              <input type="text" value={currentItem.barcode} readOnly className="w-full bg-slate-100 border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold text-slate-500 outline-none" />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase">Qty</label>
              <input type="number" value={currentItem.qty} onChange={e => setCurrentItem({...currentItem, qty: e.target.value})} className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold outline-none" />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase">Rate</label>
              <input type="number" value={currentItem.rate} onChange={e => setCurrentItem({...currentItem, rate: e.target.value})} className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold outline-none" />
            </div>
            <div className="flex gap-2 items-end">
              <div className="flex-1 space-y-1">
                <label className="text-[10px] font-bold text-slate-500 uppercase">Remarks</label>
                <input type="text" value={currentItem.remarks} onChange={e => setCurrentItem({...currentItem, remarks: e.target.value})} className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold outline-none" />
              </div>
              <button onClick={addItem} className="bg-red-400 text-white p-2 rounded-lg hover:bg-red-500 transition-all flex items-center justify-center gap-1 text-[10px] font-black uppercase mb-0.5">
                <Circle size={10} fill="currentColor" /> Add
              </button>
            </div>
          </div>

          {/* Table */}
          <div className="overflow-hidden border border-slate-200 rounded-xl">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-gradient-to-r from-cyan-400/80 to-blue-400/80 text-white">
                  <th className="px-4 py-2.5 text-[10px] font-black uppercase tracking-widest">Item Name</th>
                  <th className="px-4 py-2.5 text-[10px] font-black uppercase tracking-widest">Barcode</th>
                  <th className="px-4 py-2.5 text-[10px] font-black uppercase tracking-widest text-center">Qty</th>
                  <th className="px-4 py-2.5 text-[10px] font-black uppercase tracking-widest text-right">Rate</th>
                  <th className="px-4 py-2.5 text-[10px] font-black uppercase tracking-widest text-center">Action</th>
                  <th className="px-4 py-2.5 text-[10px] font-black uppercase tracking-widest text-center">Current Stock</th>
                  <th className="px-4 py-2.5 text-[10px] font-black uppercase tracking-widest">Remarks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {formData.items.map((item, i) => (
                  <tr key={i} className="hover:bg-slate-50">
                    <td className="px-4 py-2 text-xs font-black text-slate-800 uppercase">{item.name}</td>
                    <td className="px-4 py-2 text-xs font-medium text-slate-500">{item.barcode}</td>
                    <td className="px-4 py-2 text-xs font-bold text-center">{item.qty}</td>
                    <td className="px-4 py-2 text-xs font-bold text-right">{parseFloat(item.rate).toFixed(2)}</td>
                    <td className="px-4 py-2 text-center">
                      <button onClick={() => removeItem(i)} className="text-red-500 hover:bg-red-50 p-1.5 rounded-lg transition-all"><Trash2 size={14} /></button>
                    </td>
                    <td className="px-4 py-2 text-xs font-bold text-center text-slate-500">{item.current_stock}</td>
                    <td className="px-4 py-2 text-xs font-medium text-slate-600 italic">{item.remarks}</td>
                  </tr>
                ))}
                <tr className="bg-slate-800 text-white font-black">
                  <td colSpan={2} className="px-4 py-2 text-right text-[10px] uppercase tracking-widest">Total :</td>
                  <td className="px-4 py-2 text-center text-xs">{totalQty.toFixed(2)}</td>
                  <td colSpan={4} />
                </tr>
              </tbody>
            </table>
          </div>

          {/* Footer Buttons */}
          <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
            <button onClick={() => { alert("Wastage Entry Saved!"); setShowForm(false); }} className="bg-blue-600 text-white px-6 py-2 rounded-lg text-xs font-black uppercase hover:bg-blue-700 transition-all shadow-md shadow-blue-200">Save</button>
            <button onClick={() => setShowForm(false)} className="border border-blue-600 text-blue-600 px-6 py-2 rounded-lg text-xs font-black uppercase hover:bg-blue-50 transition-all">Cancel</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 animate-in fade-in duration-300">
      {/* List View matching Screenshot 1 */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex flex-wrap justify-between items-center gap-4">
        <div className="flex items-center gap-2 text-slate-800 font-black uppercase text-sm">
          <Trash2 size={18} /> Wastage
        </div>

        <div className="flex flex-1 min-w-[300px] items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold text-slate-500 uppercase">From :</span>
            <input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} className="bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-xs font-bold outline-none" />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold text-slate-500 uppercase">To :</span>
            <input type="date" value={toDate} onChange={e => setToDate(e.target.value)} className="bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-xs font-bold outline-none" />
          </div>
        </div>

        <button onClick={handleCreateNew} className="flex items-center gap-2 px-4 py-2 border border-blue-600 text-blue-600 rounded-lg text-xs font-black uppercase hover:bg-blue-50 transition-all">
          <Plus size={14} /> Create New
        </button>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm min-h-[400px]">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50">
              <th className="px-6 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest w-24">Sr No</th>
              <th className="px-6 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest">Date</th>
              <th className="px-6 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest">Total Qty</th>
              <th className="px-6 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-center">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {reportData.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-6 py-20 text-center text-slate-400 text-xs font-bold uppercase tracking-widest italic">No records found</td>
              </tr>
            ) : (
              reportData.map((w, index) => (
                <tr key={w.id} className="hover:bg-slate-50/50">
                  <td className="px-6 py-3 text-xs font-bold text-slate-500">{index + 1}</td>
                  <td className="px-6 py-3 text-xs font-medium text-slate-600">{w.date}</td>
                  <td className="px-6 py-3 text-xs font-black text-slate-900">{w.totalQty.toFixed(2)}</td>
                  <td className="px-6 py-3 text-center">
                    <button className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg transition-all"><Edit2 size={14} /></button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function StockTransferReportView({ products, departments }) {
  const [fromDate, setFromDate] = useState(new Date().toISOString().split('T')[0]);
  const [toDate, setToDate] = useState(new Date().toISOString().split('T')[0]);
  const [selectedDept, setSelectedDept] = useState('All');
  const [poNo, setPoNo] = useState('');
  const [reportData, setReportData] = useState([]);
  const [isGenerating, setIsGenerating] = useState(false);

  const handleShow = async () => {
    setIsGenerating(true);
    try {
      // Logic for fetching transfer report data
      setReportData([]);
    } catch (error) {
      console.error("Error fetching transfer report:", error);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleExcel = async () => {
    if (reportData.length === 0) return alert("No data to export");
    const XLSX = await import('xlsx');
    const ws = XLSX.utils.json_to_sheet(reportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Stock Transfer Report");
    XLSX.writeFile(wb, `Stock_Transfer_Report_${fromDate}_to_${toDate}.xlsx`);
  };

  return (
    <div className="space-y-4 animate-in fade-in duration-300">
      {/* Filter Header matching Screenshot */}
      <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm space-y-6">
        <div className="flex flex-col md:flex-row justify-between items-start gap-4">
          <div className="flex items-center gap-2 text-blue-600 font-black uppercase text-sm">
            <RefreshCw size={18} /> Stock Transfer Report
          </div>

          <div className="flex flex-wrap items-center gap-x-8 gap-y-4">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold text-slate-500 uppercase">From Date</span>
              <input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-bold outline-none" />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold text-slate-500 uppercase">To Date</span>
              <input type="date" value={toDate} onChange={e => setToDate(e.target.value)} className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-bold outline-none" />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold text-slate-500 uppercase">Department</span>
              <select value={selectedDept} onChange={e => setSelectedDept(e.target.value)} className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-bold outline-none min-w-[120px]">
                <option value="All">All</option>
                {departments.map(d => <option key={d.id} value={d.name}>{d.name}</option>)}
              </select>
            </div>
          </div>
        </div>

        <div className="flex justify-between items-center gap-4">
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold text-slate-500 uppercase">PO No</span>
            <input
              type="text"
              placeholder="Search PO No.."
              value={poNo}
              onChange={e => setPoNo(e.target.value)}
              className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-bold outline-none w-48"
            />
          </div>
          <div className="flex gap-2">
            <button onClick={handleShow} className="flex items-center gap-2 px-4 py-1.5 border border-blue-600 text-blue-600 rounded-lg text-xs font-black uppercase hover:bg-blue-50 transition-all">
              <Search size={14} /> Show
            </button>
            <button onClick={handleExcel} className="flex items-center gap-2 px-4 py-1.5 border border-blue-600 text-blue-600 rounded-lg text-xs font-black uppercase hover:bg-blue-50 transition-all">
              <FileJson size={14} /> Excel
            </button>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[1000px]">
            <thead>
              <tr className="border-b border-slate-200 bg-cyan-50/50">
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest">Date</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest">from</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest">To</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest">Po No</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest">Item Name</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-center">Qty</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-center">Unit</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-right">Rate</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <tr className="bg-cyan-50/30 font-black text-slate-900">
                <td colSpan={5} className="px-4 py-2.5 text-right text-[10px] uppercase tracking-widest">Total :</td>
                <td className="px-4 py-2.5 text-xs text-center">0.00</td>
                <td colSpan={2} />
                <td className="px-4 py-2.5 text-xs text-right">0.00</td>
              </tr>
              {reportData.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-20 text-center text-slate-400 text-xs font-bold uppercase tracking-widest italic">
                    No records found
                  </td>
                </tr>
              ) : (
                reportData.map((row, index) => (
                  <tr key={index} className="hover:bg-slate-50/50 transition-colors">
                    {/* Rows data */}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function StockTransferView({ products, departments }) {
  const [showForm, setShowForm] = useState(false);
  const [fromDate, setFromDate] = useState(new Date().toISOString().split('T')[0]);
  const [toDate, setToDate] = useState(new Date().toISOString().split('T')[0]);
  const [searchTerm, setSearchTerm] = useState('');
  const [reportData, setReportData] = useState([]); // List of transfers
  const [formData, setFormData] = useState({
    date: new Date().toISOString().split('T')[0],
    from_dept: 'NA',
    to_dept: 'NA',
    po_no: '',
    items: []
  });
  const [currentItem, setCurrentItem] = useState({ product_id: '', name: '', barcode: '', qty: 1, rate: 0 });
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleCreateNew = () => {
    setFormData({
      date: new Date().toISOString().split('T')[0],
      from_dept: 'NA',
      to_dept: 'NA',
      po_no: '',
      items: []
    });
    setShowForm(true);
  };

  const handleLoadPO = () => {
    if (!formData.po_no) return alert("Please enter PO No first");
    alert("Loading items from PO No: " + formData.po_no);
  };

  const addItem = () => {
    if (!currentItem.product_id) return alert("Select an item first");
    setFormData({
      ...formData,
      items: [...formData.items, { ...currentItem, amount: currentItem.qty * currentItem.rate }]
    });
    setCurrentItem({ product_id: '', name: '', barcode: '', qty: 1, rate: 0 });
  };

  const removeItem = (index) => {
    const newItems = formData.items.filter((_, i) => i !== index);
    setFormData({ ...formData, items: newItems });
  };

  const totalQty = formData.items.reduce((sum, item) => sum + Number(item.qty || 0), 0);

  if (showForm) {
    return (
      <div className="space-y-4 animate-in fade-in duration-300">
        {/* Form Header matching Screenshot 2 */}
        <div className="bg-gradient-to-r from-cyan-400 to-blue-400 p-3 rounded-t-xl flex justify-between items-center text-white shadow-lg">
          <div className="flex items-center gap-2">
            <RefreshCw size={18} />
            <h2 className="text-sm font-black uppercase tracking-widest">Stock Transfer</h2>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold uppercase">Date :</span>
            <input type="date" value={formData.date} onChange={e => setFormData({...formData, date: e.target.value})} className="bg-white/20 border border-white/30 rounded px-2 py-1 text-xs font-bold outline-none" />
          </div>
        </div>

        <div className="bg-white p-6 rounded-b-xl border border-slate-200 shadow-sm space-y-6">
          {/* Dept & PO Section */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-6 items-end">
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase">From Department :</label>
              <select value={formData.from_dept} onChange={e => setFormData({...formData, from_dept: e.target.value})} className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold outline-none">
                <option value="NA">NA</option>
                {departments.map(d => <option key={d.id} value={d.name}>{d.name}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase">To :</label>
              <select value={formData.to_dept} onChange={e => setFormData({...formData, to_dept: e.target.value})} className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold outline-none">
                <option value="NA">NA</option>
                {departments.map(d => <option key={d.id} value={d.name}>{d.name}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase">Po No :</label>
              <input type="text" value={formData.po_no} onChange={e => setFormData({...formData, po_no: e.target.value})} className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold outline-none" />
            </div>
            <button onClick={handleLoadPO} className="border border-slate-300 text-slate-700 px-6 py-2 rounded-lg text-xs font-black uppercase hover:bg-slate-50 transition-all h-[34px] flex items-center justify-center">
              Load (PO)
            </button>
          </div>

          {/* Item Add Section */}
          <div className="grid grid-cols-1 md:grid-cols-5 gap-3 items-end bg-slate-50 p-4 rounded-xl border border-slate-100">
            <div className="md:col-span-2 space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase">Item Name</label>
              <select
                value={currentItem.product_id}
                onChange={e => {
                  const p = products.find(prod => prod.id === e.target.value);
                  setCurrentItem({...currentItem, product_id: e.target.value, name: p?.name || '', barcode: p?.barcode || '', rate: p?.purchase_rate || 0});
                }}
                className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold outline-none"
              >
                <option value="">Search for items...</option>
                {products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase">Barcode</label>
              <input type="text" value={currentItem.barcode} readOnly className="w-full bg-slate-100 border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold text-slate-500 outline-none" />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase">Qty</label>
              <input type="number" value={currentItem.qty} onChange={e => setCurrentItem({...currentItem, qty: e.target.value})} className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold outline-none" />
            </div>
            <div className="flex gap-2 items-end">
              <div className="flex-1 space-y-1">
                <label className="text-[10px] font-bold text-slate-500 uppercase">Rate</label>
                <input type="number" value={currentItem.rate} onChange={e => setCurrentItem({...currentItem, rate: e.target.value})} className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold outline-none" />
              </div>
              <button onClick={addItem} className="bg-red-400 text-white p-2 rounded-lg hover:bg-red-500 transition-all flex items-center justify-center gap-1 text-[10px] font-black uppercase mb-0.5">
                <Circle size={10} fill="currentColor" /> Add
              </button>
            </div>
          </div>

          {/* Table */}
          <div className="overflow-hidden border border-slate-200 rounded-xl">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-gradient-to-r from-cyan-400/80 to-blue-400/80 text-white">
                  <th className="px-4 py-2.5 text-[10px] font-black uppercase tracking-widest">Item Name</th>
                  <th className="px-4 py-2.5 text-[10px] font-black uppercase tracking-widest">Barcode</th>
                  <th className="px-4 py-2.5 text-[10px] font-black uppercase tracking-widest text-center">Qty</th>
                  <th className="px-4 py-2.5 text-[10px] font-black uppercase tracking-widest text-right">Rate</th>
                  <th className="px-4 py-2.5 text-[10px] font-black uppercase tracking-widest text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {formData.items.map((item, i) => (
                  <tr key={i} className="hover:bg-slate-50">
                    <td className="px-4 py-2 text-xs font-black text-slate-800 uppercase">{item.name}</td>
                    <td className="px-4 py-2 text-xs font-medium text-slate-500">{item.barcode}</td>
                    <td className="px-4 py-2 text-xs font-bold text-center">{item.qty}</td>
                    <td className="px-4 py-2 text-xs font-bold text-right">{parseFloat(item.rate).toFixed(2)}</td>
                    <td className="px-4 py-2 text-center">
                      <button onClick={() => removeItem(i)} className="text-red-500 hover:bg-red-50 p-1.5 rounded-lg transition-all"><Trash2 size={14} /></button>
                    </td>
                  </tr>
                ))}
                <tr className="bg-slate-800 text-white font-black">
                  <td colSpan={2} className="px-4 py-2 text-right text-[10px] uppercase tracking-widest">Total :</td>
                  <td className="px-4 py-2 text-center text-xs">{totalQty.toFixed(2)}</td>
                  <td colSpan={2} />
                </tr>
              </tbody>
            </table>
          </div>

          {/* Footer Buttons */}
          <div className="flex justify-between items-center pt-4 border-t border-slate-100">
            <div className="flex gap-3">
              <button onClick={() => { alert("Saved & Printing..."); setShowForm(false); }} className="bg-blue-600 text-white px-6 py-2 rounded-lg text-xs font-black uppercase hover:bg-blue-700 transition-all shadow-md shadow-blue-200 flex items-center gap-2">
                <Printer size={14} /> Save & Print
              </button>
              <button onClick={() => { alert("Stock Transfer Saved!"); setShowForm(false); }} className="bg-blue-600 text-white px-6 py-2 rounded-lg text-xs font-black uppercase hover:bg-blue-700 transition-all shadow-md shadow-blue-200 flex items-center gap-2">
                <Save size={14} /> Save
              </button>
              <button onClick={() => setShowForm(false)} className="border border-blue-600 text-blue-600 px-6 py-2 rounded-lg text-xs font-black uppercase hover:bg-blue-50 transition-all">
                Cancel
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 animate-in fade-in duration-300">
      {/* List View matching Screenshot 1 */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex flex-wrap justify-between items-center gap-4">
        <div className="flex items-center gap-2 text-slate-800 font-black uppercase text-sm">
          <RefreshCw size={18} /> Stock Transfer
        </div>

        <div className="flex flex-1 min-w-[300px] items-center gap-3">
          <div className="flex-1 relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
            <input type="text" placeholder="Search V No" value={searchTerm} onChange={e => setSearchTerm(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-10 pr-4 py-2 text-xs font-bold outline-none" />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold text-slate-500 uppercase">From :</span>
            <input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} className="bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-xs font-bold outline-none" />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold text-slate-500 uppercase">To :</span>
            <input type="date" value={toDate} onChange={e => setToDate(e.target.value)} className="bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-xs font-bold outline-none" />
          </div>
        </div>

        <button onClick={handleCreateNew} className="flex items-center gap-2 px-4 py-2 border border-blue-600 text-blue-600 rounded-lg text-xs font-black uppercase hover:bg-blue-50 transition-all">
          <Plus size={14} /> Create New
        </button>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm min-h-[400px]">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50">
              <th className="px-6 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest w-24">Sr No</th>
              <th className="px-6 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest">Date</th>
              <th className="px-6 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest">PO No</th>
              <th className="px-6 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest">From</th>
              <th className="px-6 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest">To</th>
              <th className="px-6 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-center">Total Qty</th>
              <th className="px-6 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-center">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {reportData.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-6 py-20 text-center text-slate-400 text-xs font-bold uppercase tracking-widest italic">No records found</td>
              </tr>
            ) : (
              reportData.map((tx, index) => (
                <tr key={tx.id} className="hover:bg-slate-50/50">
                  <td className="px-6 py-3 text-xs font-bold text-slate-500">{index + 1}</td>
                  <td className="px-6 py-3 text-xs font-medium text-slate-600">{tx.date}</td>
                  <td className="px-6 py-3 text-xs font-black text-blue-700 uppercase">{tx.poNo}</td>
                  <td className="px-6 py-3 text-xs font-bold text-slate-500 uppercase">{tx.fromDept}</td>
                  <td className="px-6 py-3 text-xs font-bold text-slate-500 uppercase">{tx.toDept}</td>
                  <td className="px-6 py-3 text-xs font-black text-center text-slate-900">{tx.totalQty.toFixed(2)}</td>
                  <td className="px-6 py-3 text-center">
                    <button className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg transition-all"><Edit2 size={14} /></button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function CostingReportView({ products, departments }) {
  const [fromDate, setFromDate] = useState(new Date().toISOString().split('T')[0]);
  const [toDate, setToDate] = useState(new Date().toISOString().split('T')[0]);
  const [selectedDept, setSelectedDept] = useState('All');
  const [reportData, setReportData] = useState([]);
  const [isGenerating, setIsGenerating] = useState(false);

  const handleShow = async () => {
    setIsGenerating(true);
    try {
      // In a real scenario, this would fetch Production and BOM data to calculate costing
      // For now, providing a structured empty state or mock data placeholder
      setReportData([]);
    } catch (error) {
      console.error("Error fetching costing report:", error);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleExcel = async () => {
    if (reportData.length === 0) return alert("No data to export");
    const XLSX = await import('xlsx');
    const ws = XLSX.utils.json_to_sheet(reportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Costing Report");
    XLSX.writeFile(wb, `Costing_Report_${fromDate}_to_${toDate}.xlsx`);
  };

  const handlePDF = async () => {
    if (reportData.length === 0) return alert("No data to export");
    const { jsPDF } = await import('jspdf');
    await import('jspdf-autotable');
    const doc = new jsPDF('landscape');
    doc.text("Costing Report", 14, 15);
    doc.text(`Period: ${fromDate} to ${toDate}`, 14, 22);

    const tableColumn = ["Sr No", "Department", "Finished Item", "Fg. Qty", "Raw Material", "Qty", "Rate", "GST%", "Amount", "Total Cost"];
    const tableRows = reportData.map((row, index) => [
      index + 1,
      row.department,
      row.finishedItem,
      row.fgQty,
      row.rawMaterial,
      row.qty,
      row.rate,
      row.gst,
      row.amount,
      row.totalCost
    ]);

    doc.autoTable({
      head: [tableColumn],
      body: tableRows,
      startY: 30,
      theme: 'grid',
      styles: { fontSize: 8 }
    });
    doc.save(`Costing_Report_${fromDate}_to_${toDate}.pdf`);
  };

  return (
    <div className="space-y-4 animate-in fade-in duration-300">
      {/* Filter Header matching Screenshot */}
      <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm space-y-6">
        <div className="flex flex-col md:flex-row justify-between items-center gap-4">
          <div className="flex items-center gap-2 text-blue-600 font-black uppercase text-sm">
            <BarChart3 size={18} /> Costing Report
          </div>

          <div className="flex flex-wrap items-center gap-6">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold text-slate-500 uppercase">From Date:</span>
              <input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-bold outline-none" />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold text-slate-500 uppercase">To Date:</span>
              <input type="date" value={toDate} onChange={e => setToDate(e.target.value)} className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-bold outline-none" />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold text-slate-500 uppercase">Department:</span>
              <select value={selectedDept} onChange={e => setSelectedDept(e.target.value)} className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-bold outline-none min-w-[120px]">
                <option value="All">All</option>
                {departments.map(d => <option key={d.id} value={d.name}>{d.name}</option>)}
              </select>
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2">
          <button onClick={handleShow} className="flex items-center gap-2 px-4 py-1.5 border border-blue-600 text-blue-600 rounded-lg text-xs font-black uppercase hover:bg-blue-50 transition-all">
            <Search size={14} /> Show
          </button>
          <button onClick={handleExcel} className="flex items-center gap-2 px-4 py-1.5 border border-blue-600 text-blue-600 rounded-lg text-xs font-black uppercase hover:bg-blue-50 transition-all">
            <FileJson size={14} /> Excel
          </button>
          <button onClick={handlePDF} className="flex items-center gap-2 px-4 py-1.5 border border-blue-600 text-blue-600 rounded-lg text-xs font-black uppercase hover:bg-blue-50 transition-all">
            <Printer size={14} /> PDF
          </button>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[1200px]">
            <thead>
              <tr className="border-b border-slate-200 bg-cyan-50/50">
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest">Sr No</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest">Department</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest">Finished Item</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-center">Fg. Qty</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest">Raw Meterial</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-center">Qty</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-right">Rate</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-center">GST%</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-right">Amount</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-right">Total Cost</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {reportData.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-20 text-center text-slate-400 text-xs font-bold uppercase tracking-widest italic">
                    No costing data found for the selected period
                  </td>
                </tr>
              ) : (
                reportData.map((row, index) => (
                  <tr key={index} className="hover:bg-slate-50/50 transition-colors">
                    <td className="px-4 py-2 text-xs font-bold text-slate-500">{index + 1}</td>
                    {/* Data rows will go here */}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function ProductionEntryView({ products, departments, fetchInitialData }) {
  const [showForm, setShowForm] = useState(false);
  const [fromDate, setFromDate] = useState(new Date().toISOString().split('T')[0]);
  const [toDate, setToDate] = useState(new Date().toISOString().split('T')[0]);
  const [searchTerm, setSearchTerm] = useState('');
  const [reportData, setReportData] = useState([]); // Production List
  const [formData, setFormData] = useState({
    date: new Date().toISOString().split('T')[0],
    department: 'NA',
    finished_item_id: '',
    qty: 1,
    items: []
  });
  const [currentItem, setCurrentItem] = useState({ product_id: '', name: '', barcode: '', qty: 1, rate: 0, dis_percent: 0 });
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleCreateNew = () => {
    setFormData({
      date: new Date().toISOString().split('T')[0],
      department: 'NA',
      finished_item_id: '',
      qty: 1,
      items: []
    });
    setShowForm(true);
  };

  const handleGenerate = async () => {
    if (!formData.finished_item_id) return alert("Select a finished item first");
    // In a real app, this would fetch BOM for the finished item and populate raw items
    alert("Generating raw items from BOM...");
  };

  const addItem = () => {
    if (!currentItem.product_id) return alert("Select an item first");
    const amount = (currentItem.qty * currentItem.rate) * (1 - currentItem.dis_percent / 100);
    const gst_amt = 0; // Simplified
    setFormData({
      ...formData,
      items: [...formData.items, { ...currentItem, gst_amt, amount }]
    });
    setCurrentItem({ product_id: '', name: '', barcode: '', qty: 1, rate: 0, dis_percent: 0 });
  };

  const removeItem = (index) => {
    const newItems = formData.items.filter((_, i) => i !== index);
    setFormData({ ...formData, items: newItems });
  };

  const totalGstAmt = formData.items.reduce((sum, item) => sum + Number(item.gst_amt || 0), 0);
  const totalAmount = formData.items.reduce((sum, item) => sum + Number(item.amount || 0), 0);

  if (showForm) {
    return (
      <div className="h-[calc(100vh-12rem)] flex flex-col space-y-4 animate-in fade-in duration-300">
        {/* Form Header matching Screenshot 2 */}
        <div className="bg-gradient-to-r from-cyan-400 to-blue-400 p-3 rounded-t-xl flex justify-between items-center text-white shadow-lg flex-shrink-0">
          <div className="flex items-center gap-2">
            <GitBranch size={18} />
            <h2 className="text-sm font-black uppercase tracking-widest">Production</h2>
          </div>
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold uppercase">Date :</span>
              <input type="date" value={formData.date} onChange={e => setFormData({...formData, date: e.target.value})} className="bg-white/20 border border-white/30 rounded px-2 py-1 text-xs font-bold outline-none" />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold uppercase">Department :</span>
              <select value={formData.department} onChange={e => setFormData({...formData, department: e.target.value})} className="bg-white/20 border border-white/30 rounded px-2 py-1 text-xs font-bold outline-none">
                <option value="NA">NA</option>
                {departments.map(d => <option key={d.id} value={d.name}>{d.name}</option>)}
              </select>
            </div>
          </div>
        </div>

        <div className="flex-1 bg-white p-6 rounded-b-xl border border-slate-200 shadow-sm space-y-6 flex flex-col overflow-hidden min-h-0">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-6 items-end flex-shrink-0">
            <div className="md:col-span-2 space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase">Finished Item</label>
              <select
                value={formData.finished_item_id}
                onChange={e => setFormData({...formData, finished_item_id: e.target.value})}
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold outline-none focus:ring-2 focus:ring-cyan-500/20"
              >
                <option value="">NA</option>
                {products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase">Qty :</label>
              <input type="number" value={formData.qty} onChange={e => setFormData({...formData, qty: e.target.value})} className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold outline-none" />
            </div>
            <button onClick={handleGenerate} className="border border-slate-300 text-slate-700 px-6 py-2 rounded-lg text-xs font-black uppercase hover:bg-slate-50 transition-all h-[34px] flex items-center justify-center">
              Generate
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-6 gap-3 items-end bg-slate-50 p-4 rounded-xl border border-slate-100 flex-shrink-0">
            <div className="md:col-span-2 space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase">Item Name</label>
              <select
                value={currentItem.product_id}
                onChange={e => {
                  const p = products.find(prod => prod.id === e.target.value);
                  setCurrentItem({...currentItem, product_id: e.target.value, name: p?.name || '', barcode: p?.barcode || '', rate: p?.purchase_rate || 0});
                }}
                className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold outline-none"
              >
                <option value="">Search for items...</option>
                {products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase">Barcode</label>
              <input type="text" value={currentItem.barcode} readOnly className="w-full bg-slate-100 border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold text-slate-500 outline-none" />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase">Qty</label>
              <input type="number" value={currentItem.qty} onChange={e => setCurrentItem({...currentItem, qty: e.target.value})} className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold outline-none" />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase">Rate</label>
              <input type="number" value={currentItem.rate} onChange={e => setCurrentItem({...currentItem, rate: e.target.value})} className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold outline-none" />
            </div>
            <div className="flex gap-2 items-end">
              <div className="flex-1 space-y-1">
                <label className="text-[10px] font-bold text-slate-500 uppercase">Dis %</label>
                <input type="number" value={currentItem.dis_percent} onChange={e => setCurrentItem({...currentItem, dis_percent: e.target.value})} className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold outline-none" />
              </div>
              <button onClick={addItem} className="bg-red-400 text-white p-2 rounded-lg hover:bg-red-500 transition-all flex items-center justify-center gap-1 text-[10px] font-black uppercase mb-0.5">
                <Circle size={10} fill="currentColor" /> Add
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-hidden border border-slate-200 rounded-xl flex flex-col min-h-0">
            <div className="flex-1 overflow-auto">
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 z-10">
                  <tr className="bg-gradient-to-r from-cyan-400/80 to-blue-400/80 text-white shadow-sm">
                    <th className="px-3 py-2.5 text-[9px] font-black uppercase tracking-widest">Item Name</th>
                    <th className="px-3 py-2.5 text-[9px] font-black uppercase tracking-widest">Barcode</th>
                    <th className="px-3 py-2.5 text-[9px] font-black uppercase tracking-widest text-center">Qty</th>
                    <th className="px-3 py-2.5 text-[9px] font-black uppercase tracking-widest text-right">Rate</th>
                    <th className="px-3 py-2.5 text-[9px] font-black uppercase tracking-widest text-center">Dis %</th>
                    <th className="px-3 py-2.5 text-[9px] font-black uppercase tracking-widest text-right">Dis Amt</th>
                    <th className="px-3 py-2.5 text-[9px] font-black uppercase tracking-widest text-center">Gst</th>
                    <th className="px-3 py-2.5 text-[9px] font-black uppercase tracking-widest text-right">Gst Amt</th>
                    <th className="px-3 py-2.5 text-[9px] font-black uppercase tracking-widest text-right">Amount</th>
                    <th className="px-3 py-2.5 text-[9px] font-black uppercase tracking-widest text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {formData.items.map((item, i) => (
                    <tr key={i} className="hover:bg-slate-50">
                      <td className="px-3 py-2 text-[10px] font-black text-slate-800 uppercase">{item.name}</td>
                      <td className="px-3 py-2 text-[10px] font-medium text-slate-500">{item.barcode}</td>
                      <td className="px-3 py-2 text-[10px] font-bold text-center">{item.qty}</td>
                      <td className="px-3 py-2 text-[10px] font-bold text-right">{parseFloat(item.rate).toFixed(2)}</td>
                      <td className="px-3 py-2 text-[10px] font-bold text-center">{item.dis_percent}%</td>
                      <td className="px-3 py-2 text-[10px] font-bold text-right">{((item.qty * item.rate) * item.dis_percent / 100).toFixed(2)}</td>
                      <td className="px-3 py-2 text-[10px] font-bold text-center">0%</td>
                      <td className="px-3 py-2 text-[10px] font-bold text-right">0.00</td>
                      <td className="px-3 py-2 text-[10px] font-black text-right text-blue-700">{parseFloat(item.amount).toFixed(2)}</td>
                      <td className="px-3 py-2 text-center">
                        <button onClick={() => removeItem(i)} className="text-red-500 hover:bg-red-50 p-1.5 rounded-lg transition-all"><Trash2 size={12} /></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {/* Total Row Fixed */}
            <div className="bg-slate-800 text-white font-black flex justify-between px-4 py-2 items-center flex-shrink-0">
               <span className="text-[10px] uppercase tracking-widest">Total Raw Items: {formData.items.length}</span>
               <div className="flex gap-8">
                  <div className="flex gap-2 items-center">
                    <span className="text-[9px] uppercase tracking-widest opacity-60">Total Qty:</span>
                    <span className="text-xs">{formData.items.reduce((sum, i) => sum + Number(i.qty), 0).toFixed(2)}</span>
                  </div>
                  <div className="flex gap-2 items-center border-l border-white/20 pl-6">
                    <span className="text-[9px] uppercase tracking-widest opacity-60">Net Amount:</span>
                    <span className="text-xs">₹{totalAmount.toFixed(2)}</span>
                  </div>
               </div>
            </div>
          </div>

          <div className="flex justify-between items-end pt-4 border-t border-slate-100 flex-shrink-0">
            <div className="flex gap-3">
              <button onClick={() => { alert("Production Saved!"); setShowForm(false); }} className="bg-blue-600 text-white px-6 py-2 rounded-lg text-xs font-black uppercase hover:bg-blue-700 transition-all shadow-md shadow-blue-200">Save</button>
              <button onClick={() => setShowForm(false)} className="border border-blue-600 text-blue-600 px-6 py-2 rounded-lg text-xs font-black uppercase hover:bg-blue-50 transition-all">Cancel</button>
            </div>
            <div className="bg-black text-white p-3 rounded-xl min-w-[200px] text-right space-y-1 shadow-lg">
              <div className="flex justify-between text-[9px] font-bold uppercase text-blue-400">
                <span>Round-off :</span>
                <span>0.00</span>
              </div>
              <div className="flex justify-between text-base font-black border-t border-white/10 pt-1 mt-1">
                <span className="uppercase tracking-tighter">Net Total :</span>
                <span className="text-xl">₹{Math.round(totalAmount).toLocaleString()}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-[calc(100vh-12rem)] flex flex-col space-y-4 animate-in fade-in duration-300">
      {/* List View matching Screenshot 1 */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex flex-wrap justify-between items-center gap-4 flex-shrink-0">
        <div className="flex items-center gap-2 text-slate-800 font-black uppercase text-sm">
          <GitBranch size={18} /> Production
        </div>

        <div className="flex flex-1 min-w-[300px] items-center gap-3">
          <div className="flex-1 relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
            <input type="text" placeholder="Search V No" value={searchTerm} onChange={e => setSearchTerm(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-10 pr-4 py-2 text-xs font-bold outline-none" />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold text-slate-500 uppercase">From :</span>
            <input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} className="bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-xs font-bold outline-none" />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold text-slate-500 uppercase">To :</span>
            <input type="date" value={toDate} onChange={e => setToDate(e.target.value)} className="bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-xs font-bold outline-none" />
          </div>
        </div>

        <button onClick={handleCreateNew} className="flex items-center gap-2 px-4 py-2 border border-blue-600 text-blue-600 rounded-lg text-xs font-black uppercase hover:bg-blue-50 transition-all">
          <Plus size={14} /> Production
        </button>
      </div>

      <div className="flex-1 bg-white rounded-xl border border-slate-200 shadow-sm flex flex-col overflow-hidden min-h-0">
        <div className="flex-1 overflow-auto">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 z-10 bg-slate-50">
              <tr className="border-b border-slate-200">
                <th className="px-6 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest w-24">Sr No</th>
                <th className="px-6 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest">Date</th>
                <th className="px-6 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest">Item Name</th>
                <th className="px-6 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest">Department</th>
                <th className="px-6 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-right">Prod Amt</th>
                <th className="px-6 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-center">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {reportData.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-20 text-center text-slate-400 text-xs font-bold uppercase tracking-widest italic">No records found</td>
                </tr>
              ) : (
                reportData.map((prod, index) => (
                  <tr key={prod.id} className="hover:bg-slate-50/50">
                    <td className="px-6 py-3 text-xs font-bold text-slate-500">{index + 1}</td>
                    <td className="px-6 py-3 text-xs font-medium text-slate-600">{prod.date}</td>
                    <td className="px-6 py-3 text-xs font-black text-slate-900 uppercase">{prod.itemName}</td>
                    <td className="px-6 py-3 text-xs font-bold text-slate-500 uppercase">{prod.department}</td>
                    <td className="px-6 py-3 text-xs font-black text-right text-blue-700">{prod.amount.toFixed(2)}</td>
                    <td className="px-6 py-3 text-center">
                      <button className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg transition-all"><Edit2 size={14} /></button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function BOMView({ products, fetchInitialData }) {
  const [showForm, setShowForm] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [reportData, setReportData] = useState([]); // List of saved BOMs
  const [formData, setFormData] = useState({
    finished_item_id: '',
    qty: 1,
    unit: '',
    raw_items: []
  });
  const [currentRaw, setCurrentRaw] = useState({ product_id: '', name: '', barcode: '', qty: 1, unit: '', rate: 0 });
  const [isSubmitting, setIsSubmitting] = useState(false);

  // List View Header & Table logic
  const handleCreateNew = () => {
    setFormData({ finished_item_id: '', qty: 1, unit: '', raw_items: [] });
    setShowForm(true);
  };

  const addRawItem = () => {
    if (!currentRaw.product_id) return alert("Please select a raw item first");
    setFormData({
      ...formData,
      raw_items: [...formData.raw_items, { ...currentRaw, amount: currentRaw.qty * currentRaw.rate }]
    });
    setCurrentRaw({ product_id: '', name: '', barcode: '', qty: 1, unit: '', rate: 0 });
  };

  const removeRawItem = (index) => {
    const newItems = formData.raw_items.filter((_, i) => i !== index);
    setFormData({ ...formData, raw_items: newItems });
  };

  const totalRawQty = formData.raw_items.reduce((sum, item) => sum + Number(item.qty), 0);
  const totalRawAmount = formData.raw_items.reduce((sum, item) => sum + Number(item.amount), 0);

  const handleSubmit = async () => {
    if (!formData.finished_item_id || formData.raw_items.length === 0) {
      alert("Please select finished item and add at least one raw item");
      return;
    }
    setIsSubmitting(true);
    try {
      // Placeholder for actual save logic
      console.log("Saving BOM:", formData);
      alert("BOM Saved Successfully!");
      setShowForm(false);
    } catch (error) {
      alert("Error saving BOM: " + error.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (showForm) {
    return (
      <div className="h-[calc(100vh-12rem)] flex flex-col space-y-4 animate-in fade-in duration-300">
        {/* Form Header matching Screenshot 2 */}
        <div className="bg-gradient-to-r from-cyan-400 to-blue-400 p-3 rounded-t-xl flex items-center gap-2 text-white shadow-lg flex-shrink-0">
          <Settings size={18} />
          <h2 className="text-sm font-black uppercase tracking-widest">Bill of Materials (BOM)</h2>
        </div>

        <div className="flex-1 bg-white p-6 rounded-b-xl border border-slate-200 shadow-sm space-y-6 flex flex-col overflow-hidden">
          {/* Finished Item Selection */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-end flex-shrink-0">
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase">Finished Item</label>
              <select
                value={formData.finished_item_id}
                onChange={e => {
                  const p = products.find(prod => prod.id === e.target.value);
                  setFormData({...formData, finished_item_id: e.target.value, unit: p?.unit || ''});
                }}
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold outline-none focus:ring-2 focus:ring-cyan-500/20"
              >
                <option value="">Choose...</option>
                {products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase">Qty</label>
              <input type="number" value={formData.qty} onChange={e => setFormData({...formData, qty: e.target.value})} className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold outline-none" />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase">Unit</label>
              <input type="text" value={formData.unit} readOnly className="w-full bg-slate-100 border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold outline-none text-slate-500" />
            </div>
          </div>

          {/* Raw Item Selection Header */}
          <div className="bg-slate-800 text-white text-center py-1.5 rounded text-xs font-black uppercase tracking-widest flex-shrink-0">
            Select Raw Item
          </div>

          <div className="grid grid-cols-1 md:grid-cols-5 gap-3 items-end bg-slate-50 p-4 rounded-xl border border-slate-100 flex-shrink-0">
            <div className="md:col-span-2 space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase">Item Name</label>
              <select
                value={currentRaw.product_id}
                onChange={e => {
                  const p = products.find(prod => prod.id === e.target.value);
                  setCurrentRaw({...currentRaw, product_id: e.target.value, name: p?.name || '', barcode: p?.barcode || '', unit: p?.unit || '', rate: p?.purchase_rate || 0});
                }}
                className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold outline-none focus:ring-2 focus:ring-cyan-500/20"
              >
                <option value="">Search for items...</option>
                {products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase">Barcode</label>
              <input type="text" value={currentRaw.barcode} readOnly className="w-full bg-slate-100 border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold text-slate-500 outline-none" />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase">Qty</label>
              <input type="number" value={currentRaw.qty} onChange={e => setCurrentRaw({...currentRaw, qty: e.target.value})} className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold outline-none" />
            </div>
            <div className="flex gap-2 items-end">
              <div className="flex-1 space-y-1">
                <label className="text-[10px] font-bold text-slate-500 uppercase">Rate</label>
                <input type="number" value={currentRaw.rate} onChange={e => setCurrentRaw({...currentRaw, rate: e.target.value})} className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold outline-none" />
              </div>
              <button onClick={addRawItem} className="bg-red-400 text-white p-2 rounded-lg hover:bg-red-500 transition-all flex items-center justify-center gap-1 text-[10px] font-black uppercase mb-0.5">
                <Circle size={10} fill="currentColor" /> Add
              </button>
            </div>
          </div>

          {/* Items Table */}
          <div className="flex-1 overflow-hidden border border-slate-200 rounded-xl flex flex-col min-h-0">
            <div className="flex-1 overflow-auto">
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 z-10">
                  <tr className="bg-gradient-to-r from-cyan-400/80 to-blue-400/80 text-white shadow-sm">
                    <th className="px-4 py-2.5 text-[10px] font-black uppercase tracking-widest">Item Name</th>
                    <th className="px-4 py-2.5 text-[10px] font-black uppercase tracking-widest">Barcode</th>
                    <th className="px-4 py-2.5 text-[10px] font-black uppercase tracking-widest text-center">Qty</th>
                    <th className="px-4 py-2.5 text-[10px] font-black uppercase tracking-widest text-center">Unit</th>
                    <th className="px-4 py-2.5 text-[10px] font-black uppercase tracking-widest text-right">Rate</th>
                    <th className="px-4 py-2.5 text-[10px] font-black uppercase tracking-widest text-right">Amount</th>
                    <th className="px-4 py-2.5 text-[10px] font-black uppercase tracking-widest text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {formData.raw_items.map((item, i) => (
                    <tr key={i} className="hover:bg-slate-50 transition-colors">
                      <td className="px-4 py-2 text-xs font-black text-slate-800 uppercase">{item.name}</td>
                      <td className="px-4 py-2 text-xs font-medium text-slate-500">{item.barcode}</td>
                      <td className="px-4 py-2 text-xs font-bold text-center">{item.qty}</td>
                      <td className="px-4 py-2 text-xs font-bold text-center uppercase">{item.unit}</td>
                      <td className="px-4 py-2 text-xs font-bold text-right">{parseFloat(item.rate).toFixed(2)}</td>
                      <td className="px-4 py-2 text-xs font-black text-right text-blue-700">{parseFloat(item.amount).toFixed(2)}</td>
                      <td className="px-4 py-2 text-center">
                        <button onClick={() => removeRawItem(i)} className="text-red-500 hover:bg-red-50 p-1.5 rounded-lg transition-all">
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {/* Total Row Fixed */}
            <div className="bg-slate-800 text-white font-black flex justify-between px-4 py-2 items-center flex-shrink-0">
               <span className="text-[10px] uppercase tracking-widest">Total Raw Items: {formData.raw_items.length}</span>
               <div className="flex gap-10">
                  <div className="flex gap-2 items-center">
                    <span className="text-[9px] uppercase tracking-widest opacity-60">Total Qty:</span>
                    <span className="text-xs">{totalRawQty.toFixed(2)}</span>
                  </div>
                  <div className="flex gap-2 items-center border-l border-white/20 pl-6">
                    <span className="text-[9px] uppercase tracking-widest opacity-60">Net Amount:</span>
                    <span className="text-xs">₹{totalRawAmount.toFixed(2)}</span>
                  </div>
               </div>
            </div>
          </div>

          {/* Form Footer */}
          <div className="flex justify-between items-end pt-4 border-t border-slate-100 flex-shrink-0">
            <div className="flex gap-3">
              <button onClick={handleSubmit} disabled={isSubmitting} className="bg-blue-600 text-white px-6 py-2 rounded-lg text-xs font-black uppercase hover:bg-blue-700 transition-all shadow-md shadow-blue-200">
                {isSubmitting ? 'Saving...' : 'Save'}
              </button>
              <button onClick={() => setShowForm(false)} className="border border-blue-600 text-blue-600 px-6 py-2 rounded-lg text-xs font-black uppercase hover:bg-blue-50 transition-all">
                Cancel
              </button>
            </div>
            <div className="bg-black text-white p-3 rounded-xl min-w-[200px] text-right space-y-1">
              <div className="flex justify-between text-[9px] font-bold uppercase text-blue-400">
                <span>Round-off :</span>
                <span>0.00</span>
              </div>
              <div className="flex justify-between text-base font-black border-t border-white/10 pt-1 mt-1">
                <span className="uppercase tracking-tighter">Total Amount :</span>
                <span className="text-xl">₹{Math.round(totalRawAmount).toLocaleString()}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-[calc(100vh-12rem)] flex flex-col space-y-4 animate-in fade-in duration-300">
      {/* List View matching Screenshot 1 */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex flex-col md:flex-row justify-between items-center gap-4 flex-shrink-0">
        <div className="flex items-center gap-2 text-slate-800 font-black uppercase text-sm">
          <Settings size={18} /> BOM
        </div>

        <div className="flex-1 max-w-md relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
          <input
            type="text"
            placeholder="Search Room"
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-10 pr-4 py-2 text-xs font-bold outline-none focus:ring-2 focus:ring-blue-500/20"
          />
        </div>

        <button
          onClick={handleCreateNew}
          className="flex items-center gap-2 px-4 py-2 border border-blue-600 text-blue-600 rounded-lg text-xs font-black uppercase hover:bg-blue-50 transition-all"
        >
          <Plus size={14} /> Create New
        </button>
      </div>

      <div className="flex-1 bg-white rounded-xl border border-slate-200 shadow-sm flex flex-col overflow-hidden min-h-0">
        <div className="flex-1 overflow-auto">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 z-10 bg-slate-50">
              <tr className="border-b border-slate-200">
                <th className="px-6 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest w-24">S. No</th>
                <th className="px-6 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest">Item Name</th>
                <th className="px-6 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-center">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {reportData.length === 0 ? (
                <tr>
                  <td colSpan={3} className="px-6 py-20 text-center text-slate-400 text-xs font-bold uppercase tracking-widest italic">
                    No BOM records found. Click 'Create New' to start.
                  </td>
                </tr>
              ) : (
                reportData.map((bom, index) => (
                  <tr key={bom.id} className="hover:bg-slate-50/50 transition-colors">
                    <td className="px-6 py-3 text-xs font-bold text-slate-500">{index + 1}</td>
                    <td className="px-6 py-3 text-xs font-black text-slate-900 uppercase">{bom.itemName}</td>
                    <td className="px-6 py-3 text-center">
                      <div className="flex justify-center gap-2">
                        <button className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg transition-all"><Edit2 size={14} /></button>
                        <button className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg transition-all"><Trash2 size={14} /></button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function PaymentReminderView({ users, orders }) {
  const [asOnDate, setAsOnDate] = useState(new Date().toISOString().split('T')[0]);
  const [minAmount, setMinAmount] = useState('100');
  const [reportData, setReportData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selectedUsers, setSelectedUsers] = useState([]);

  const handleLoadData = async () => {
    setLoading(true);
    try {
      const walletTransactions = await dbSync.fetch(DB_SCHEMA.WALLET_TRANSACTIONS.table);

      const pendingList = (users || []).map(user => {
        // Calculate total sales for this user before asOnDate
        const userSales = (orders || []).filter(o =>
          o.user_id === user.id &&
          new Date(o.created_at).toISOString().split('T')[0] <= asOnDate
        ).reduce((sum, o) => sum + (parseFloat(o.total_amount) || 0), 0);

        // Calculate total payments/credits for this user before asOnDate
        const userPayments = (walletTransactions || []).filter(tx =>
          tx.user_id === user.id &&
          tx.type === 'credit' &&
          new Date(tx.created_at).toISOString().split('T')[0] <= asOnDate
        ).reduce((sum, tx) => sum + (parseFloat(tx.amount) || 0), 0);

        const pending = userSales - userPayments;

        return {
          id: user.id,
          accountId: user.id.substring(0, 8),
          name: user.name || 'N/A',
          mobile: user.mobile || '-',
          pending: pending
        };
      }).filter(item => item.pending >= parseFloat(minAmount));

      setReportData(pendingList);
    } catch (error) {
      console.error("Load data error:", error);
    } finally {
      setLoading(false);
    }
  };

  const toggleSelectAll = (e) => {
    if (e.target.checked) {
      setSelectedUsers(reportData.map(u => u.id));
    } else {
      setSelectedUsers([]);
    }
  };

  const toggleSelectUser = (id) => {
    if (selectedUsers.includes(id)) {
      setSelectedUsers(selectedUsers.filter(uid => uid !== id));
    } else {
      setSelectedUsers([...selectedUsers, id]);
    }
  };

  const sendReminder = (user) => {
    const message = `Dear ${user.name}, this is a friendly reminder that you have a pending balance of ${user.pending.toFixed(2)} at NM MART. Please clear it at your earliest convenience. Thank you!`;
    const whatsappUrl = `https://wa.me/91${user.mobile}?text=${encodeURIComponent(message)}`;
    window.open(whatsappUrl, '_blank');
  };

  return (
    <div className="space-y-6">
      <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm space-y-6">
        <h2 className="text-lg font-black text-slate-800 tracking-tight">Payment Reminder</h2>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-6 items-end">
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-slate-500 uppercase">As on date.</label>
            <input
              type="date"
              value={asOnDate}
              onChange={e => setAsOnDate(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold outline-none"
            />
          </div>
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-slate-500 uppercase">Min Pending Amount</label>
            <input
              type="number"
              value={minAmount}
              onChange={e => setMinAmount(e.target.value)}
              placeholder="e.g. 100"
              className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold outline-none"
            />
          </div>
          <button
            onClick={handleLoadData}
            className="bg-blue-600 text-white px-8 py-2.5 rounded-lg text-xs font-black uppercase hover:bg-blue-700 transition-all shadow-md shadow-blue-200"
          >
            {loading ? 'Loading...' : 'Load Data'}
          </button>
        </div>

        <div className="overflow-x-auto border border-slate-100 rounded-lg">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200">
                <th className="px-4 py-3 w-10">
                  <input type="checkbox" onChange={toggleSelectAll} className="rounded border-slate-300 text-blue-600 focus:ring-blue-500" />
                </th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-700 uppercase">Account ID</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-700 uppercase">Name</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-700 uppercase">Mobile</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-700 uppercase">Pending</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-700 uppercase">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {reportData.map((user) => (
                <tr key={user.id} className="hover:bg-slate-50/50 transition-colors">
                  <td className="px-4 py-3">
                    <input
                      type="checkbox"
                      checked={selectedUsers.includes(user.id)}
                      onChange={() => toggleSelectUser(user.id)}
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                  </td>
                  <td className="px-4 py-3 text-xs font-black text-blue-700">{user.accountId}</td>
                  <td className="px-4 py-3 text-xs font-black text-slate-800 uppercase">{user.name}</td>
                  <td className="px-4 py-3 text-xs font-bold text-slate-600">{user.mobile}</td>
                  <td className="px-4 py-3 text-xs font-black text-red-600">{user.pending.toFixed(2)}</td>
                  <td className="px-4 py-3">
                    <button
                      onClick={() => sendReminder(user)}
                      className="bg-emerald-50 text-emerald-600 px-3 py-1 rounded-md text-[9px] font-black uppercase hover:bg-emerald-100 transition-all border border-emerald-200 flex items-center gap-1.5"
                    >
                      <MessageCircle size={12} /> Send WhatsApp
                    </button>
                  </td>
                </tr>
              ))}
              {reportData.length === 0 && !loading && (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-slate-400 italic text-xs font-bold uppercase tracking-widest">
                    No pending payments found for the selected criteria
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function CreditReportView({ orders, credits, deliveryBoys, users }) {
  const [fromDate, setFromDate] = useState(new Date().toISOString().split('T')[0]);
  const [toDate, setToDate] = useState(new Date().toISOString().split('T')[0]);
  const [selectedDB, setSelectedDB] = useState('All');
  const [creditAc, setCreditAc] = useState('All');
  const [account, setAccount] = useState('All');
  const [reportData, setReportData] = useState([]);
  const [isGenerating, setIsGenerating] = useState(false);

  const handleSearch = async () => {
    setIsGenerating(true);
    try {
      // Logic: Mix orders (Sales) and Wallet Transactions/Credits (Payments)
      const walletTransactions = await dbSync.fetch(DB_SCHEMA.WALLET_TRANSACTIONS.table);

      const sales = (orders || []).filter(o => {
        const oDate = new Date(o.created_at).toISOString().split('T')[0];
        return oDate >= fromDate && oDate <= toDate;
      }).map(o => ({
        id: o.id.substring(0, 8),
        date: new Date(o.created_at).toLocaleDateString(),
        billNo: o.order_number,
        acId: o.user_id?.substring(0, 8) || 'N/A',
        customer: o.user_name || 'Customer',
        mobile: o.user_mobile || '-',
        deliveryBoy: deliveryBoys.find(db => db.id === o.delivery_boy_id)?.name || '-',
        sale: parseFloat(o.total_amount) || 0,
        payment: 0,
        paidBy: o.payment_method || '-',
        timestamp: new Date(o.created_at).getTime()
      }));

      const payments = (walletTransactions || []).filter(tx => {
        const txDate = new Date(tx.created_at).toISOString().split('T')[0];
        return txDate >= fromDate && txDate <= toDate && tx.type === 'credit';
      }).map(tx => {
        const user = users.find(u => u.id === tx.user_id);
        return {
          id: tx.id.substring(0, 8),
          date: new Date(tx.created_at).toLocaleDateString(),
          billNo: '-',
          acId: tx.user_id?.substring(0, 8) || 'N/A',
          customer: user?.name || 'Customer',
          mobile: user?.mobile || '-',
          deliveryBoy: '-',
          sale: 0,
          payment: parseFloat(tx.amount) || 0,
          paidBy: 'Wallet/Credit',
          timestamp: new Date(tx.created_at).getTime()
        };
      });

      const combined = [...sales, ...payments].sort((a, b) => b.timestamp - a.timestamp);

      // Apply DB Filter if selected
      const filtered = combined.filter(item =>
        selectedDB === 'All' || item.deliveryBoy === deliveryBoys.find(db => db.id === selectedDB)?.name
      );

      setReportData(filtered);
    } catch (error) {
      console.error("Credit report error:", error);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleExcel = async () => {
    if (reportData.length === 0) return alert("No data to export");
    const XLSX = await import('xlsx');
    const ws = XLSX.utils.json_to_sheet(reportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Credit Report");
    XLSX.writeFile(wb, `Credit_Report_${fromDate}.xlsx`);
  };

  const handlePDF = async () => {
    if (reportData.length === 0) return alert("No data to print");
    const { jsPDF } = await import('jspdf');
    await import('jspdf-autotable');
    const doc = new jsPDF('landscape');
    doc.text("Credit Report", 14, 15);
    doc.text(`Period: ${fromDate} to ${toDate}`, 14, 22);

    const tableColumn = ["ID", "Date", "Bill No", "A/c Id", "Customer", "Mobile", "Delivery Boy", "Sale", "Payment", "Paid By"];
    const tableRows = reportData.map(row => [
      row.id,
      row.date,
      row.billNo,
      row.acId,
      row.customer,
      row.mobile,
      row.deliveryBoy,
      row.sale.toFixed(2),
      row.payment.toFixed(2),
      row.paidBy
    ]);

    doc.autoTable({
      head: [tableColumn],
      body: tableRows,
      startY: 30,
      theme: 'grid',
      styles: { fontSize: 8 }
    });
    doc.save(`Credit_Report_${fromDate}.pdf`);
  };

  const accountSummary = useMemo(() => {
    const accs = {};
    reportData.forEach(item => {
      const key = item.customer;
      if (!accs[key]) accs[key] = { name: key, sale: 0, payment: 0 };
      accs[key].sale += item.sale;
      accs[key].payment += item.payment;
    });
    return Object.values(accs).map(a => ({ ...a, closing: a.sale - a.payment }));
  }, [reportData]);

  return (
    <div className="space-y-6">
      <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm space-y-6">
        <h2 className="text-lg font-black text-slate-800 tracking-tight">Delivery Boy Payment Report</h2>

        <div className="grid grid-cols-1 md:grid-cols-6 gap-4 items-end">
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-slate-500 uppercase">From Date</label>
            <input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-bold outline-none" />
          </div>
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-slate-500 uppercase">To Date</label>
            <input type="date" value={toDate} onChange={e => setToDate(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-bold outline-none" />
          </div>
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-slate-500 uppercase">Delivery Boy</label>
            <select value={selectedDB} onChange={e => setSelectedDB(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-bold outline-none">
              <option value="All">All</option>
              {deliveryBoys.map(db => <option key={db.id} value={db.id}>{db.name}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-slate-500 uppercase">Credit Account</label>
            <select value={creditAc} onChange={e => setCreditAc(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-bold outline-none">
              <option value="All">All</option>
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-slate-500 uppercase">Account</label>
            <select value={account} onChange={e => setAccount(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-bold outline-none">
              <option value="All">All</option>
            </select>
          </div>
          <div className="flex gap-2">
            <button onClick={handleSearch} className="bg-blue-600 text-white px-4 py-2 rounded-lg text-xs font-black uppercase hover:bg-blue-700 transition-all shadow-md shadow-blue-200">
              Search
            </button>
            <button onClick={handleExcel} className="bg-blue-600 text-white px-4 py-2 rounded-lg text-xs font-black uppercase hover:bg-blue-700 transition-all shadow-md shadow-blue-200">
              Excel
            </button>
            <button onClick={handlePDF} className="bg-blue-600 text-white px-4 py-2 rounded-lg text-xs font-black uppercase hover:bg-blue-700 transition-all shadow-md shadow-blue-200">
              PDF
            </button>
          </div>
        </div>

        <div className="overflow-x-auto border border-slate-100 rounded-lg">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200">
                <th className="px-3 py-3 text-[10px] font-black text-slate-700 uppercase">ID</th>
                <th className="px-3 py-3 text-[10px] font-black text-slate-700 uppercase">Date</th>
                <th className="px-3 py-3 text-[10px] font-black text-slate-700 uppercase">Bill No</th>
                <th className="px-3 py-3 text-[10px] font-black text-slate-700 uppercase">A/c Id</th>
                <th className="px-3 py-3 text-[10px] font-black text-slate-700 uppercase">Customer</th>
                <th className="px-3 py-3 text-[10px] font-black text-slate-700 uppercase">Mobile No</th>
                <th className="px-3 py-3 text-[10px] font-black text-slate-700 uppercase">Delivery Boy</th>
                <th className="px-3 py-3 text-[10px] font-black text-slate-700 uppercase text-right">Sale</th>
                <th className="px-3 py-3 text-[10px] font-black text-slate-700 uppercase text-right">Payment</th>
                <th className="px-3 py-3 text-[10px] font-black text-slate-700 uppercase">Paid By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {reportData.map((row, i) => (
                <tr key={i} className="hover:bg-slate-50/50 transition-colors">
                  <td className="px-3 py-2 text-[10px] font-bold text-slate-400">#{row.id}</td>
                  <td className="px-3 py-2 text-[10px] font-medium text-slate-600">{row.date}</td>
                  <td className="px-3 py-2 text-[10px] font-black text-blue-700">{row.billNo}</td>
                  <td className="px-3 py-2 text-[10px] font-medium text-slate-500">{row.acId}</td>
                  <td className="px-3 py-2 text-[10px] font-black text-slate-800 uppercase">{row.customer}</td>
                  <td className="px-3 py-2 text-[10px] font-medium text-slate-600">{row.mobile}</td>
                  <td className="px-3 py-2 text-[10px] font-bold text-slate-500 uppercase">{row.deliveryBoy}</td>
                  <td className="px-3 py-2 text-[10px] font-black text-slate-900 text-right">{row.sale > 0 ? `${row.sale.toFixed(2)}` : '-'}</td>
                  <td className="px-3 py-2 text-[10px] font-black text-emerald-600 text-right">{row.payment > 0 ? `${row.payment.toFixed(2)}` : '-'}</td>
                  <td className="px-3 py-2 text-[10px] font-bold text-slate-500 uppercase">{row.paidBy}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="space-y-4 pt-4 border-t border-slate-100">
          <h3 className="text-sm font-black text-slate-800 uppercase tracking-tight">Account Wise Pending</h3>
          <div className="overflow-x-auto border border-slate-100 rounded-lg">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200">
                  <th className="px-4 py-2 text-[10px] font-black text-slate-700 uppercase">Account</th>
                  <th className="px-4 py-2 text-[10px] font-black text-slate-700 uppercase text-right">Sale</th>
                  <th className="px-4 py-2 text-[10px] font-black text-slate-700 uppercase text-right">Payment</th>
                  <th className="px-4 py-2 text-[10px] font-black text-slate-700 uppercase text-right">Closing</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {accountSummary.map((item, i) => (
                  <tr key={i} className="hover:bg-slate-50/50">
                    <td className="px-4 py-2 text-xs font-black text-slate-800 uppercase">{item.name}</td>
                    <td className="px-4 py-2 text-xs font-bold text-slate-900 text-right">{item.sale.toFixed(2)}</td>
                    <td className="px-4 py-2 text-xs font-bold text-emerald-600 text-right">{item.payment.toFixed(2)}</td>
                    <td className="px-4 py-2 text-xs font-black text-blue-700 text-right">{item.closing.toFixed(2)}</td>
                  </tr>
                ))}
                {accountSummary.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-[10px] font-bold text-slate-400 italic">No pending accounts found</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

function DeliveryBoyPaymentReportView({ orders, deliveryBoys, accounts }) {
  const [fromDate, setFromDate] = useState(new Date().toISOString().split('T')[0]);
  const [toDate, setToDate] = useState(new Date().toISOString().split('T')[0]);
  const [selectedDB, setSelectedDB] = useState('All');
  const [creditAc, setCreditAc] = useState('All');
  const [account, setAccount] = useState('All');
  const [reportData, setReportData] = useState([]);
  const [isGenerating, setIsGenerating] = useState(false);

  const handleSearch = () => {
    setIsGenerating(true);
    // Filter orders based on delivery boy and date
    const filtered = (orders || []).filter(order => {
      const orderDate = new Date(order.created_at).toISOString().split('T')[0];
      const matchesDate = orderDate >= fromDate && orderDate <= toDate;
      const matchesDB = selectedDB === 'All' || order.delivery_boy_id === selectedDB;
      const matchesStatus = order.status === 'delivered'; // Usually payments are tracked for delivered orders

      return matchesDate && matchesDB && matchesStatus;
    }).map(order => {
      const db = deliveryBoys.find(b => b.id === order.delivery_boy_id);
      return {
        id: order.order_number,
        date: new Date(order.created_at).toLocaleDateString(),
        acId: order.user_id?.substring(0, 8) || 'N/A',
        customer: order.user_name || 'Walking Customer',
        mobile: order.user_mobile || '-',
        deliveryBoy: db ? db.name : 'Not Assigned',
        amount: parseFloat(order.total_amount) || 0,
        paidBy: order.payment_method || 'Cash'
      };
    });

    setReportData(filtered);
    setIsGenerating(false);
  };

  const handleExcel = async () => {
    if (reportData.length === 0) return alert("No data to export");
    const XLSX = await import('xlsx');
    const ws = XLSX.utils.json_to_sheet(reportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "DB Payment Report");
    XLSX.writeFile(wb, `DB_Payment_Report_${fromDate}.xlsx`);
  };

  const handlePDF = async () => {
    if (reportData.length === 0) return alert("No data to print");
    const { jsPDF } = await import('jspdf');
    await import('jspdf-autotable');
    const doc = new jsPDF('landscape');
    doc.text("Delivery Boy Payment Report", 14, 15);
    doc.text(`Period: ${fromDate} to ${toDate}`, 14, 22);

    const tableColumn = ["ID", "Date", "A/c Id", "Customer", "Mobile No", "Delivery Boy", "Amount", "Paid By"];
    const tableRows = reportData.map(row => [
      row.id,
      row.date,
      row.acId,
      row.customer,
      row.mobile,
      row.deliveryBoy,
      row.amount.toFixed(2),
      row.paidBy
    ]);

    doc.autoTable({
      head: [tableColumn],
      body: tableRows,
      startY: 30,
      theme: 'grid'
    });
    doc.save(`DB_Payment_Report_${fromDate}.pdf`);
  };

  const summary = useMemo(() => {
    const counts = {};
    reportData.forEach(item => {
      counts[item.deliveryBoy] = (counts[item.deliveryBoy] || 0) + item.amount;
    });
    return Object.entries(counts).map(([name, total]) => ({ name, total }));
  }, [reportData]);

  return (
    <div className="space-y-6">
      <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm space-y-6">
        <h2 className="text-lg font-black text-slate-800 tracking-tight">Delivery Boy Payment Report</h2>

        <div className="grid grid-cols-1 md:grid-cols-6 gap-4 items-end">
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-slate-500 uppercase">From Date</label>
            <input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-bold outline-none" />
          </div>
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-slate-500 uppercase">To Date</label>
            <input type="date" value={toDate} onChange={e => setToDate(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-bold outline-none" />
          </div>
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-slate-500 uppercase">Delivery Boy</label>
            <select value={selectedDB} onChange={e => setSelectedDB(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-bold outline-none">
              <option value="All">All</option>
              {deliveryBoys.map(db => <option key={db.id} value={db.id}>{db.name}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-slate-500 uppercase">Credit Account</label>
            <select value={creditAc} onChange={e => setCreditAc(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-bold outline-none">
              <option value="All">All</option>
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-slate-500 uppercase">Account</label>
            <select value={account} onChange={e => setAccount(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-bold outline-none">
              <option value="All">All</option>
            </select>
          </div>
          <button onClick={handleSearch} className="bg-blue-600 text-white px-6 py-2 rounded-lg text-xs font-black uppercase hover:bg-blue-700 transition-all shadow-md shadow-blue-200">
            Search
          </button>
        </div>

        <div className="overflow-x-auto border border-slate-100 rounded-lg">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200">
                <th className="px-4 py-3 text-[10px] font-black text-slate-700 uppercase">ID</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-700 uppercase">Date</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-700 uppercase">A/c Id</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-700 uppercase">Customer</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-700 uppercase">Mobile No</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-700 uppercase">Delivery Boy</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-700 uppercase text-right">Amount</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-700 uppercase">Paid By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {reportData.map((row, i) => (
                <tr key={i} className="hover:bg-slate-50/50">
                  <td className="px-4 py-2.5 text-xs font-bold text-blue-600">#{row.id}</td>
                  <td className="px-4 py-2.5 text-xs font-medium text-slate-500">{row.date}</td>
                  <td className="px-4 py-2.5 text-xs font-medium text-slate-500">{row.acId}</td>
                  <td className="px-4 py-2.5 text-xs font-black text-slate-800 uppercase">{row.customer}</td>
                  <td className="px-4 py-2.5 text-xs font-medium text-slate-600">{row.mobile}</td>
                  <td className="px-4 py-2.5 text-xs font-bold text-slate-700 uppercase">{row.deliveryBoy}</td>
                  <td className="px-4 py-2.5 text-xs font-black text-slate-900 text-right">{row.amount.toFixed(2)}</td>
                  <td className="px-4 py-2.5 text-xs font-bold text-emerald-600 uppercase">{row.paidBy}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="space-y-4 pt-4 border-t border-slate-100">
          <h3 className="text-sm font-black text-slate-800 uppercase tracking-tight">Delivery Boy Collection Summary</h3>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            {summary.map((item, i) => (
              <div key={i} className="bg-slate-50 p-4 rounded-xl border border-slate-200">
                <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1">{item.name}</p>
                <h4 className="text-base font-black text-blue-700">{item.total.toFixed(2)}</h4>
              </div>
            ))}
            {summary.length === 0 && <p className="text-[10px] font-bold text-slate-400 italic">No collection summary available</p>}
          </div>
        </div>
      </div>
    </div>
  );
}

function LedgerView({ users, accounts }) {
  const [fromDate, setFromDate] = useState('2024-04-01');
  const [toDate, setToDate] = useState(new Date().toISOString().split('T')[0]);
  const [acType, setAcType] = useState('All');
  const [searchParty, setSearchParty] = useState('');
  const [reportData, setReportData] = useState([]);
  const [isGenerating, setIsGenerating] = useState(false);

  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(20);

  const filteredData = reportData;
  const totalPages = Math.ceil(filteredData.length / rowsPerPage);
  const paginatedData = filteredData.slice((currentPage - 1) * rowsPerPage, currentPage * rowsPerPage);

  const handleShow = async () => {
    setIsGenerating(true);
    try {
      // 1. Fetch wallet transactions (as they represent financial ledger entries)
      const transactions = await dbSync.fetch(DB_SCHEMA.WALLET_TRANSACTIONS.table, {
        order: { column: 'created_at', ascending: true }
      });

      // 2. Filter data
      const filtered = (transactions || []).filter(tx => {
        const txDate = new Date(tx.created_at).toISOString().split('T')[0];
        const matchesDate = txDate >= fromDate && txDate <= toDate;

        const user = users.find(u => u.id === tx.user_id);
        const partyName = user ? (user.name || user.mobile || '') : 'Unknown';
        const matchesParty = !searchParty || partyName.toLowerCase().includes(searchParty.toLowerCase());

        // Ac Type logic (simplified: mapping tx type to account types if needed)
        const matchesType = acType === 'All' || tx.type === acType;

        return matchesDate && matchesParty && matchesType;
      }).map(tx => {
        const user = users.find(u => u.id === tx.user_id);
        return {
          id: tx.id,
          date: new Date(tx.created_at).toLocaleDateString(),
          partyName: user ? (user.name || user.mobile) : 'Unknown',
          debit: tx.type === 'debit' ? parseFloat(tx.amount) : 0,
          credit: tx.type === 'credit' ? parseFloat(tx.amount) : 0,
          timestamp: new Date(tx.created_at).getTime()
        };
      });

      // Calculate running balance
      let balance = 0;
      const dataWithBalance = filtered.map(item => {
        balance = balance + item.credit - item.debit;
        return { ...item, balance };
      });

      setReportData(dataWithBalance);
    } catch (error) {
      console.error("Error generating ledger:", error);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleExcel = async () => {
    if (reportData.length === 0) return alert("No data to export");
    const XLSX = await import('xlsx');
    const ws = XLSX.utils.json_to_sheet(reportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Ledger Report");
    XLSX.writeFile(wb, `Ledger_Report_${searchParty}_${fromDate}.xlsx`);
  };

  const handlePDF = async () => {
    if (reportData.length === 0) return alert("No data to print");
    const { jsPDF } = await import('jspdf');
    await import('jspdf-autotable');
    const doc = new jsPDF();
    doc.text(`Ledger Report: ${searchParty}`, 14, 15);
    doc.text(`Period: ${fromDate} to ${toDate}`, 14, 22);

    const tableColumn = ["Date", "Party Name", "Debit", "Credit", "Balance"];
    const tableRows = reportData.map(item => [
      item.date,
      item.partyName,
      item.debit.toFixed(2),
      item.credit.toFixed(2),
      item.balance.toFixed(2)
    ]);

    doc.autoTable({
      head: [tableColumn],
      body: tableRows,
      startY: 30,
      theme: 'grid'
    });
    doc.save(`Ledger_Report_${searchParty}_${fromDate}.pdf`);
  };

  const totals = useMemo(() => {
    return {
      debit: reportData.reduce((sum, i) => sum + i.debit, 0),
      credit: reportData.reduce((sum, i) => sum + i.credit, 0)
    };
  }, [reportData]);

  return (
    <div className="h-[calc(100vh-12rem)] flex flex-col space-y-4">
      {/* Filter Header matching Screenshot */}
      <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm space-y-6 relative flex-shrink-0">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-blue-600 font-black uppercase text-sm">
            <Book size={18} /> Ledger view
          </div>
          <div className="flex items-center gap-6">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold text-slate-500 uppercase w-16 text-right leading-tight">From Date:</span>
              <input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-bold outline-none" />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold text-slate-500 uppercase w-16 text-right leading-tight">To Date:</span>
              <input type="date" value={toDate} onChange={e => setToDate(e.target.value)} className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-bold outline-none" />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold text-slate-500 uppercase w-16 text-right leading-tight">Ac Type:</span>
              <select value={acType} onChange={e => setAcType(e.target.value)} className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-bold outline-none w-40">
                <option value="All">All</option>
                <option value="credit">Credit Only</option>
                <option value="debit">Debit Only</option>
              </select>
            </div>
          </div>
        </div>

        <div className="flex flex-col md:flex-row gap-4 items-center justify-between">
          <div className="flex-1 max-w-xl">
            <input
              type="text"
              value={searchParty}
              onChange={e => setSearchParty(e.target.value)}
              placeholder="Search for Party..."
              className="w-full bg-slate-50 border border-slate-200 rounded-lg px-4 py-2 text-xs font-bold outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button onClick={handleShow} className="flex items-center gap-2 px-4 py-1.5 bg-blue-600 text-white rounded-lg text-xs font-black uppercase hover:bg-blue-700 transition-all shadow-md shadow-blue-200">
              <Search size={14} /> Show
            </button>
            <button onClick={handleExcel} className="flex items-center gap-2 px-4 py-1.5 bg-blue-600 text-white rounded-lg text-xs font-black uppercase hover:bg-blue-700 transition-all shadow-md shadow-blue-200">
              <FileJson size={14} /> Excel
            </button>
            <button onClick={handlePDF} className="flex items-center gap-2 px-4 py-1.5 bg-blue-600 text-white rounded-lg text-xs font-black uppercase hover:bg-blue-700 transition-all shadow-md shadow-blue-200">
              <Printer size={14} /> PDF
            </button>
          </div>
        </div>
      </div>

      <div className="flex-1 bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm flex flex-col">
        <div className="flex-1 overflow-auto">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 z-10 bg-slate-50">
              <tr className="border-b border-slate-200">
                <th className="px-6 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest">Date</th>
                <th className="px-6 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest">Party Name</th>
                <th className="px-6 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-right">Debit</th>
                <th className="px-6 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-right">Credit</th>
                <th className="px-6 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-right">Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <tr className="bg-blue-50/50 font-black text-slate-900 sticky top-[37px] z-[5]">
                <td colSpan={2} />
                <td className="px-6 py-2.5 text-right text-xs uppercase tracking-widest">Total:</td>
                <td className="px-6 py-2.5 text-xs text-right">{totals.debit.toFixed(2)}</td>
                <td className="px-6 py-2.5 text-xs text-right">{totals.credit.toFixed(2)}</td>
              </tr>
              {paginatedData.map((item) => (
                <tr key={item.id} className="hover:bg-slate-50/50 transition-colors">
                  <td className="px-6 py-2 text-xs font-bold text-slate-500">{item.date}</td>
                  <td className="px-6 py-2 text-xs font-black text-slate-900 uppercase">{item.partyName}</td>
                  <td className="px-6 py-2 text-xs font-bold text-right text-red-600">{item.debit > 0 ? item.debit.toFixed(2) : ''}</td>
                  <td className="px-6 py-2 text-xs font-bold text-right text-emerald-600">{item.credit > 0 ? item.credit.toFixed(2) : ''}</td>
                  <td className="px-6 py-2 text-xs font-black text-right text-slate-900">{item.balance.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex-shrink-0">
          <PaginationFooter
            currentPage={currentPage}
            totalPages={totalPages}
            rowsPerPage={rowsPerPage}
            setRowsPerPage={setRowsPerPage}
            setCurrentPage={setCurrentPage}
            totalRecords={filteredData.length}
          />
        </div>
      </div>
    </div>
  );
}

function LogbookView() {
  const [fromDate, setFromDate] = useState(new Date().toISOString().split('T')[0]);
  const [toDate, setToDate] = useState(new Date().toISOString().split('T')[0]);
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetchLogs();
  }, [fromDate, toDate]);

  const fetchLogs = async () => {
    setLoading(true);
    try {
      const data = await dbSync.fetch(DB_SCHEMA.SYSTEM_LOGS.table, {
        throwOnError:true,
        order: { column: 'created_at', ascending: false }
      });

      // Filter by date range and parse the log_entry string
      const filtered = (data || []).filter(log => {
        const logDate = new Date(log.created_at || new Date()).toISOString().split('T')[0];
        return logDate >= fromDate && logDate <= toDate;
      }).map(log => {
        // Parsing "tableName-action-timestamp" format from dbSync.js
        const parts = (log.log_entry || '').split('-');
        return {
          id: log.id,
          timestamp: log.created_at || new Date().toISOString(),
          module: log.table_name || parts[0] || 'System',
          action: log.action_type || parts[1] || 'Activity',
          raw: log.log_entry || [log.username, log.action_type, log.table_name, log.status].filter(Boolean).join(' · ')
        };
      });

      setLogs(filtered);
    } catch (error) {
      console.error("Log fetch failed", error);
      toast.error("Could not refresh the audit log.");
    } finally {
      setLoading(false);
    }
  };

  const handleExcel = async () => {
    if (logs.length === 0) return alert("No data to export");
    const XLSX = await import('xlsx');
    const ws = XLSX.utils.json_to_sheet(logs);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Logbook");
    XLSX.writeFile(wb, `Logbook_${fromDate}_to_${toDate}.xlsx`);
  };

  const handlePDF = async () => {
    if (logs.length === 0) return alert("No data to print");
    const { jsPDF } = await import('jspdf');
    await import('jspdf-autotable');
    const doc = new jsPDF();
    doc.text("System Logbook", 14, 15);
    doc.text(`Period: ${fromDate} to ${toDate}`, 14, 22);

    const tableColumn = ["Timestamp", "Module", "Action Performed"];
    const tableRows = logs.map(log => [
      new Date(log.timestamp).toLocaleString(),
      log.module,
      `${log.action} on ${log.module}`
    ]);

    doc.autoTable({
      head: [tableColumn],
      body: tableRows,
      startY: 30,
      theme: 'grid'
    });
    doc.save(`Logbook_${fromDate}_to_${toDate}.pdf`);
  };

  return (
    <div className="h-[calc(100vh-12rem)] flex flex-col space-y-4">
      {/* Filter Header matching Screenshot */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex flex-col md:flex-row justify-between items-center gap-4 flex-shrink-0">
        <div className="flex items-center gap-2 text-slate-800 font-black uppercase text-sm">
          <Flag size={18} /> Logbook
        </div>

        <div className="flex items-center gap-6">
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold text-slate-500 uppercase">From :</span>
            <input
              type="date"
              value={fromDate}
              onChange={e => setFromDate(e.target.value)}
              className="bg-white border border-slate-200 rounded-lg px-3 py-1 text-xs font-bold outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold text-slate-500 uppercase">To :</span>
            <input
              type="date"
              value={toDate}
              onChange={e => setToDate(e.target.value)}
              className="bg-white border border-slate-200 rounded-lg px-3 py-1 text-xs font-bold outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>
          <div className="flex gap-2 ml-4">
            <button onClick={handleExcel} className="bg-blue-600 text-white px-4 py-1 rounded-lg text-[10px] font-black uppercase hover:bg-blue-700 transition-all shadow-md">
              Excel
            </button>
            <button onClick={handlePDF} className="bg-blue-600 text-white px-4 py-1 rounded-lg text-[10px] font-black uppercase hover:bg-blue-700 transition-all shadow-md">
              PDF
            </button>
          </div>
        </div>
      </div>

      <div className="flex-1 bg-white rounded-xl border border-slate-200 shadow-sm flex flex-col min-h-0 overflow-hidden">
        {logs.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-slate-400 py-20">
            <p className="text-sm font-bold uppercase tracking-widest">There are no records to display</p>
          </div>
        ) : (
          <div className="flex-1 overflow-auto">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-10 bg-slate-50">
                <tr className="border-b border-slate-200">
                  <th className="px-6 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest w-48">Timestamp</th>
                  <th className="px-6 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest w-48">Module / Table</th>
                  <th className="px-6 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest">Action Performed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/50 transition-colors">
                    <td className="px-6 py-3 text-xs font-bold text-slate-500">
                      {new Date(log.timestamp).toLocaleString()}
                    </td>
                    <td className="px-6 py-3">
                      <span className="bg-blue-50 text-blue-700 px-2 py-0.5 rounded text-[9px] font-black uppercase tracking-tighter">
                        {log.module}
                      </span>
                    </td>
                    <td className="px-6 py-3 text-xs font-black text-slate-700 uppercase tracking-widest">
                      {log.action} operation performed on {log.module}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function ItemStatementReportView({ products, departments }) {
  const [fromDate, setFromDate] = useState(new Date().toISOString().split('T')[0]);
  const [toDate, setToDate] = useState(new Date().toISOString().split('T')[0]);
  const [searchItem, setSearchItem] = useState('');
  const [reportData, setReportData] = useState([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [openingStock, setOpeningStock] = useState(0);

  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(20);

  const filteredData = reportData;
  const totalPages = Math.ceil(filteredData.length / rowsPerPage);
  const paginatedData = filteredData.slice((currentPage - 1) * rowsPerPage, currentPage * rowsPerPage);

  const handleShow = async () => {
    if (!searchItem) return alert("Please search and select an item first");
    setIsGenerating(true);
    try {
      const selectedProduct = products.find(p =>
        (p.name || '').toLowerCase().includes(searchItem.toLowerCase()) ||
        (p.barcode || '').toLowerCase() === searchItem.toLowerCase()
      );

      if (!selectedProduct) {
        alert("Item not found");
        return;
      }

      // 1. Fetch transactions
      const purchaseItems = await dbSync.fetch(DB_SCHEMA.PURCHASE_ITEMS.table, { eq: { column: 'product_id', value: selectedProduct.id } });
      const orderItems = await dbSync.fetch(DB_SCHEMA.ORDER_ITEMS.table, { eq: { column: 'product_id', value: selectedProduct.id } });
      const allPurchases = await dbSync.fetch(DB_SCHEMA.PURCHASES.table);
      const allOrders = await dbSync.fetch(DB_SCHEMA.ORDERS.table);

      // 2. Calculate Opening Stock (Stock before fromDate)
      const priorPurchases = purchaseItems.filter(pi => {
        const p = allPurchases.find(pur => pur.id === pi.purchase_id);
        return p && new Date(p.bill_date).toISOString().split('T')[0] < fromDate;
      }).reduce((sum, item) => sum + (parseFloat(item.quantity) || 0), 0);

      const priorSales = orderItems.filter(oi => {
        const o = allOrders.find(ord => ord.id === oi.order_id);
        return o && o.status !== 'cancelled' && new Date(o.created_at).toISOString().split('T')[0] < fromDate;
      }).reduce((sum, item) => sum + (parseFloat(item.quantity) || 0), 0);

      // Simplified opening calculation
      const opening = (parseFloat(selectedProduct.stock) || 0) - (purchaseItems.reduce((sum, i) => sum + parseFloat(i.quantity), 0) - priorPurchases) + (orderItems.reduce((sum, i) => sum + parseFloat(i.quantity), 0) - priorSales);
      setOpeningStock(opening);

      // 3. Process transactions within date range
      const rangeTransactions = [];

      // Add Purchases
      purchaseItems.forEach(pi => {
        const p = allPurchases.find(pur => pur.id === pi.purchase_id);
        if (p) {
          const pDate = new Date(p.bill_date).toISOString().split('T')[0];
          if (pDate >= fromDate && pDate <= toDate) {
            rangeTransactions.push({
              date: p.bill_date,
              voucher: `PUR / ${p.bill_no}`,
              dept: departments.find(d => d.id === p.department_id)?.name || 'NA',
              itemName: selectedProduct.name,
              barcode: selectedProduct.barcode || '-',
              inQty: parseFloat(pi.quantity),
              outQty: 0,
              type: 'IN',
              timestamp: new Date(p.bill_date).getTime()
            });
          }
        }
      });

      // Add Sales
      orderItems.forEach(oi => {
        const o = allOrders.find(ord => ord.id === oi.order_id);
        if (o && o.status !== 'cancelled') {
          const oDate = new Date(o.created_at).toISOString().split('T')[0];
          if (oDate >= fromDate && oDate <= toDate) {
            rangeTransactions.push({
              date: o.created_at,
              voucher: `SALE / ${o.order_number}`,
              dept: 'SALES',
              itemName: selectedProduct.name,
              barcode: selectedProduct.barcode || '-',
              inQty: 0,
              outQty: parseFloat(oi.quantity),
              type: 'OUT',
              timestamp: new Date(o.created_at).getTime()
            });
          }
        }
      });

      // Sort by date
      rangeTransactions.sort((a, b) => a.timestamp - b.timestamp);

      // Calculate Running Closing
      let currentClosing = opening;
      const finalData = rangeTransactions.map(tr => {
        currentClosing = currentClosing + tr.inQty - tr.outQty;
        return { ...tr, closing: currentClosing, unit: selectedProduct.unit || 'PCS' };
      });

      setReportData(finalData);
    } catch (error) {
      console.error("Error generating item statement:", error);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleExcel = async () => {
    if (reportData.length === 0) return alert("No data to export");
    const XLSX = await import('xlsx');
    const ws = XLSX.utils.json_to_sheet(reportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Item Statement");
    XLSX.writeFile(wb, `Item_Statement_${searchItem}_${fromDate}.xlsx`);
  };

  const handlePDF = async () => {
    if (reportData.length === 0) return alert("No data to print");
    const { jsPDF } = await import('jspdf');
    await import('jspdf-autotable');
    const doc = new jsPDF('landscape');
    doc.text(`Item Statement: ${searchItem}`, 14, 15);
    doc.text(`Period: ${fromDate} to ${toDate}`, 14, 22);
    doc.text(`Opening Stock: ${openingStock.toFixed(2)}`, 14, 29);

    const tableColumn = ["V.Date", "Voucher", "Dept", "Item Name", "Barcode", "In Qty", "Out Qty", "Closing", "Unit"];
    const tableRows = reportData.map(item => [
      new Date(item.date).toLocaleDateString(),
      item.voucher,
      item.dept,
      item.itemName,
      item.barcode,
      item.inQty > 0 ? `+${item.inQty}` : '',
      item.outQty > 0 ? `-${item.outQty}` : '',
      item.closing.toFixed(2),
      item.unit
    ]);

    doc.autoTable({
      head: [tableColumn],
      body: tableRows,
      startY: 35,
      theme: 'grid'
    });
    doc.save(`Item_Statement_${searchItem}_${fromDate}.pdf`);
  };

  return (
    <div className="h-[calc(100vh-12rem)] flex flex-col space-y-4">
      <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm space-y-4 relative flex-shrink-0">
        <div className="flex items-center gap-2 text-blue-600 font-black uppercase text-sm mb-4">
          <Zap size={16} /> Item Statement Report
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-x-8 gap-y-4 items-center">
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold text-slate-500 uppercase w-20 text-right">From Date:</span>
            <input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} className="flex-1 bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-bold outline-none" />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold text-slate-500 uppercase w-20 text-right">To Date:</span>
            <input type="date" value={toDate} onChange={e => setToDate(e.target.value)} className="flex-1 bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-bold outline-none" />
          </div>
          <div className="md:col-span-1" />
          <div className="flex justify-end gap-2">
            <button onClick={handleShow} className="flex items-center gap-2 px-4 py-1.5 bg-blue-600 text-white rounded-lg text-xs font-black uppercase hover:bg-blue-700 transition-all shadow-md shadow-blue-200">
              <Search size={14} /> Show
            </button>
            <button onClick={handleExcel} className="flex items-center gap-2 px-4 py-1.5 bg-blue-600 text-white rounded-lg text-xs font-black uppercase hover:bg-blue-700 transition-all shadow-md shadow-blue-200">
              <FileJson size={14} /> Excel
            </button>
            <button onClick={handlePDF} className="flex items-center gap-2 px-4 py-1.5 bg-blue-600 text-white rounded-lg text-xs font-black uppercase hover:bg-blue-700 transition-all shadow-md shadow-blue-200">
              <Printer size={14} /> PDF
            </button>
          </div>

          <div className="md:col-span-2 md:col-start-2">
            <input
              type="text"
              value={searchItem}
              onChange={e => setSearchItem(e.target.value)}
              placeholder="Search for items..."
              className="w-full bg-slate-50 border border-slate-200 rounded-lg px-4 py-2 text-xs font-bold outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>
        </div>
      </div>

      <div className="flex-1 bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm flex flex-col">
        <div className="flex-1 overflow-auto">
          <table className="w-full text-left border-collapse min-w-[1000px]">
            <thead className="sticky top-0 z-10 bg-slate-50">
              <tr className="border-b border-slate-200">
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest">V.Date</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest">Voucher</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest">Department</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest">Item Name</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest">Barcode</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-center">In Qty</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-center">Out Qty</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-right">Closing</th>
                <th className="px-4 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest">Unit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {/* Opening Row */}
              <tr className="bg-red-50/50 sticky top-[41px] z-[5]">
                <td colSpan={3} />
                <td className="px-4 py-2 text-xs font-black text-red-600 uppercase">Opening</td>
                <td colSpan={3} />
                <td className="px-4 py-2 text-xs font-black text-red-600 text-right">{openingStock.toFixed(2)}</td>
                <td />
              </tr>
              {paginatedData.map((item, i) => (
                <tr key={i} className="hover:bg-slate-50/50 transition-colors">
                  <td className="px-4 py-2 text-xs font-bold text-slate-500">{new Date(item.date).toLocaleDateString()}</td>
                  <td className="px-4 py-2 text-xs font-black text-blue-700">{item.voucher}</td>
                  <td className="px-4 py-2 text-xs font-bold text-slate-600 uppercase">{item.dept}</td>
                  <td className="px-4 py-2 text-xs font-black text-slate-900 uppercase">{item.itemName}</td>
                  <td className="px-4 py-2 text-xs font-medium text-slate-500">{item.barcode}</td>
                  <td className="px-4 py-2 text-xs font-bold text-center text-emerald-600">{item.inQty > 0 ? `+${item.inQty.toFixed(2)}` : ''}</td>
                  <td className="px-4 py-2 text-xs font-bold text-center text-red-600">{item.outQty > 0 ? `-${item.outQty.toFixed(2)}` : ''}</td>
                  <td className="px-4 py-2 text-xs font-black text-right text-slate-900">{item.closing.toFixed(2)}</td>
                  <td className="px-4 py-2 text-xs font-bold text-slate-500 uppercase">{item.unit}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex-shrink-0">
          <PaginationFooter
            currentPage={currentPage}
            totalPages={totalPages}
            rowsPerPage={rowsPerPage}
            setRowsPerPage={setRowsPerPage}
            setCurrentPage={setCurrentPage}
            totalRecords={filteredData.length}
          />
        </div>
      </div>
    </div>
  );
}

function StockReportView({ products, purchases, orders, categories, departments }) {
  const [fromDate, setFromDate] = useState(new Date().toISOString().split('T')[0]);
  const [toDate, setToDate] = useState(new Date().toISOString().split('T')[0]);
  const [dept, setDept] = useState('All');
  const [group, setGroup] = useState('All');
  const [searchItem, setSearchItem] = useState('');
  const [reportData, setReportData] = useState([]);
  const [isGenerating, setIsGenerating] = useState(false);

  const handleShow = async () => {
    setIsGenerating(true);
    try {
      // 1. Fetch relevant stock transactions (Purchase Items and Order Items)
      const purchaseItems = await dbSync.fetch(DB_SCHEMA.PURCHASE_ITEMS.table);
      const orderItems = await dbSync.fetch(DB_SCHEMA.ORDER_ITEMS.table);
      const allPurchases = await dbSync.fetch(DB_SCHEMA.PURCHASES.table);
      const allOrders = await dbSync.fetch(DB_SCHEMA.ORDERS.table);

      // 2. Process products one by one
      const stockSummary = products.map(product => {
        // Filter by group (category) - Support both ID and Name
        const productCategory = product.category_name || product.category || 'No Category';
        if (group !== 'All' && productCategory !== group) return null;

        // Filter by search
        if (searchItem && !(product.name || '').toLowerCase().includes(searchItem.toLowerCase())) return null;

        // Calculate Stock In/Out within range
        const inItems = purchaseItems.filter(pi => {
          const p = allPurchases.find(pur => pur.id === pi.purchase_id);
          if (!p) return false;
          const pDate = new Date(p.bill_date).toISOString().split('T')[0];
          return (pi.product_id === product.id || pi.product_name === product.name) && pDate >= fromDate && pDate <= toDate;
        });

        const outItems = orderItems.filter(oi => {
          const o = allOrders.find(ord => ord.id === oi.order_id);
          if (!o || o.status === 'cancelled') return false;
          const oDate = new Date(o.created_at).toISOString().split('T')[0];
          return (oi.product_id === product.id || oi.product_name === product.name) && oDate >= fromDate && oDate <= toDate;
        });

        const stockIn = inItems.reduce((sum, item) => sum + (parseFloat(item.quantity) || 0), 0);
        const stockOut = outItems.reduce((sum, item) => sum + (parseFloat(item.quantity) || 0), 0);

        // --- DIRECT STOCK DISPLAY (GROUND TRUTH) ---
        // For imported data, the 'stock' field in the product table is the current stock
        const closing = parseFloat(product.stock || 0);
        const opening = closing - stockIn + stockOut;

        return {
          srNo: 0,
          itemName: product.name,
          opening: opening,
          stockIn: stockIn,
          stockOut: stockOut,
          closing: closing,
          unit: product.unit_name || product.unit || 'PCS',
          saleRate: parseFloat(product.sale_rate || 0),
          amount: closing * parseFloat(product.sale_rate || 0),
          purcRate: parseFloat(product.purchase_rate || 0),
          purcAmount: closing * parseFloat(product.purchase_rate || 0),
          hsn: product.hsn_code || 'N/A',
          gstPercent: parseFloat(product.gst_percent || 0),
          cessPercent: parseFloat(product.cess_percent || 0)
        };
      }).filter(Boolean);

      setReportData(stockSummary.map((item, i) => ({ ...item, srNo: i + 1 })));
    } catch (error) {
      console.error("Error generating stock report:", error);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleExcel = async () => {
    if (reportData.length === 0) return alert("No data to export");
    const XLSX = await import('xlsx');
    const ws = XLSX.utils.json_to_sheet(reportData.map(item => ({
      "Sr No": item.srNo,
      "Item Name": item.itemName,
      "HSN Code": item.hsn,
      "GST %": item.gstPercent,
      "CESS %": item.cessPercent,
      "Opening": item.opening.toFixed(2),
      "Stock In": item.stockIn.toFixed(2),
      "Stock Out": item.stockOut.toFixed(2),
      "Closing": item.closing.toFixed(2),
      "Unit": item.unit,
      "Sale Rate": item.saleRate,
      "Amount": item.amount.toFixed(2),
      "Purchase Rate": item.purcRate,
      "Purchase Amount": item.purcAmount.toFixed(2)
    })));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Stock Report");
    XLSX.writeFile(wb, `Stock_Report_${fromDate}_to_${toDate}.xlsx`);
  };

  const handlePDF = async () => {
    if (reportData.length === 0) return alert("No data to print");
    const { jsPDF } = await import('jspdf');
    await import('jspdf-autotable');
    const doc = new jsPDF('landscape');
    doc.text("Stock Report", 14, 15);
    doc.text(`Period: ${fromDate} to ${toDate}`, 14, 22);

    const tableColumn = ["Sr No", "Item Name", "HSN", "GST %", "CESS %", "Opening", "Stock In", "Stock Out", "Closing", "Unit", "Sale Rate", "Amount"];
    const tableRows = reportData.map((item, i) => [
      item.srNo,
      item.itemName,
      item.hsn,
      item.gstPercent,
      item.cessPercent,
      item.opening.toFixed(2),
      item.stockIn.toFixed(2),
      item.stockOut.toFixed(2),
      item.closing.toFixed(2),
      item.unit,
      item.saleRate,
      item.amount.toFixed(2)
    ]);

    doc.autoTable({
      head: [tableColumn],
      body: tableRows,
      startY: 30,
      theme: 'grid',
      styles: { fontSize: 8 }
    });
    doc.save(`Stock_Report_${fromDate}_to_${toDate}.pdf`);
  };

  const totals = useMemo(() => {
    return {
      qty: reportData.reduce((sum, item) => sum + item.closing, 0),
      amount: reportData.reduce((sum, item) => sum + item.amount, 0),
      purcAmount: reportData.reduce((sum, item) => sum + item.purcAmount, 0)
    };
  }, [reportData]);

  return (
    <div className="h-[calc(100vh-12rem)] flex flex-col space-y-4">
      <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm space-y-4 flex-shrink-0">
        <div className="flex items-center gap-2 text-blue-600 font-black uppercase text-sm mb-4">
          <Activity size={16} /> Stock Report
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-x-8 gap-y-4 items-center">
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold text-slate-500 uppercase w-20">From Date:</span>
            <input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} className="flex-1 bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-bold outline-none" />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold text-slate-500 uppercase w-20">To Date:</span>
            <input type="date" value={toDate} onChange={e => setToDate(e.target.value)} className="flex-1 bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-bold outline-none" />
          </div>
          <div className="flex items-center gap-2 col-span-2">
            <span className="text-[10px] font-bold text-slate-500 uppercase w-20">Department:</span>
            <select value={dept} onChange={e => setDept(e.target.value)} className="flex-1 bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-bold outline-none">
              <option>All</option>
              {departments.map(d => <option key={d.id} value={d.name}>{d.name}</option>)}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold text-slate-500 uppercase w-20">Item Group:</span>
            <select value={group} onChange={e => setGroup(e.target.value)} className="flex-1 bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-bold outline-none">
              <option>All</option>
              {categories.map(c => <option key={c.id} value={c.name}>{c.name}</option>)}
            </select>
          </div>
          <div className="md:col-span-2">
            <input
              type="text"
              value={searchItem}
              onChange={e => setSearchItem(e.target.value)}
              placeholder="Search for items..."
              className="w-full bg-slate-50 border border-slate-200 rounded-lg px-4 py-2 text-xs font-bold outline-none"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button onClick={handleShow} className="flex items-center gap-2 px-4 py-1.5 border border-blue-600 text-blue-600 rounded-lg text-xs font-black uppercase hover:bg-blue-50 transition-all">
              <Search size={14} /> Show
            </button>
            <button onClick={handleExcel} className="flex items-center gap-2 px-4 py-1.5 border border-blue-600 text-blue-600 rounded-lg text-xs font-black uppercase hover:bg-blue-50 transition-all">
              <FileJson size={14} /> Excel
            </button>
            <button onClick={handlePDF} className="flex items-center gap-2 px-4 py-1.5 border border-blue-600 text-blue-600 rounded-lg text-xs font-black uppercase hover:bg-blue-50 transition-all">
              <Printer size={14} /> PDF
            </button>
          </div>
        </div>
      </div>

      <div className="flex-1 bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm flex flex-col">
        <div className="flex-1 overflow-auto">
          <table className="w-full text-left border-collapse min-w-[1600px]">
            <thead className="sticky top-0 z-10 bg-slate-50">
              <tr className="border-b border-slate-200">
                <th className="px-3 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest w-16">Sr No</th>
                <th className="px-3 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest">Item Name</th>
                <th className="px-3 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-center">HSN Code</th>
                <th className="px-3 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-center">GST %</th>
                <th className="px-3 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-center">CESS %</th>
                <th className="px-3 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-center">Opening</th>
                <th className="px-3 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-center">Stock In</th>
                <th className="px-3 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-center">Stock Out</th>
                <th className="px-3 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-center">Closing</th>
                <th className="px-3 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-center">Unit</th>
                <th className="px-3 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-center">Sale Rate</th>
                <th className="px-3 py-3 text-[10px] font-black text-slate-800 uppercase tracking-widest text-center">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {reportData.map((item, i) => (
                <tr key={i} className="hover:bg-slate-50/50">
                  <td className="px-3 py-2 text-xs font-bold text-slate-500">{item.srNo}</td>
                  <td className="px-3 py-2 text-xs font-black text-slate-900 uppercase">{item.itemName}</td>
                  <td className="px-3 py-2 text-xs font-bold text-center">{item.hsn}</td>
                  <td className="px-3 py-2 text-xs font-black text-center">{item.gstPercent}</td>
                  <td className="px-3 py-2 text-xs font-black text-center">{item.cessPercent}</td>
                  <td className="px-3 py-2 text-xs font-bold text-center">{item.opening.toFixed(2)}</td>
                  <td className="px-3 py-2 text-xs font-bold text-center text-emerald-600">+{item.stockIn.toFixed(2)}</td>
                  <td className="px-3 py-2 text-xs font-bold text-center text-red-600">-{item.stockOut.toFixed(2)}</td>
                  <td className="px-3 py-2 text-xs font-black text-center">{item.closing.toFixed(2)}</td>
                  <td className="px-3 py-2 text-xs font-bold text-center uppercase">{item.unit}</td>
                  <td className="px-3 py-2 text-xs font-bold text-center">{item.saleRate}</td>
                  <td className="px-3 py-2 text-xs font-black text-center">{item.amount.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="bg-blue-800 text-white font-black flex justify-between px-6 py-2 items-center flex-shrink-0">
            <span className="text-[10px] uppercase tracking-widest">Grand Total</span>
            <div className="flex gap-12">
               <div className="flex gap-3 items-center">
                  <span className="text-[9px] uppercase tracking-widest opacity-60">Total Closing Stock:</span>
                  <span className="text-sm">{totals.qty.toFixed(2)}</span>
               </div>
               <div className="flex gap-3 items-center border-l border-white/20 pl-12">
                  <span className="text-[9px] uppercase tracking-widest opacity-60">Stock Value (Sale):</span>
                  <span className="text-sm">₹{totals.amount.toLocaleString()}</span>
               </div>
               <div className="flex gap-3 items-center border-l border-white/20 pl-12">
                  <span className="text-[9px] uppercase tracking-widest opacity-60">Stock Value (Purc):</span>
                  <span className="text-sm">₹{totals.purcAmount.toLocaleString()}</span>
               </div>
            </div>
        </div>
      </div>
    </div>
  );
}

function UnderDevelopmentView({ title }) {
  return (
    <div className="flex flex-col items-center justify-center py-20 bg-white rounded-xl border border-slate-200 shadow-sm">
      <div className="p-4 bg-blue-50 rounded-full text-blue-600 mb-4">
        <Settings size={48} className="animate-spin-slow" />
      </div>
      <h3 className="text-lg font-black text-slate-800 uppercase tracking-widest">{title}</h3>
      <p className="text-slate-400 font-bold uppercase text-[10px] mt-2 tracking-widest">This module is currently under development</p>
    </div>
  );
}

// --- Master Views using Generic MasterListView ---
const CategoriesView = (props) => (
  <MasterListView
    {...props}
    bucket="categories"
    customColumnMapping={{
      'dtname': 'name',
      'imagename': 'image_url',
      'id': 'id'
    }}
    fields={[
      { name: 'name', label: 'Category Name', type: 'text', required: true },
      { name: 'image_url', label: 'Image', type: 'image' },
      { name: 'is_active', label: 'Active', type: 'boolean' }
    ]}
  />
);

const SubcategoriesView = (props) => (
  <MasterListView
    {...props}
    bucket="subcategories"
    customColumnMapping={{
      'dtname': 'name',
      'imagename': 'image_url',
      'id': 'id'
    }}
    fields={[
      { name: 'category_id', label: 'Parent Category', type: 'category-search', required: true },
      { name: 'name', label: 'Subcategory Name', type: 'text', required: true },
      { name: 'image_url', label: 'Image', type: 'image' },
      { name: 'is_active', label: 'Active', type: 'boolean' }
    ]}
  />
);

const BrandsView = (props) => (
  <MasterListView
    {...props}
    bucket="brands"
    fields={[
      { name: 'name', label: 'Brand Name', type: 'text', required: true },
      { name: 'image_url', label: 'Brand Photo', type: 'image' },
      { name: 'is_active', label: 'Active', type: 'boolean' }
    ]}
  />
);

const UnitsView = (props) => (
  <MasterListView
    {...props}
    fields={[
      { name: 'name', label: 'Unit Name', type: 'text', required: true },
      { name: 'short_name', label: 'Short Name', type: 'text' },
      { name: 'is_active', label: 'Active', type: 'boolean' }
    ]}
  />
);

const DepartmentsView = (props) => (
  <MasterListView
    {...props}
    fields={[
      { name: 'name', label: 'Department Name', type: 'text', required: true },
      { name: 'code', label: 'Department Code', type: 'text' },
      { name: 'description', label: 'Description', type: 'text' },
      { name: 'is_active', label: 'Active', type: 'boolean' }
    ]}
  />
);

const HSNMasterView = (props) => (
  <MasterListView
    {...props}
    fields={[
      { name: 'hsn_code', label: 'HSN Code', type: 'text', required: true },
      { name: 'description', label: 'Description', type: 'text' },
      { name: 'gst_percent', label: 'GST %', type: 'number' },
      { name: 'is_active', label: 'Active', type: 'boolean' }
    ]}
  />
);

const AccountsView = (props) => (
  <MasterListView
    {...props}
    fields={[
      { name: 'name', label: 'Account Name', type: 'text', required: true },
      { name: 'account_type', label: 'Type', type: 'select', required: true, options: [{value: 'Customer', label: 'Customer'}, {value: 'Supplier', label: 'Supplier'}] },
      { name: 'mobile', label: 'Mobile', type: 'tel' },
      { name: 'email', label: 'Email', type: 'email' },
      { name: 'address', label: 'Address', type: 'text' },
      { name: 'gst_no', label: 'GSTIN', type: 'text' },
      { name: 'pan_no', label: 'PAN', type: 'text' },
      { name: 'current_balance', label: 'Current Balance', type: 'number' },
      { name: 'credit_limit', label: 'Credit Limit', type: 'number' },
      { name: 'is_active', label: 'Active', type: 'boolean' }
    ]}
  />
);

const AdminUsersView = (props) => (
  <MasterListView
    {...props}
    fields={[
      { name: 'username', label: 'Username', type: 'text', required: true },
      { name: 'name', label: 'Full Name', type: 'text' },
      { name: 'role', label: 'Role', type: 'select', options: [{value: 'admin', label: 'Admin'}, {value: 'manager', label: 'Manager'}] }
    ]}
  />
);

const UsersView = (props) => (
  <MasterListView
    {...props}
    fields={[
      { name: 'name', label: 'Customer Name', type: 'text', required: true },
      { name: 'mobile', label: 'Mobile', type: 'text', required: true },
      { name: 'email', label: 'Email', type: 'text' },
      { name: 'is_active', label: 'Active', type: 'boolean' }
    ]}
  />
);

const BannersView = (props) => (
  <MasterListView
    {...props}
    bucket="banners"
    filterField="banner_type"
    filterOptions={[
      { value: 'top_slider', label: 'Hero / Main' },
      { value: 'top', label: 'Top' },
      { value: 'middle', label: 'Middle' },
      { value: 'bottom', label: 'Bottom' },
      { value: 'category', label: 'Category' },
      { value: 'product_section', label: 'Product Section' },
      { value: 'offer', label: 'Offer' },
      { value: 'popup', label: 'Popup' },
      { value: 'app', label: 'App' }
    ]}
    fields={[
      { name: 'title', label: 'Banner Title', type: 'text', required: true },
      { name: 'image_url', label: 'Banner Image', type: 'image', required: true },
      { name: 'banner_type', label: 'Placement', type: 'select', required: true, options: [
        { value: 'top_slider', label: 'Hero / Main Banner' },
        { value: 'top', label: 'Top Banner' },
        { value: 'middle', label: 'Middle Banner' },
        { value: 'bottom', label: 'Bottom Banner' },
        { value: 'category', label: 'Category Banner' },
        { value: 'product_section', label: 'Product Section Banner' },
        { value: 'offer', label: 'Offer Banner' },
        { value: 'popup', label: 'Popup Banner' },
        { value: 'app', label: 'App Banner' }
      ] },
      { name: 'sort_order', label: 'Display Order', type: 'number' },
      { name: 'link_type', label: 'Click Action', type: 'select', required: true, options: [
        { value: 'none', label: 'None' },
        { value: 'product', label: 'Link to Product' },
        { value: 'category', label: 'Link to Category' },
        { value: 'brand', label: 'Link to Brand' },
        { value: 'url', label: 'Open URL' }
      ]},
      {
        name: 'link_id',
        label: 'Linked Products',
        type: 'product-multi-search',
        condition: (formData) => formData.link_type === 'product'
      },
      {
        name: 'link_id',
        label: 'Linked Category',
        type: 'category-search',
        condition: (formData) => formData.link_type === 'category'
      },
      {
        name: 'link_id',
        label: 'Linked Brand',
        type: 'select',
        required: true,
        options: (props.brands || [])
          .filter(brand => brand.is_active !== false && brand.is_deleted !== true && brand.name?.trim() && /^[1-9]\d*$/.test(String(brand.id)))
          .map(brand => ({ value: String(brand.id), label: brand.name.trim() }))
          .sort((a, b) => a.label.localeCompare(b.label)),
        condition: (formData) => formData.link_type === 'brand'
      },
      {
        name: 'link_url',
        label: 'Target URL',
        type: 'text',
        required: true,
        condition: (formData) => formData.link_type === 'url'
      },
      { name: 'start_date', label: 'Start Date', type: 'date' },
      { name: 'end_date', label: 'End Date', type: 'date' },
      { name: 'is_active', label: 'Active', type: 'boolean' }
    ]}
  />
);

const CouponsView = (props) => (
  <MasterListView
    {...props}
    fields={[
      { name: 'code', label: 'Coupon Code', type: 'text', required: true },
      { name: 'discount_type', label: 'Type', type: 'select', options: [{value: 'percentage', label: 'Percentage'}, {value: 'flat', label: 'Flat Amount'}] },
      { name: 'discount_value', label: 'Value', type: 'number', required: true },
      { name: 'min_order_amount', label: 'Min Order', type: 'number' },
      { name: 'max_discount', label: 'Max Discount', type: 'number' },
      { name: 'valid_from', label: 'Valid From', type: 'date' },
      { name: 'valid_to', label: 'Expiry Date', type: 'date' },
      { name: 'usage_limit', label: 'Usage Limit', type: 'number' },
      { name: 'per_user_limit', label: 'Per Customer Limit', type: 'number' },
      { name: 'applies_to', label: 'Applies To', type: 'select', options: [{ value: 'all', label: 'All items' }, { value: 'product', label: 'Product' }, { value: 'category', label: 'Category' }] },
      { name: 'applies_to_id', label: 'Target Item / Category ID', type: 'number' },
      { name: 'is_active', label: 'Active', type: 'boolean' }
    ]}
  />
);

const OffersView = (props) => (
  <MasterListView
    {...props}
    bucket="images"
    fields={[
      { name: 'title', label: 'Offer Title', type: 'text', required: true },
      { name: 'description', label: 'Description', type: 'text' },
      { name: 'offer_type', label: 'Offer Type', type: 'select', options: [{value: 'BOGO', label: 'Buy X Get Y'}, {value: 'Percentage', label: 'Percentage Discount'}, {value: 'Fixed', label: 'Fixed Amount'}, {value: 'Discount', label: 'Flat Discount (legacy)'}, {value: 'Bundle', label: 'Bundle Offer (not applied in POS)'}] },
      { name: 'buy_qty', label: 'Buy Qty', type: 'number' },
      { name: 'get_qty', label: 'Get Qty', type: 'number' },
      { name: 'discount_value', label: 'Discount Value', type: 'number' },
      { name: 'min_order_amount', label: 'Min Order Amount', type: 'number' },
      { name: 'applies_to_type', label: 'Applies To', type: 'select', options: [{ value: 'all', label: 'All items' }, { value: 'product', label: 'Product' }, { value: 'category', label: 'Category' }] },
      { name: 'applies_to_id', label: 'Target Item / Category ID', type: 'number' },
      { name: 'valid_from', label: 'Valid From', type: 'date' },
      { name: 'valid_to', label: 'Valid To', type: 'date' },
      { name: 'banner_image', label: 'Banner Image', type: 'image' },
      { name: 'is_active', label: 'Active', type: 'boolean' }
    ]}
  />
);

const PincodesView = (props) => (
  <MasterListView
    {...props}
    fields={[
      { name: 'pincode', label: 'Pincode', type: 'text', required: true },
      { name: 'city', label: 'City', type: 'text' },
      { name: 'delivery_charge', label: 'Delivery Charge', type: 'number' },
      { name: 'min_order_amount', label: 'Min Order Amount', type: 'number' },
      { name: 'is_serviceable', label: 'Serviceable', type: 'boolean' },
      { name: 'is_active', label: 'Active', type: 'boolean' }
    ]}
  />
);

const AddressesView = (props) => (
  <MasterListView
    {...props}
    fields={[
      { name: 'user_id', label: 'Customer', type: 'select', options: props.users?.map(u => ({ value: u.id, label: u.name || u.phone })), required: true },
      { name: 'name', label: 'Name', type: 'text', required: true },
      { name: 'phone', label: 'Phone', type: 'text', required: true },
      { name: 'address_type', label: 'Type', type: 'select', options: [{value: 'Home', label: 'Home'}, {value: 'Work', label: 'Work'}, {value: 'Other', label: 'Other'}] },
      { name: 'address_line1', label: 'Address Line 1', type: 'text', required: true },
      { name: 'landmark', label: 'Landmark', type: 'text' },
      { name: 'pincode', label: 'Pincode', type: 'text', required: true }
    ]}
  />
);

const WalletView = () => {
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [customers, setCustomers] = useState([]);
  const [loginCandidates, setLoginCandidates] = useState([]);
  const [customerCandidates, setCustomerCandidates] = useState([]);
  const [selectedLoginId, setSelectedLoginId] = useState('');
  const [selectedLinkUserId, setSelectedLinkUserId] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [type, setType] = useState('credit');
  const [saving, setSaving] = useState(false);
  const [linking, setLinking] = useState(false);
  const [loadingCustomers, setLoadingCustomers] = useState(true);
  const [loadError, setLoadError] = useState('');

  const loadWalletCustomers = useCallback(async () => {
    setLoadingCustomers(true);
    setLoadError('');
    try {
      const [walletResult, loginResult, customerResult] = await Promise.all([
        supabase.rpc('admin_list_wallet_customers'),
        supabase.rpc('admin_list_wallet_login_candidates'),
        supabase.rpc('admin_list_wallet_link_customers'),
      ]);
      const failedResult = [walletResult, loginResult, customerResult].find((result) => result.error);
      if (failedResult) throw failedResult.error;
      if (
        !Array.isArray(walletResult.data) ||
        !Array.isArray(loginResult.data) ||
        !Array.isArray(customerResult.data)
      ) {
        throw new Error('Wallet customer lookup returned an invalid response');
      }
      setCustomers(walletResult.data);
      setLoginCandidates(loginResult.data);
      setCustomerCandidates(customerResult.data);
      setSelectedCustomer((current) =>
        current
          ? walletResult.data.find((customer) =>
              String(customer.user_id) === String(current.user_id) &&
              String(customer.tenant_id) === String(current.tenant_id)
            ) || null
          : null
      );
    } catch (error) {
      setLoadError(error.message || 'Unable to load wallet customers');
      setCustomers([]);
      setLoginCandidates([]);
      setCustomerCandidates([]);
    } finally {
      setLoadingCustomers(false);
    }
  }, []);

  useEffect(() => {
    loadWalletCustomers();
  }, [loadWalletCustomers]);

  const filteredCustomers = customers.filter((customer) => {
    const searchableText = [
      customer.customer_name,
      customer.customer_phone,
      customer.customer_email,
      customer.company_code,
      customer.user_id,
    ].filter(Boolean).join(' ').toLowerCase();
    return searchableText.includes(searchTerm.trim().toLowerCase());
  });

  const linkCustomerLogin = async () => {
    const customer = customerCandidates.find(
      (candidate) => String(candidate.user_id) === selectedLinkUserId
    );
    const login = loginCandidates.find(
      (candidate) => candidate.auth_user_id === selectedLoginId
    );
    if (!customer || !login) {
      toast.error('Select both a signed-in account and a customer record');
      return;
    }
    const loginLabel = login.login_email || login.login_phone || login.auth_user_id;
    const customerLabel = customer.customer_name || `Customer #${customer.user_id}`;
    if (!window.confirm(`Link login ${loginLabel} to ${customerLabel} (${customer.company_code})?`)) {
      return;
    }

    setLinking(true);
    try {
      const { data, error } = await supabase.rpc('admin_link_wallet_customer', {
        p_auth_user_id: login.auth_user_id,
        p_user_id: customer.user_id,
        p_tenant_id: customer.tenant_id,
        p_company_code: customer.company_code,
      });
      if (error) throw error;
      if (data !== true) throw new Error('Customer account link was not confirmed by Supabase');
      toast.success(`Linked ${loginLabel} to ${customerLabel}`);
      setSelectedLoginId('');
      setSelectedLinkUserId('');
      await loadWalletCustomers();
    } catch (error) {
      toast.error(error.message || 'Unable to link this login to the customer');
    } finally {
      setLinking(false);
    }
  };

  const adjustWallet = async () => {
    const numericAmount = Number(amount);
    if (!selectedCustomer?.user_id || !Number.isFinite(numericAmount) || numericAmount <= 0 || !reason.trim()) {
      toast.error('Select a customer and enter a positive amount with a reason');
      return;
    }
    if (type === 'debit' && numericAmount > Number(selectedCustomer.wallet_balance || 0)) {
      toast.error('Debit amount cannot exceed the customer wallet balance');
      return;
    }
    const customerName = selectedCustomer.customer_name || `Customer #${selectedCustomer.user_id}`;
    if (!window.confirm(`Confirm ${type} of ₹${numericAmount.toLocaleString('en-IN')} ${type === 'credit' ? 'to' : 'from'} ${customerName}'s wallet?`)) {
      return;
    }
    setSaving(true);
    try {
      const data = await dbSync.executeAtomic('admin_adjust_wallet_atomic', {
        p_user_id: selectedCustomer.user_id,
        p_tenant_id: selectedCustomer.tenant_id,
        p_company_code: selectedCustomer.company_code,
        p_amount: numericAmount,
        p_type: type,
        p_reason: reason.trim(),
      }, DB_SCHEMA.WALLET_MASTER.table, 'ADMIN_WALLET_ADJUST');
      if (data !== true) throw new Error('Wallet adjustment was not confirmed by the backend');
      toast.success(`₹${numericAmount.toLocaleString('en-IN')} ${type === 'credit' ? 'added to' : 'deducted from'} customer wallet`);
      setAmount('');
      setReason('');
      await loadWalletCustomers();
    } catch (error) {
      toast.error(error.message || 'Wallet adjustment failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="text-base font-black uppercase tracking-widest text-slate-800">Wallet Master</h2>
        <p className="mt-1 text-[10px] font-bold uppercase tracking-widest text-slate-400">Wallet credits and debits update the shared wallet balance and ledger only; they do not create sales orders. Link each signed-in account to its existing customer record before managing that wallet.</p>
      </div>
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 shadow-sm">
        <h3 className="text-xs font-black uppercase tracking-widest text-amber-900">Link a customer login</h3>
        <p className="mt-1 text-[10px] text-amber-800">As Super Admin, match a signed-in app account to its existing customer record. Check the login contact and customer details before linking.</p>
        <div className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-[1fr_1fr_auto]">
          <select
            aria-label="Signed-in customer account"
            value={selectedLoginId}
            onChange={(event) => setSelectedLoginId(event.target.value)}
            className="min-w-0 rounded-lg border border-amber-200 bg-white p-2 text-xs"
          >
            <option value="">Select signed-in account</option>
            {loginCandidates.map((login) => (
              <option key={login.auth_user_id} value={login.auth_user_id}>
                {[login.login_email, login.login_phone, `Login ${new Date(login.last_login_at).toLocaleDateString('en-IN')}`].filter(Boolean).join(' · ')}
              </option>
            ))}
          </select>
          <select
            aria-label="Customer record to link"
            value={selectedLinkUserId}
            onChange={(event) => setSelectedLinkUserId(event.target.value)}
            className="min-w-0 rounded-lg border border-amber-200 bg-white p-2 text-xs"
          >
            <option value="">Select existing customer</option>
            {customerCandidates.map((customer) => (
              <option
                key={`${customer.tenant_id}-${customer.user_id}`}
                value={String(customer.user_id)}
              >
                {[customer.customer_name, customer.customer_phone, customer.company_code].filter(Boolean).join(' · ')}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={linkCustomerLogin}
            disabled={linking || !selectedLoginId || !selectedLinkUserId}
            className="rounded-lg bg-amber-600 px-4 py-2 text-[10px] font-black uppercase text-white disabled:opacity-50"
          >
            {linking ? 'Linking...' : 'Link Account'}
          </button>
        </div>
        {loginCandidates.length === 0 && !loadingCustomers && !loadError && (
          <p className="mt-2 text-[10px] text-amber-800">No unlinked signed-in customer accounts are available.</p>
        )}
        {customerCandidates.length === 0 && !loadingCustomers && !loadError && (
          <p className="mt-1 text-[10px] text-amber-800">No unlinked active customer records are available in your tenant.</p>
        )}
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm lg:col-span-2">
          <div className="border-b border-slate-100 p-3">
            <div className="flex gap-2">
              <input
                type="search"
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                placeholder="Search customer name, phone, or email"
                aria-label="Search wallet customers"
                className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-blue-500"
              />
              <button
                type="button"
                onClick={loadWalletCustomers}
                disabled={loadingCustomers}
                className="rounded-lg border border-slate-200 px-3 py-2 text-[10px] font-black uppercase text-slate-600 disabled:opacity-50"
              >
                {loadingCustomers ? 'Loading...' : 'Refresh'}
              </button>
            </div>
          </div>
          <div className="max-h-[60vh] overflow-auto">
            <table className="w-full text-left">
              <thead className="sticky top-0 bg-slate-50">
                <tr>
                  <th className="p-3 text-[10px] font-black uppercase">Customer Details</th>
                  <th className="p-3 text-[10px] font-black uppercase">Balance</th>
                  <th className="p-3 text-[10px] font-black uppercase">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredCustomers.map((customer) => (
                  <tr key={`${customer.tenant_id}-${customer.user_id}`} className={String(selectedCustomer?.user_id) === String(customer.user_id) ? 'bg-blue-50/60' : ''}>
                    <td className="p-3">
                      <p className="text-xs font-bold text-slate-800">{customer.customer_name || `Customer #${customer.user_id}`}</p>
                      <p className="mt-0.5 text-[10px] text-slate-500">{customer.customer_phone}</p>
                      {customer.customer_email && <p className="text-[10px] text-slate-400">{customer.customer_email}</p>}
                      <p className="mt-1 text-[9px] font-bold uppercase text-slate-400">{customer.company_code} · Last login {customer.last_login_at ? new Date(customer.last_login_at).toLocaleDateString('en-IN') : 'unknown'}</p>
                    </td>
                    <td className="p-3 text-xs font-black">₹{Number(customer.wallet_balance || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                    <td className="p-3">
                      <button
                        type="button"
                        onClick={() => setSelectedCustomer(customer)}
                        className="rounded-lg bg-blue-600 px-3 py-1.5 text-[10px] font-black uppercase text-white disabled:opacity-50"
                      >
                        Select
                      </button>
                    </td>
                  </tr>
                ))}
                {loadingCustomers && <tr><td colSpan="3" className="p-10 text-center text-xs font-bold text-slate-400">Loading linked customer wallets...</td></tr>}
                {!loadingCustomers && loadError && <tr><td colSpan="3" className="p-10 text-center text-xs font-bold text-red-500">{loadError}</td></tr>}
                {!loadingCustomers && !loadError && filteredCustomers.length === 0 && (
                  <tr><td colSpan="3" className="p-10 text-center text-xs font-bold text-slate-400">{searchTerm ? 'No linked customers match your search' : 'No customer wallets are linked yet. Link a login to its existing customer record above.'}</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <h3 className="text-xs font-black uppercase tracking-widest text-slate-700">Customer Wallet Adjustment</h3>
          {selectedCustomer ? (
            <div className="mt-3 rounded-lg bg-slate-50 p-3">
              <p className="text-xs font-black text-slate-800">{selectedCustomer.customer_name || `Customer #${selectedCustomer.user_id}`}</p>
              <p className="mt-1 text-[10px] text-slate-500">{selectedCustomer.customer_phone} · {selectedCustomer.company_code}</p>
              <p className="mt-2 text-[10px] font-bold uppercase text-slate-500">Current balance: ₹{Number(selectedCustomer.wallet_balance || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
            </div>
          ) : (
            <p className="mt-2 text-[10px] text-slate-400">Select a customer to continue</p>
          )}
          <select value={type} onChange={(event) => setType(event.target.value)} className="mt-4 w-full rounded-lg border border-slate-200 p-2 text-xs"><option value="credit">Credit</option><option value="debit">Debit</option></select>
          <input type="number" min="0.01" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="Amount" className="mt-2 w-full rounded-lg border border-slate-200 p-2 text-xs" />
          <input value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Reason" className="mt-2 w-full rounded-lg border border-slate-200 p-2 text-xs" />
          <button type="button" disabled={saving || !selectedCustomer} onClick={adjustWallet} className="mt-3 w-full rounded-lg bg-emerald-600 px-3 py-2 text-[10px] font-black uppercase text-white disabled:opacity-50">{saving ? 'Saving...' : type === 'credit' ? 'Add Money to Wallet' : 'Post Debit'}</button>
        </div>
      </div>
    </div>
  );
};

// New Master Views


const UserMasterView = (props) => {
  const standardRoles = [
    { value: 'super_admin', label: 'Super Admin' },
    { value: 'sales_manager', label: 'Sales Manager' },
    { value: 'inventory_head', label: 'Inventory Head' },
    { value: 'accountant', label: 'Accountant' }
  ];
  const storedRoles = (props.data || [])
    .map((user) => user.role)
    .filter(Boolean)
    .filter((role, index, roles) => roles.indexOf(role) === index)
    .map((role) => ({ value: role, label: role.replace(/_/g, ' ') }));
  const roleOptions = [...standardRoles];
  storedRoles.forEach((role) => {
    if (!roleOptions.some((option) => option.value === role.value)) roleOptions.push(role);
  });

  return (
    <MasterListView
      {...props}
      fields={[
        { name: 'username', label: 'Username', type: 'text', required: true },
        { name: 'full_name', label: 'Full Name', type: 'text' },
        { name: 'email', label: 'Email', type: 'email' },
        { name: 'phone', label: 'Phone', type: 'tel' },
        { name: 'role', label: 'Role', type: 'select', required: true, options: roleOptions },
        { name: 'is_active', label: 'Active', type: 'boolean' }
      ]}
    />
  );
};

const CreditsView = (props) => (
  <MasterListView
    {...props}
    fields={[
      { name: 'customer_id', label: 'Customer', type: 'select', options: props.deliveryCustomers?.map(u => ({ value: u.id, label: u.name || u.phone })), required: true },
      { name: 'amount', label: 'Credit Amount', type: 'number', required: true },
      { name: 'reason', label: 'Reason', type: 'text' }
    ]}
  />
);

const DeliveryBoysView = (props) => (
  <MasterListView
    {...props}
    fields={[
      { name: 'name', label: 'Delivery Boy Name', type: 'text', required: true },
      { name: 'phone', label: 'Phone', type: 'text', required: true },
      { name: 'vehicle_number', label: 'Vehicle Number', type: 'text' },
      { name: 'is_active', label: 'Active', type: 'boolean' }
    ]}
  />
);

const DeliveryCustomersView = (props) => (
  <MasterListView
    {...props}
    fields={[
      { name: 'name', label: 'Customer Name', type: 'text', required: true },
      { name: 'phone', label: 'Phone', type: 'text', required: true },
      { name: 'address', label: 'Address', type: 'text' },
      { name: 'pincode', label: 'Pincode', type: 'text' },
      { name: 'is_active', label: 'Active', type: 'boolean' }
    ]}
  />
);

const BillViewDeliveryView = (props) => <UnderDevelopmentView title="Bill View (Delivery)" />;
const PurchaseReportView = (props) => <UnderDevelopmentView title="Purchase Report" />;

const NMMartAppBuilderAI = ({ appConfig, setAppConfig, fetchInitialData }) => {
  const [prompt, setPrompt] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [chatHistory, setChatHistory] = useState([
    { type: 'ai', message: 'Namaste! Main NM MART App Builder AI hun. Aap app ka kya change karna chahte hain? (Theme colors, logo, layout, etc.)' }
  ]);
  const chatEndRef = useRef(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatHistory]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!prompt.trim() || isProcessing) return;

    const userMessage = prompt.trim();
    setPrompt('');
    setChatHistory(prev => [...prev, { type: 'user', message: userMessage }]);
    setIsProcessing(true);

    try {
      await new Promise(resolve => setTimeout(resolve, 1000));

      const lowerPrompt = userMessage.toLowerCase();
      let response = 'Samajh nahi aa raha, kripya clear instructions dijiye!';
      let updated = false;

      if (lowerPrompt.includes('theme') || lowerPrompt.includes('color') || lowerPrompt.includes('rang')) {
        if (lowerPrompt.includes('blue') || lowerPrompt.includes('neela')) {
          setAppConfig({ ...appConfig, primary_color: '#1E40AF', secondary_color: '#0F172A' });
          response = 'Successfully updated Theme to Blue. The app layout is now refreshed.';
          updated = true;
        } else if (lowerPrompt.includes('red') || lowerPrompt.includes('laal')) {
          setAppConfig({ ...appConfig, primary_color: '#DC2626', secondary_color: '#450A0A' });
          response = 'Successfully updated Theme to Red. The app layout is now refreshed.';
          updated = true;
        } else if (lowerPrompt.includes('green') || lowerPrompt.includes('hara')) {
          setAppConfig({ ...appConfig, primary_color: '#059669', secondary_color: '#064E3B' });
          response = 'Successfully updated Theme to Green. The app layout is now refreshed.';
          updated = true;
        }
      } else if (lowerPrompt.includes('logo') || lowerPrompt.includes('store name')) {
        if (lowerPrompt.includes('name')) {
          setAppConfig({ ...appConfig, store_name: 'NM MART' });
          response = 'Successfully updated Store Name to "NM MART". The app layout is now refreshed.';
          updated = true;
        }
      } else if (lowerPrompt.includes('wallet') || lowerPrompt.includes('disable')) {
        if (lowerPrompt.includes('disable')) {
          response = 'Successfully disabled Wallet Feature. The app layout is now refreshed.';
          updated = true;
        }
      }

      if (updated) {
        // Only include fields present in appConfig (which are only DB fields)
        const filteredAppConfig = {};
        Object.keys(appConfig).forEach(key => {
          filteredAppConfig[key] = appConfig[key];
        });
        filteredAppConfig.id = appConfig?.id || 'default';
        filteredAppConfig.updated_at = new Date().toISOString();
        await handleERPAction(DB_SCHEMA.APP_CONFIG.table, ACTION_TYPES.BULK_UPSERT, [filteredAppConfig]);
        fetchInitialData();
      }

      setChatHistory(prev => [...prev, { type: 'ai', message: response }]);
    } catch (error) {
      setChatHistory(prev => [...prev, { type: 'ai', message: 'Koi error aa gaya! Please try again!' }]);
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm">
        <div className="flex items-center gap-4 mb-4">
          <div className="p-3 bg-gradient-to-br from-blue-600 to-purple-600 rounded-xl text-white shadow-lg">
            <Bot size={28} />
          </div>
          <div>
            <h2 className="text-lg font-black text-slate-800 uppercase tracking-wider">NM MART APP BUILDER AI</h2>
            <p className="text-xs font-bold text-slate-400 uppercase tracking-wide">Change app design with natural language</p>
          </div>
        </div>

        <div className="bg-slate-50 p-4 rounded-lg border border-slate-100 mb-4">
          <h3 className="text-[10px] font-black text-slate-700 uppercase mb-2">Example commands:</h3>
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="bg-white px-3 py-1 rounded-full border border-slate-200 text-slate-700 font-semibold cursor-pointer hover:border-blue-300" onClick={() => setPrompt("Change theme to blue")}>Change theme to blue</span>
            <span className="bg-white px-3 py-1 rounded-full border border-slate-200 text-slate-700 font-semibold cursor-pointer hover:border-blue-300" onClick={() => setPrompt("Change theme to red")}>Change theme to red</span>
            <span className="bg-white px-3 py-1 rounded-full border border-slate-200 text-slate-700 font-semibold cursor-pointer hover:border-blue-300" onClick={() => setPrompt("Change store name")}>Change store name</span>
          </div>
        </div>

        <div className="h-80 overflow-y-auto bg-slate-50 rounded-xl border border-slate-200 mb-4 p-4 space-y-4">
          {chatHistory.map((msg, idx) => (
            <div key={idx} className={`flex gap-3 ${msg.type === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div className={`flex items-start gap-3 max-w-[70%] ${msg.type === 'user' ? 'flex-row-reverse' : ''}`}>
                <div className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 ${msg.type === 'user' ? 'bg-blue-600 text-white' : 'bg-purple-600 text-white'}`}>
                  {msg.type === 'user' ? <User size={16} /> : <Bot size={16} />}
                </div>
                <div className={`p-3 rounded-lg text-xs font-semibold ${msg.type === 'user' ? 'bg-blue-600 text-white' : 'bg-white text-slate-800 border border-slate-200'}`}>
                  {msg.message}
                </div>
              </div>
            </div>
          ))}
          {isProcessing && (
            <div className="flex justify-start">
              <div className="flex items-center gap-3 max-w-[70%]">
                <div className="w-8 h-8 rounded-full flex items-center justify-center bg-purple-600 text-white flex-shrink-0">
                  <Bot size={16} />
                </div>
                <div className="p-3 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 flex items-center gap-1">
                  <span className="w-2 h-2 bg-purple-400 rounded-full animate-bounce" style={{animationDelay: '0ms'}}></span>
                  <span className="w-2 h-2 bg-purple-400 rounded-full animate-bounce" style={{animationDelay: '100ms'}}></span>
                  <span className="w-2 h-2 bg-purple-400 rounded-full animate-bounce" style={{animationDelay: '200ms'}}></span>
                </div>
              </div>
            </div>
          )}
          <div ref={chatEndRef} />
        </div>

        <form onSubmit={handleSubmit} className="flex gap-3">
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            disabled={isProcessing}
            placeholder="Type your command here... (e.g., 'Change theme to green')"
            className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold text-slate-800 outline-none focus:ring-2 focus:ring-blue-400"
          />
          <button
            type="submit"
            disabled={isProcessing || !prompt.trim()}
            className="bg-gradient-to-r from-blue-600 to-purple-600 text-white px-6 py-3 rounded-xl text-xs font-black uppercase tracking-wide shadow-lg disabled:opacity-50"
          >
            {isProcessing ? 'Processing...' : 'Send'}
          </button>
        </form>
      </div>
    </div>
  );
};

const FestivalManager = ({ festivals, setFestivals, setAppConfig, fetchInitialData, previewFestival, setPreviewFestival, appConfig }) => {
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingFestival, setEditingFestival] = useState(null);
  const [newFestival, setNewFestival] = useState({
    name: '',
    date: new Date().toISOString().split('T')[0],
    primaryColor: '#FF5722',
    secondaryColor: '#FFC107',
    accentColor: '#FFF6E0',
    isActive: true,
    autoApply: true,
    description: ''
  });

  const handleAdd = () => {
    if (!newFestival.name.trim()) return;
    const festival = {
      ...newFestival,
      id: Date.now()
    };
    setFestivals([...festivals, festival]);
    setShowAddModal(false);
    setNewFestival({
      name: '',
      date: new Date().toISOString().split('T')[0],
      primaryColor: '#FF5722',
      secondaryColor: '#FFC107',
      accentColor: '#FFF6E0',
      isActive: true,
      autoApply: true,
      description: ''
    });
  };

  const handleDelete = (id) => {
    if (window.confirm('Are you sure you want to delete this festival?')) {
      setFestivals(festivals.filter(f => f.id !== id));
    }
  };

  const handleApply = async (festival, propsAppConfig) => {
    // Save manual override timestamp
    localStorage.setItem('nm_last_manual_theme', Date.now().toString());
    setAppConfig(prev => ({
      ...prev,
      primary_color: festival.primaryColor,
      secondary_color: festival.secondaryColor
    }));
    // Only include fields present in propsAppConfig
    const filteredFestivalConfig = {};
    Object.keys(propsAppConfig).forEach(key => {
      filteredFestivalConfig[key] = propsAppConfig[key];
    });
    filteredFestivalConfig.id = propsAppConfig?.id || 'default';
    filteredFestivalConfig.primary_color = festival.primaryColor;
    filteredFestivalConfig.secondary_color = festival.secondaryColor;
    filteredFestivalConfig.updated_at = new Date().toISOString();
    await handleERPAction(DB_SCHEMA.APP_CONFIG.table, ACTION_TYPES.BULK_UPSERT, [filteredFestivalConfig]);
    fetchInitialData();
    alert(`Successfully applied ${festival.name} theme!`);
  };

  const getUpcomingFestivals = () => {
    const today = new Date();
    today.setHours(0,0,0,0);

    return festivals
      .filter(f => f.isActive && new Date(f.date) >= today)
      .sort((a,b) => new Date(a.date) - new Date(b.date));
  };

  const upcomingFestivals = getUpcomingFestivals();

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-gradient-to-br from-yellow-500 to-orange-500 rounded-lg text-white">
            <PartyPopper size={24} />
          </div>
          <div>
            <h2 className="text-lg font-black text-slate-800 uppercase tracking-wider">Festival Manager</h2>
            <p className="text-sm font-bold text-slate-500">Manage festival themes & upcoming notifications</p>
          </div>
        </div>
        <button
          onClick={() => setShowAddModal(true)}
          className="bg-gradient-to-r from-purple-600 to-pink-600 text-white px-4 py-2 rounded-lg text-xs font-black uppercase tracking-widest shadow-lg hover:translate-y-[-1px] transition-all flex items-center gap-2"
        >
          <Plus size={16} /> Add Festival
        </button>
      </div>

      {/* Upcoming Festivals Section */}
      {upcomingFestivals.length > 0 && (
        <div className="bg-gradient-to-br from-yellow-50 to-orange-50 rounded-xl border border-yellow-200 p-4">
          <h3 className="text-sm font-black text-yellow-800 uppercase tracking-widest mb-4 flex items-center gap-2">
            <Sparkles size={18} /> Upcoming Festivals
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {upcomingFestivals.map(festival => {
              const festivalDate = new Date(festival.date);
              const today = new Date();
              today.setHours(0,0,0,0);
              const diffDays = Math.ceil((festivalDate - today) / (1000 * 60 * 60 * 24));
              let label = 'In ' + diffDays + ' days';
              if (diffDays === 0) label = 'Today';
              if (diffDays === 1) label = 'Tomorrow';

              return (
                <div key={festival.id} className="bg-white rounded-lg border border-yellow-300 p-3 shadow-sm">
                  <div className="flex items-center justify-between mb-2">
                    <h4 className="text-sm font-black text-slate-800">{festival.name}</h4>
                    <div className="flex gap-1">
                      <div className="w-4 h-4 rounded-full" style={{backgroundColor: festival.primaryColor}} />
                      <div className="w-4 h-4 rounded-full" style={{backgroundColor: festival.secondaryColor}} />
                    </div>
                  </div>
                  <p className="text-xs font-bold text-slate-600">{new Date(festival.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
                  <p className="text-xs font-black text-yellow-700 mt-1">{label}</p>
                  <div className="flex gap-2 mt-3">
                    <button
                      onClick={() => setPreviewFestival(festival)}
                      className="flex-1 bg-yellow-100 text-yellow-800 text-xs font-black uppercase py-1 rounded hover:bg-yellow-200 transition-all"
                    >
                      Preview
                    </button>
                    <button
                      onClick={() => handleApply(festival, appConfig)}
                      className="flex-1 bg-gradient-to-r from-purple-600 to-pink-600 text-white text-xs font-black uppercase py-1 rounded hover:opacity-90 transition-all"
                    >
                      Apply
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* All Festivals List */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {festivals.map(festival => (
          <div key={festival.id} className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            {/* Header with gradient */}
            <div className="p-4" style={{background: `linear-gradient(135deg, ${festival.primaryColor}, ${festival.secondaryColor})`}}>
              <div className="flex items-start justify-between">
                <div>
                  <h4 className="text-base font-black text-white flex items-center gap-2">
                    {festival.name}
                  </h4>
                  {festival.description && <p className="text-xs font-bold text-white/80 mt-1">{festival.description}</p>}
                  <p className="text-xs font-bold text-white/90 mt-2">{new Date(festival.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
                </div>
                <div className="flex gap-1">
                  <button
                    onClick={() => {
                      setEditingFestival(festival);
                      setNewFestival(festival);
                      setShowAddModal(true);
                    }}
                    className="p-1.5 text-white/80 hover:text-white hover:bg-white/10 rounded transition-all"
                  >
                    <Edit2 size={14} />
                  </button>
                  <button
                    onClick={() => handleDelete(festival.id)}
                    className="p-1.5 text-white/80 hover:text-white hover:bg-white/10 rounded transition-all"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            </div>

            {/* Body */}
            <div className="p-4">
              {/* Color Palette */}
              <div className="flex items-center gap-2 mb-3">
                <Palette size={14} className="text-slate-400" />
                <div className="flex gap-1 items-center">
                  <div className="w-6 h-6 rounded-lg shadow-sm" style={{backgroundColor: festival.primaryColor}} />
                  <div className="w-6 h-6 rounded-lg shadow-sm" style={{backgroundColor: festival.secondaryColor}} />
                  {festival.accentColor && (
                    <div className="w-6 h-6 rounded-lg shadow-sm" style={{backgroundColor: festival.accentColor}} />
                  )}
                </div>
              </div>

              {/* Auto Apply Toggle */}
              <div className="flex items-center justify-between mb-3">
                <label className="text-xs font-black text-slate-700 uppercase tracking-wide">Auto Apply</label>
                <div
                  onClick={() => {
                    setFestivals(festivals.map(f =>
                      f.id === festival.id ? {...f, autoApply: !f.autoApply} : f
                    ));
                  }}
                  className={`w-10 h-6 rounded-full flex items-center transition-all cursor-pointer ${festival.autoApply ? 'bg-green-500' : 'bg-slate-300'}`}
                >
                  <div className={`w-5 h-5 rounded-full bg-white shadow-sm transition-all ${festival.autoApply ? 'translate-x-5' : 'translate-x-0.5'}`} />
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex gap-2">
                <button
                  onClick={() => setPreviewFestival(festival)}
                  className="flex-1 bg-slate-100 text-slate-700 text-xs font-black uppercase py-2 rounded-lg hover:bg-slate-200 transition-all flex items-center justify-center gap-1"
                >
                  <Eye size={12} /> Preview
                </button>
                <button
                  onClick={() => handleApply(festival, appConfig)}
                  className="flex-1 bg-gradient-to-r from-purple-600 to-pink-600 text-white text-xs font-black uppercase py-2 rounded-lg hover:opacity-90 transition-all"
                >
                  Apply Theme
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Preview Modal */}
      <AnimatePresence>
        {previewFestival && (
          <div className="fixed inset-0 z-[500] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
            <motion.div
              initial={{scale:0.9, opacity:0}}
              animate={{scale:1, opacity:1}}
              exit={{scale:0.9, opacity:0}}
              className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden"
            >
              <div className="p-4 border-b border-slate-100 flex items-center justify-between">
                <h3 className="text-lg font-black text-slate-800 flex items-center gap-2">
                  <Sparkles size={20} className="text-yellow-500" />
                  {previewFestival.name} Theme Preview
                </h3>
                <button onClick={() => setPreviewFestival(null)} className="p-2 hover:bg-slate-100 rounded-lg">
                  <X size={20} />
                </button>
              </div>

              <div className="p-6">
                {/* Mini App Preview */}
                <div className="bg-slate-100 p-4 rounded-2xl border border-slate-300">
                  <div className="bg-white h-8 w-40 mx-auto rounded-b-xl mb-4" />

                  <div className="rounded-xl overflow-hidden shadow-sm">
                    {/* Header */}
                    <div className="p-3 flex items-center justify-between" style={{backgroundColor: previewFestival.primaryColor}}>
                      <div className="w-20 h-5 rounded bg-white/20" />
                      <div className="flex gap-2">
                        <div className="w-5 h-5 rounded bg-white/20" />
                        <div className="w-5 h-5 rounded bg-white/20" />
                      </div>
                    </div>

                    {/* Body */}
                    <div className="p-4 bg-white space-y-3">
                      <div className="h-24 rounded-lg" style={{backgroundColor: previewFestival.secondaryColor + '30'}} />
                      <div className="grid grid-cols-3 gap-2">
                        {[1,2,3].map(i => (
                          <div key={i} className="h-16 rounded bg-slate-100" />
                        ))}
                      </div>
                    </div>

                    {/* Bottom Nav */}
                    <div className="flex items-center justify-around p-2 border-t border-slate-100" style={{backgroundColor: previewFestival.secondaryColor + '10'}}>
                      {[1,2,3,4].map(i => (
                        <div key={i} className="w-8 h-8 rounded-full" style={{backgroundColor: previewFestival.primaryColor + '40'}} />
                      ))}
                    </div>
                  </div>
                </div>

                <div className="mt-4 flex gap-3 justify-end">
                  <button
                    onClick={() => setPreviewFestival(null)}
                    className="px-4 py-2 border border-slate-200 text-slate-700 rounded-lg text-xs font-black uppercase"
                  >
                    Close
                  </button>
                  <button
                    onClick={() => {
                      handleApply(previewFestival, appConfig);
                      setPreviewFestival(null);
                    }}
                    className="px-4 py-2 bg-gradient-to-r from-purple-600 to-pink-600 text-white rounded-lg text-xs font-black uppercase shadow-lg"
                  >
                    Apply This Theme
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Add/Edit Modal */}
      <AnimatePresence>
        {showAddModal && (
          <div className="fixed inset-0 z-[500] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
            <motion.div
              initial={{scale:0.9, opacity:0}}
              animate={{scale:1, opacity:1}}
              exit={{scale:0.9, opacity:0}}
              className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden"
            >
              <div className="p-4 border-b border-slate-100 flex items-center justify-between">
                <h3 className="text-sm font-black text-slate-800 uppercase">
                  {editingFestival ? 'Edit Festival' : 'Add New Festival'}
                </h3>
                <button onClick={() => {
                  setShowAddModal(false);
                  setEditingFestival(null);
                  setNewFestival({
                    name: '',
                    date: new Date().toISOString().split('T')[0],
                    primaryColor: '#FF5722',
                    secondaryColor: '#FFC107',
                    isActive: true
                  });
                }} className="p-2 hover:bg-slate-100 rounded-lg">
                  <X size={18} />
                </button>
              </div>

              <div className="p-6 space-y-4">
                <div className="space-y-1">
                  <label className="text-xs font-black text-slate-800 uppercase tracking-widest">Festival Name</label>
                  <input
                    type="text"
                    value={newFestival.name}
                    onChange={(e) => setNewFestival({...newFestival, name: e.target.value})}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm font-bold outline-none focus:ring-2 focus:ring-purple-400"
                    placeholder="e.g., Diwali 🪔"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-black text-slate-800 uppercase tracking-widest">Description</label>
                  <input
                    type="text"
                    value={newFestival.description}
                    onChange={(e) => setNewFestival({...newFestival, description: e.target.value})}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm font-bold outline-none focus:ring-2 focus:ring-purple-400"
                    placeholder="e.g., Festival of Lights"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-black text-slate-800 uppercase tracking-widest flex items-center gap-2">
                    <Calendar size={12} /> Festival Date
                  </label>
                  <input
                    type="date"
                    value={newFestival.date}
                    onChange={(e) => setNewFestival({...newFestival, date: e.target.value})}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm font-bold outline-none focus:ring-2 focus:ring-purple-400"
                  />
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-black text-slate-800 uppercase tracking-widest flex items-center gap-1">
                      <Palette size={12} /> Primary
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={newFestival.primaryColor}
                        onChange={(e) => setNewFestival({...newFestival, primaryColor: e.target.value})}
                        className="w-10 h-10 rounded border border-slate-200 cursor-pointer"
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-black text-slate-800 uppercase tracking-widest flex items-center gap-1">
                      <Palette size={12} /> Secondary
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={newFestival.secondaryColor}
                        onChange={(e) => setNewFestival({...newFestival, secondaryColor: e.target.value})}
                        className="w-10 h-10 rounded border border-slate-200 cursor-pointer"
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-black text-slate-800 uppercase tracking-widest flex items-center gap-1">
                      <Palette size={12} /> Accent
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={newFestival.accentColor}
                        onChange={(e) => setNewFestival({...newFestival, accentColor: e.target.value})}
                        className="w-10 h-10 rounded border border-slate-200 cursor-pointer"
                      />
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between">
                  <label className="text-xs font-black text-slate-800 uppercase tracking-widest">Active</label>
                  <div
                    onClick={() => setNewFestival({...newFestival, isActive: !newFestival.isActive})}
                    className={`w-12 h-6 rounded-full flex items-center transition-all cursor-pointer ${newFestival.isActive ? 'bg-green-500' : 'bg-slate-300'}`}
                  >
                    <div className={`w-5 h-5 rounded-full bg-white shadow-sm transition-all ${newFestival.isActive ? 'translate-x-6' : 'translate-x-0.5'}`} />
                  </div>
                </div>

                <div className="flex items-center justify-between">
                  <label className="text-xs font-black text-slate-800 uppercase tracking-widest">Auto Apply Theme</label>
                  <div
                    onClick={() => setNewFestival({...newFestival, autoApply: !newFestival.autoApply})}
                    className={`w-12 h-6 rounded-full flex items-center transition-all cursor-pointer ${newFestival.autoApply ? 'bg-green-500' : 'bg-slate-300'}`}
                  >
                    <div className={`w-5 h-5 rounded-full bg-white shadow-sm transition-all ${newFestival.autoApply ? 'translate-x-6' : 'translate-x-0.5'}`} />
                  </div>
                </div>

                <div className="flex gap-3 justify-end mt-4">
                  <button
                    onClick={() => {
                      setShowAddModal(false);
                      setEditingFestival(null);
                      setNewFestival({
                        name: '',
                        date: new Date().toISOString().split('T')[0],
                        primaryColor: '#FF5722',
                        secondaryColor: '#FFC107',
                        accentColor: '#FFF6E0',
                        isActive: true,
                        autoApply: true,
                        description: ''
                      });
                    }}
                    className="px-4 py-2 border border-slate-200 text-slate-700 rounded-lg text-xs font-black uppercase"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => {
                      if (editingFestival) {
                        setFestivals(festivals.map(f => f.id === editingFestival.id ? newFestival : f));
                        setEditingFestival(null);
                      } else {
                        handleAdd();
                      }
                      setShowAddModal(false);
                    }}
                    className="px-4 py-2 bg-gradient-to-r from-purple-600 to-pink-600 text-white rounded-lg text-xs font-black uppercase shadow-lg"
                  >
                    {editingFestival ? 'Update' : 'Save'}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

// Loyalty Points Manager
const LoyaltyPointsView = (props) => {
  const {
    users, loyaltyTiers, setLoyaltyTiers,
    setActiveTab
  } = props;

  // Calculate loyalty tiers for users (demo)
  const getLoyaltyTier = (points) => {
    for (let i = loyaltyTiers.length - 1; i >= 0; i--) {
      if (points >= loyaltyTiers[i].minPoints) return loyaltyTiers[i];
    }
    return loyaltyTiers[0];
  };

  // Demo user loyalty data
  const demoLoyaltyData = users.map((user, idx) => ({
    id: user.id || `demo-${idx}`,
    user: user,
    points: Math.floor(Math.random() * 10000),
    totalSpent: Math.floor(Math.random() * 50000)
  }));

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* Header */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-gradient-to-br from-yellow-400 to-orange-500 rounded-lg text-white">
            <Trophy size={24} />
          </div>
          <div>
            <h2 className="text-lg font-black text-slate-800 uppercase tracking-wider">Loyalty Points System</h2>
            <p className="text-xs font-bold text-slate-500">Manage customer loyalty, tiers & points</p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Loyalty Tiers */}
        <div className="lg:col-span-1 bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
          <h3 className="text-sm font-black text-slate-800 uppercase tracking-widest mb-4 flex items-center gap-2">
            <Award size={18} /> Loyalty Tiers
          </h3>
          <div className="space-y-3">
            {loyaltyTiers.map((tier) => (
              <div
                key={tier.id}
                className="border border-slate-200 rounded-lg p-3"
                style={{ borderLeftColor: tier.color, borderLeftWidth: '4px' }}
              >
                <div className="flex justify-between items-center mb-1">
                  <span className="text-sm font-black text-slate-800 flex items-center gap-2">
                    <span style={{ color: tier.color }}>●</span> {tier.name}
                  </span>
                  <span className="text-xs font-black text-green-600">{tier.discount}% Off</span>
                </div>
                <div className="text-xs font-bold text-slate-500">
                  {tier.minPoints} - {tier.maxPoints === 99999 ? '∞' : tier.maxPoints} Points
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Loyalty Users */}
        <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
          <h3 className="text-sm font-black text-slate-800 uppercase tracking-widest mb-4 flex items-center gap-2">
            <Coins size={18} /> Loyalty Customers
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50">
                  <th className="px-3 py-2 text-[9px] font-black text-slate-400 uppercase tracking-widest">Customer</th>
                  <th className="px-3 py-2 text-[9px] font-black text-slate-400 uppercase tracking-widest">Points</th>
                  <th className="px-3 py-2 text-[9px] font-black text-slate-400 uppercase tracking-widest">Tier</th>
                  <th className="px-3 py-2 text-[9px] font-black text-slate-400 uppercase tracking-widest">Total Spent</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {demoLoyaltyData.length > 0 ? (
                  demoLoyaltyData.map((item) => {
                    const tier = getLoyaltyTier(item.points);
                    return (
                      <tr key={item.id} className="hover:bg-slate-50/50 transition-colors">
                        <td className="px-3 py-2 text-[10px] font-bold text-slate-700">
                          {item.user.name || item.user.mobile || 'Customer'}
                        </td>
                        <td className="px-3 py-2">
                          <span className="text-[10px] font-black text-yellow-700">{item.points.toLocaleString()} Points</span>
                        </td>
                        <td className="px-3 py-2">
                          <span
                            className="text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full text-white"
                            style={{ backgroundColor: tier.color }}
                          >
                            {tier.name}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-[10px] font-black text-slate-800">
                          ₹{item.totalSpent.toLocaleString()}
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan="4" className="px-3 py-4 text-center text-xs text-slate-500">No customers found</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};

// Barcode Label Generator
const BarcodeLabelGenerator = (props) => {
  const { products, setActiveTab } = props;
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [quantity, setQuantity] = useState(1);
  const [barcodeRefs, setBarcodeRefs] = useState([]);

  // Generate barcodes on render
  useEffect(() => {
    const generateBarcodes = async () => {
      const JsBarcode = (await import('jsbarcode')).default;
      barcodeRefs.forEach((ref, idx) => {
        if (ref && selectedProduct) {
          JsBarcode(ref, selectedProduct.barcode || selectedProduct.id, {
            format: "CODE128",
            lineColor: "#000000",
            width: 2,
            height: 50,
            displayValue: true,
            fontSize: 12,
            textMargin: 5
          });
        }
      });
    };
    generateBarcodes();
  }, [selectedProduct, barcodeRefs]);

  // Print labels
  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6 print:bg-white">
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 flex items-center justify-between print:hidden">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-gradient-to-br from-blue-500 to-indigo-600 rounded-lg text-white">
            <Package size={24} />
          </div>
          <div>
            <h2 className="text-lg font-black text-slate-800 uppercase tracking-wider">Barcode Label Generator</h2>
            <p className="text-xs font-bold text-slate-500">Create and print product barcode labels</p>
          </div>
        </div>
        <button
          onClick={handlePrint}
          className="bg-gradient-to-r from-blue-600 to-indigo-600 text-white px-4 py-2 rounded-lg text-xs font-black uppercase shadow-lg hover:opacity-90 transition-all flex items-center gap-2"
        >
          <Printer size={14} /> Print Labels
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Controls */}
        <div className="lg:col-span-1 bg-white rounded-xl border border-slate-200 p-4 shadow-sm print:hidden">
          <h3 className="text-sm font-black text-slate-800 uppercase tracking-widest mb-4 flex items-center gap-2">
            <Settings size={18} /> Label Settings
          </h3>

          <div className="space-y-4">
            {/* Product Select */}
            <div className="space-y-1">
              <label className="text-xs font-black text-slate-800 uppercase tracking-widest">Select Product</label>
              <select
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm font-bold outline-none focus:ring-2 focus:ring-blue-400"
                value={selectedProduct?.id || ''}
                onChange={(e) => {
                  const product = products.find(p => p.id === e.target.value);
                  setSelectedProduct(product);
                }}
              >
                <option value="">Select a product</option>
                {products.map((product) => (
                  <option key={product.id} value={product.id}>
                    {product.name} ({product.barcode || 'No Barcode'})
                  </option>
                ))}
              </select>
            </div>

            {/* Quantity */}
            <div className="space-y-1">
              <label className="text-xs font-black text-slate-800 uppercase tracking-widest">Number of Labels</label>
              <input
                type="number"
                min={1}
                max={100}
                value={quantity}
                onChange={(e) => setQuantity(parseInt(e.target.value))}
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm font-bold outline-none focus:ring-2 focus:ring-blue-400"
              />
            </div>
          </div>
        </div>

        {/* Label Preview */}
        <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
          <h3 className="text-sm font-black text-slate-800 uppercase tracking-widest mb-4 flex items-center gap-2">
            <Eye size={18} /> Label Preview
          </h3>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
            {Array.from({ length: quantity }).map((_, idx) => (
              <div
                key={idx}
                className="border border-slate-200 rounded-lg p-3 bg-white shadow-sm flex flex-col items-center"
              >
                {selectedProduct ? (
                  <>
                    <div className="text-xs font-bold text-slate-800 mb-1 text-center line-clamp-2">
                      {selectedProduct.name}
                    </div>
                    <div className="text-[10px] font-black text-blue-700 mb-1">
                      ₹{selectedProduct.sale_rate}
                    </div>
                    <svg
                      ref={(el) => {
                        if (el && !barcodeRefs[idx]) {
                          setBarcodeRefs(prev => [...prev, el]);
                        } else if (el && barcodeRefs[idx] !== el) {
                          setBarcodeRefs(prev => {
                            const newRefs = [...prev];
                            newRefs[idx] = el;
                            return newRefs;
                          });
                        }
                      }}
                    />
                  </>
                ) : (
                  <div className="text-xs text-slate-400 text-center py-8">Select product to preview</div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

// Multi Store Management
const MultiStoreManager = (props) => {
  const [stores, setStores] = useState(() => {
    const saved = localStorage.getItem('nm_stores');
    const parsed = safeJsonParse(saved, [
      {
        id: '1',
        name: 'NM MART - Main Branch',
        address: '123 Main Street, City Center',
        phone: '+91 9876543210',
        isActive: true
      }
    ]);
    return parsed;
  });
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingStore, setEditingStore] = useState(null);
  const [newStore, setNewStore] = useState({ name: '', address: '', phone: '', isActive: true });

  // Save to localStorage
  useEffect(() => {
    localStorage.setItem('nm_stores', JSON.stringify(stores));
  }, [stores]);

  const handleAdd = () => {
    const store = { ...newStore, id: Date.now() };
    setStores([...stores, store]);
    setShowAddModal(false);
    setNewStore({ name: '', address: '', phone: '', isActive: true });
  };

  const handleEdit = () => {
    setStores(stores.map(s => s.id === editingStore.id ? newStore : s));
    setShowAddModal(false);
    setEditingStore(null);
  };

  const handleDelete = (id) => {
    if (window.confirm('Are you sure you want to delete this store?')) {
      setStores(stores.filter(s => s.id !== id));
    }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-gradient-to-br from-purple-500 to-pink-600 rounded-lg text-white">
            <Building2 size={24} />
          </div>
          <div>
            <h2 className="text-lg font-black text-slate-800 uppercase tracking-wider">Multi Store Management</h2>
            <p className="text-xs font-bold text-slate-500">Manage all your store branches</p>
          </div>
        </div>
        <button
          onClick={() => setShowAddModal(true)}
          className="bg-gradient-to-r from-purple-600 to-pink-600 text-white px-4 py-2 rounded-lg text-xs font-black uppercase shadow-lg hover:opacity-90 transition-all flex items-center gap-2"
        >
          <Plus size={14} /> Add Store
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {stores.map(store => (
          <div
            key={store.id}
            className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden"
          >
            <div className="p-4 border-b border-slate-100 bg-gradient-to-r from-purple-50 to-pink-50">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-black text-slate-800">{store.name}</h3>
                <span className={cn(
                  "text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full",
                  store.isActive ? "bg-green-100 text-green-700" : "bg-red-100 text-red-700"
                )}>
                  {store.isActive ? "Active" : "Inactive"}
                </span>
              </div>
            </div>
            <div className="p-4">
              <div className="space-y-2 text-xs text-slate-600">
                <div className="flex items-center gap-2">
                  <MapPin size={12} className="text-slate-400" />
                  <span className="font-medium">{store.address}</span>
                </div>
                <div className="flex items-center gap-2">
                  <Phone size={12} className="text-slate-400" />
                  <span className="font-medium">{store.phone}</span>
                </div>
              </div>
              <div className="flex gap-2 mt-4">
                <button
                  onClick={() => {
                    setEditingStore(store);
                    setNewStore(store);
                    setShowAddModal(true);
                  }}
                  className="flex-1 bg-slate-100 text-slate-700 text-xs font-black uppercase py-2 rounded-lg hover:bg-slate-200 transition-all"
                >
                  Edit
                </button>
                <button
                  onClick={() => handleDelete(store.id)}
                  className="flex-1 bg-red-100 text-red-700 text-xs font-black uppercase py-2 rounded-lg hover:bg-red-200 transition-all"
                >
                  Delete
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Add/Edit Modal */}
      <AnimatePresence>
        {showAddModal && (
          <div className="fixed inset-0 z-[500] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden"
            >
              <div className="p-4 border-b border-slate-100 flex items-center justify-between">
                <h3 className="text-sm font-black text-slate-800 uppercase">
                  {editingStore ? "Edit Store" : "Add New Store"}
                </h3>
                <button onClick={() => { setShowAddModal(false); setEditingStore(null); }} className="p-2 hover:bg-slate-100 rounded-lg">
                  <X size={18} />
                </button>
              </div>

              <div className="p-6 space-y-4">
                <div className="space-y-1">
                  <label className="text-xs font-black text-slate-800 uppercase tracking-widest">Store Name</label>
                  <input
                    type="text"
                    value={newStore.name}
                    onChange={(e) => setNewStore({ ...newStore, name: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm font-bold outline-none focus:ring-2 focus:ring-purple-400"
                    placeholder="Enter store name"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-black text-slate-800 uppercase tracking-widest">Store Address</label>
                  <textarea
                    value={newStore.address}
                    onChange={(e) => setNewStore({ ...newStore, address: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm font-bold outline-none focus:ring-2 focus:ring-purple-400"
                    placeholder="Enter store address"
                    rows={3}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-black text-slate-800 uppercase tracking-widest">Phone Number</label>
                  <input
                    type="text"
                    value={newStore.phone}
                    onChange={(e) => setNewStore({ ...newStore, phone: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm font-bold outline-none focus:ring-2 focus:ring-purple-400"
                    placeholder="Enter phone number"
                  />
                </div>
                <div className="flex items-center justify-between">
                  <label className="text-xs font-black text-slate-800 uppercase tracking-widest">Active Status</label>
                  <div
                    onClick={() => setNewStore({ ...newStore, isActive: !newStore.isActive })}
                    className={`w-12 h-6 rounded-full flex items-center transition-all cursor-pointer ${newStore.isActive ? "bg-green-500" : "bg-slate-300"}`}
                  >
                    <div className={`w-5 h-5 rounded-full bg-white shadow-sm transition-all ${newStore.isActive ? "translate-x-6" : "translate-x-0.5"}`} />
                  </div>
                </div>
              </div>

              <div className="p-4 border-t border-slate-100 flex gap-3 justify-end">
                <button
                  onClick={() => { setShowAddModal(false); setEditingStore(null); }}
                  className="px-4 py-2 border border-slate-200 text-slate-700 rounded-lg text-xs font-black uppercase"
                >
                  Cancel
                </button>
                <button
                  onClick={editingStore ? handleEdit : handleAdd}
                  className="px-4 py-2 bg-gradient-to-r from-purple-600 to-pink-600 text-white rounded-lg text-xs font-black uppercase shadow-lg"
                >
                  {editingStore ? "Update" : "Save"}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

// Missing Views for renderTabContent
const OnlineOrderView = (props) => <UnderDevelopmentView title="Online Orders" />;
const BillView = (props) => <UnderDevelopmentView title="Bill View" />;
const BranchBillView = (props) => <UnderDevelopmentView title="Branch Bill" />;
const PaymentMobileView = (props) => <UnderDevelopmentView title="Payment Mobile" />;
const WalletRechargeView = (props) => <UnderDevelopmentView title="Wallet Recharge" />;
const SaleSummaryView = (props) => <UnderDevelopmentView title="Sale Summary" />;
const SaleReportBillView = (props) => <UnderDevelopmentView title="Sale Report (Bill)" />;
const SaleReportItemView = (props) => <UnderDevelopmentView title="Sale Report (Item)" />;
const SaleReportItemSummaryView = (props) => <UnderDevelopmentView title="Sale Report (Item Summary)" />;
const SaleTrashBillView = (props) => <UnderDevelopmentView title="Sale Trash Bill" />;
const SaleCancelledBillView = (props) => <UnderDevelopmentView title="Sale Cancelled Bill" />;

// --- Tab Content Renderer ---
function renderTabContent(activeTab, props) {
  const toolTabs = ['AppConfig', 'StoreItemDisplay', 'StoreSubCatDisplay', 'StoreMainCatDisplay', 'TestBluetooth', 'AI', 'CompanyManagement', 'GSTCalculator'];
  if (toolTabs.includes(activeTab) && !props.isAllowed?.(activeTab)) {
    return <div role="alert" className="m-4 rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">You do not have permission to open this tool.</div>;
  }
  if (activeTab === 'CompanyManagement' && (props.isTenantMode || props.currentUser?.role !== 'super_admin')) {
    return <div role="alert" className="m-4 rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">Company Management is restricted to platform administrators.</div>;
  }
  if (activeTab === 'MRPStripPrinter' && !props.isAllowed?.('MRPStripPrinter')) {
    return <div role="alert" className="m-4 rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">You do not have permission to open the MRP Strip Printer.</div>;
  }
  if (activeTab === 'DigitalBills' && !props.isAllowed?.('DigitalBills')) {
    return <div role="alert" className="m-4 rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">You do not have permission to manage digital bills.</div>;
  }

  if (!props.isAllowed?.(activeTab)) {
    return <div role="alert" className="rounded-xl bg-amber-50 p-5 text-amber-900">Your role does not include this page.</div>;
  }
  if (activeTab === 'StockAlerts' || activeTab === 'PurchaseEntry') {
    if (!props.dataReady && props.loading) return <p role="status" className="p-5">Loading inventory…</p>;
    if (!props.dataReady || (activeTab === 'StockAlerts' && props.inventoryError)) {
      return (
        <div role="alert" className="m-4 rounded-xl bg-amber-50 p-5 text-amber-950">
          <p>{props.inventoryError || 'Inventory unavailable.'}</p>
          <button className="mt-3 underline" disabled={props.loading}
            onClick={() => props.fetchInitialData(true, false, { fullRefresh: true })}>Retry inventory</button>
        </div>
      );
    }
  }
  if (['Dashboard', 'Analytics', 'ProfitLoss'].includes(activeTab)) {
    const missing = failedInputs(activeTab, props.reportStatus);
    if (props.reportStatus.failed || missing.length) {
      return (
        <section role="alert" className="m-4 rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950">
          <h2 className="font-bold">Report unavailable until data is refreshed</h2>
          <ul className="my-3">
            {missing.map(({ name, lastSuccess }) => (
              <li key={name}>{name} · {lastSuccess
                ? 'Last loaded ' + new Date(lastSuccess).toLocaleString('en-IN', { timeZone: props.reportZone }) + ' ' + props.reportZone
                : 'No successful load'}</li>
            ))}
          </ul>
          <button className="rounded-lg bg-slate-900 px-4 py-2 text-white" disabled={props.loading}
            onClick={() => props.fetchInitialData(true, false, { fullRefresh: true })}>
            {props.loading ? 'Refreshing…' : 'Retry refresh'}
          </button>
        </section>
      );
    }
    if (!props.reportReady) return <ModuleLoadingFallback title="Loading report data…" />;
  }
  switch (activeTab) {
    // Essential admin-management views only
    case 'CompanyManagement': return <CompanyManagement />;
    case 'Dashboard': return <DashboardView orderItems={props.orderItems || []} {...props} />;
    case 'Products': return <ProductsView {...props} />;
    case 'MRPStripPrinter': return <MRPStripPrinterView {...props} />;
    case 'GSTCalculator': return <GstPurchaseCalculatorView setActiveTab={props.setActiveTab} />;
    case 'Orders': return <OrdersView {...props} />;
    case 'DigitalBills': return <DigitalBillsView />;
    case 'Notifications': return <NotificationsView {...props} />;
    case 'SupportTickets': return <SupportTicketsView {...props} />;
    case 'AppConfig': return <AppConfigView {...props} />;
    case 'StoreMainCatDisplay': return <StoreDisplaySelectionView kind="main_category" title="Store Main-Cat Display" sourceItems={props.categories} categories={props.categories} currentUser={props.currentUser} dataReady={props.dataReady} />;
    case 'StoreSubCatDisplay': return <StoreDisplaySelectionView kind="subcategory" title="Store Sub-Cat Display" sourceItems={props.subcategories} categories={props.categories} subcategories={props.subcategories} currentUser={props.currentUser} dataReady={props.dataReady} />;
    case 'StoreItemDisplay': return <StoreDisplaySelectionView kind="item" title="Store Item Display" sourceItems={props.products} categories={props.categories} subcategories={props.subcategories} currentUser={props.currentUser} dataReady={props.dataReady} />;
    case 'TestBluetooth': return <TestBluetoothView />;
    case 'AI': return <FreeThemeControlView currentUser={props.currentUser} isTenantMode={props.isTenantMode} />;
    case 'TouchSaleReports': return <TouchSaleReports {...props} />;
    case 'Analytics': return <AnalyticsView {...props} orderItems={props.orderItems || []} />;
    case 'CustomerAnalytics': return <CustomerAnalyticsView {...props} />;
    case 'POS': return <POSView orders={props.orders} {...props} />;
    case 'SelfCheckout': return <SelfCheckoutView {...props} onHandoff={props.isAllowed('POS') ? cart => {
      props.setCounterCart(cart);
      props.setActiveTab('POS');
    } : undefined} />;

    case 'LoyaltyManagement': return <LoyaltyManagementView {...props} />;
    case 'ProfitLoss': return <ProfitLossView reportZone={props.reportZone} orders={props.orders} purchases={props.purchases} expenses={props.expenses} currentUser={props.currentUser} />;

    // Inventory and master management
    case 'StockAlerts': return <StockAlertsView {...props} />;
    case 'StockReduction': return <StockReductionView products={props.products} fetchInitialData={props.fetchInitialData} />;
    case 'InventoryReconciliation': return <InventoryReconciliationView products={props.products} />;
    case 'Suppliers': return <EnhancedSuppliersView accounts={props.accounts} purchases={props.purchases} fetchInitialData={props.fetchInitialData} />;
    case 'PurchaseEntry': return <PurchaseEntryView products={props.products} accounts={props.accounts} {...props} />;
    case 'StockLogs': return <StockLogsView inventoryLogs={props.inventoryLogs} products={props.products} {...props} />;
    case 'Expenses': return <ExpensesView expenses={props.expenses} fetchInitialData={props.fetchInitialData} />;
    case 'Categories': return <CategoriesView title="Item Main Category" table={DB_SCHEMA.CATEGORIES.table} data={props.categories} {...props} />;
    case 'Subcategories': return <SubcategoriesView title="Sub Categories" table={DB_SCHEMA.SUBCATEGORIES.table} data={props.subcategories} categories={props.categories} {...props} />;
    case 'Brands': return <BrandsView title="Brand Master" table={DB_SCHEMA.BRANDS.table} data={props.brands} {...props} />;
    case 'Coupons': return <CouponsView title="Coupon Master" table={DB_SCHEMA.COUPONS.table} data={props.coupons} {...props} />;
    case 'Users': return <UsersView title="App Users" table={DB_SCHEMA.USERS.table} data={props.users} {...props} />;
    case 'UserMaster': return <UserMasterView title="User Master" table={DB_SCHEMA.ADMIN_USERS.table} data={props.adminUsers} {...props} />;
    case 'Banners': return <BannersView title="App Banners" table={DB_SCHEMA.BANNERS.table} data={props.banners} products={props.products} categories={props.categories} {...props} />;
    case 'Offers': return <OffersView title="Offer Master" table={DB_SCHEMA.OFFERS.table} data={props.offers} {...props} />;
    case 'Credits': return <CreditsView title="Credit Master" table={DB_SCHEMA.CREDITS.table} data={props.credits} {...props} />;
    case 'DeliveryBoys': return <DeliveryBoysView title="Delivery Boy Master" table={DB_SCHEMA.DELIVERY_BOYS.table} data={props.deliveryBoys} {...props} />;
    case 'DeliveryCustomers': return <DeliveryCustomersView title="Delivery Customer Master" table={DB_SCHEMA.DELIVERY_CUSTOMERS.table} data={props.deliveryCustomers} {...props} />;
    case 'AdminUsers': return <AdminUsersView title="Admin Users" table={DB_SCHEMA.ADMIN_USERS.table} data={props.adminUsers} {...props} />;
    case 'Pincodes': return <PincodesView title="Pincode Master" table={DB_SCHEMA.PINCODES.table} data={props.pincodes} {...props} />;
    case 'Addresses': return <AddressesView title="Address Master" table={DB_SCHEMA.ADDRESSES.table} data={props.addresses} {...props} />;
    case 'WalletMaster': return <WalletMasterView currentUser={props.currentUser} />;
    case 'Departments': return <DepartmentsView title="Department Master" table={DB_SCHEMA.DEPARTMENTS.table} data={props.departments} {...props} />;
    case 'HSNMaster': return <HSNMasterView title="HSN Master" table={DB_SCHEMA.HSN_MASTER.table} data={props.hsnMaster} {...props} />;
    case 'Units': return <UnitsView title="Unit Master" table={DB_SCHEMA.UNITS.table} data={props.units} {...props} />;
    case 'Accounts': return <AccountsView title="Account Master" table={DB_SCHEMA.ACCOUNTS.table} data={props.accounts} {...props} />;
    case 'Purchase': return <PurchaseView title="Purchase History" data={props.purchases} accounts={props.accounts} currentUser={props.currentUser} onNewPurchase={() => props.setActiveTab('PurchaseEntry')} />;
    case 'Transaction': return <TransactionView {...props} />;

    default: return <DashboardView {...props} />;
  }
}

// --- Dashboard View (Dense ERP Style) ---
