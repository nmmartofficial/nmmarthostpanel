import { supabase, supabaseConfig } from './supabase';
import { isLocalPosReadOnlyMode, isLocalPosTestMode } from './utils/localPosTestMode';
import { DB_SCHEMA } from './dbSchema';
import { fillProductCosts, setProductCostWriteVersion } from './utils/productCostPrivacy';
import { secureStorage } from './utils/security';
import { processImageForUpload } from './utils/imageHandler';
import { calcInvoiceGSTBreakdown, calcInvoiceItemRow } from './utils/pos/calculations';
import { normalizeActiveFlag, filterActiveRecords } from './utils/activeFilter';

const safeProjection = table => table === DB_SCHEMA.ADMIN_USERS.table
  ? 'id,tenant_id,company_code,auth_user_id,username,name,email,phone,role,permissions,is_active,status,last_login_at,created_at,updated_at,full_name'
  : table === DB_SCHEMA.USERS.table ? 'id,tenant_id,company_code,name,email,phone,gender,dob,address,pincode,referral_code,referred_by_user_id,is_active,signup_source,created_at,updated_at' : '*';

/**
 * NM MART - Table Synchronization Module
 * Unified CRUD logic for all 18 tables with Audit Logging.
 */

// --- 1. CONFIGURATION & CONSTANTS ---

// Strict whitelist of allowed product columns — covers:
//   (a) products table full schema (legacy 31 + modern 22 + 3 fk + 2 tenant + 3 audit + id = 62)
//   (b) readable_products VIEW aliases (name, print_name, description, hsn_code, image_url,
//       take_rate, retail_rate, delivery_rate, sale_rate, purchase_rate, stock, discount_percent,
//       is_favourite, unit_name, category_name, brand_name, is_discountable, gst_percent,
//       cess_percent, shop_id, is_package, item_status, is_active, subcategory_name,
//       stock_status — denormalized aliases, NOT persisted on write)
const PRODUCT_WHITELIST = [
  'id', 'tenant_id', 'company_code',
  'name', 'itname', 'print_name', 'itnameprint',
  'description', 'itemdescription', 'item_description', 'barcode',
  'hsn_code', 'hsncode', 'image_url', 'imagename', 'picture',
  'category_id', 'subcategory_id', 'brand_id', 'unit_id',
  'purchase_rate', 'purcrate', 'mrp', 'cost_price',
  'retail_rate', 'restrate', 'take_rate', 'takerate',
  'delivery_rate', 'dlvrate', 'sale_rate', 'onlinerate', 'online_rate', 'selling_price',
  'stock', 'opstock', 'opening_stock', 'low_stock_threshold',
  'unitcode', 'unit_name', 'category_name', 'brand_name',
  'gst_percent', 'gst', 'gst_pct', 'cess_percent', 'cess', 'cess_pct',
  'discount_percent', 'discperc', 'discount_pct', 'discount', 'discount_type',
  'discount_amount', 'max_discount', 'min_selling_price',
  'is_discountable', 'isdiscountable',
  'is_favourite', 'isfav', 'is_package', 'ispackage',
  'item_status', 'itemstatus', 'is_active', 'is_deleted',
  'narration', 'narration2', 'shop_id', 'shopid',
  'itg', 'itc', 'dtcode', 'kcode', 'brandcode',
  'brand_code', 'department_code', 'category_code',
  'sub_category_code', 'item_name', 'item_group_name', 'sub_category_name',
  'item_group', 'item_category', 'subcategory_name', 'admin_user_id',
  'batch_no', 'expiry_date', 'manufactured_date', 'opening_stock_date',
  'created_at', 'updated_at'
];

// Table Configuration for CRUD Operations
// NOTE: Orders table does NOT have `is_active` column in production schema, so we've removed it.
// Only tables that actually have an `is_active` column are listed here.
const TABLES_WITH_IS_ACTIVE = [
  'companies',
  'categories', 'subcategories', 'brands', 'department_master', 'account_master',
  'users', 'admin_users', 'delivery_boy_master',
  'delivery_customer_master', 'wallet_master',
  'expenses', 'expense_categories',
  'addresses', 'pincode_master',
  'banners', 'coupons', 'offers_master',
  'home_config', 'app_config',
  'customer_loyalty', 'loyalty_tiers',
  'unit_master',
  'products'
];

const HARD_DELETE_TABLES = [
  'app_config', 'system_logs', 'notifications', 'cart',
  'wishlist', 'banners', 'coupons', 'offers_master'
];

// onConflict keys: only use when the table has a matching UNIQUE constraint in Postgres.
const CONFLICT_KEYS = {
  'companies': 'company_code',
  'unit_master': 'id', // Better to use id if available, or omit for auto-resolve
  'expense_categories': 'tenant_id,name',
  'loyalty_tiers': 'tenant_id,name',
  'coupons': 'tenant_id,code',
  'app_config': 'tenant_id,key',
  'admin_users': 'tenant_id,username',
  'orders': 'order_number',
  'home_config': 'tenant_id,key',
  'hsn_master': 'hsn_code',
  'products': 'id'
};

// Products Source Strategy:
//   Prefer READABLE_VIEW (readable_products) for READ/list operations because it
//   returns denormalized category/brand/unit names + modern+legacy+derived stock_status
//   aliases ready-to-use. Fallback to direct `products` table if VIEW is missing.
const PRODUCTS_READ_SOURCE = {
  VIEW:   'readable_products',
  TABLE:  (DB_SCHEMA.PRODUCTS && DB_SCHEMA.PRODUCTS.table) ? DB_SCHEMA.PRODUCTS.table : 'products'
};

// Payload Normalization Configuration
const NUMERIC_FIELDS = [
  'sale_rate', 'purchase_rate', 'take_rate', 'retail_rate', 'delivery_rate',
  'takerate', 'restrate', 'dlvrate', 'onlinerate', 'purcrate', 'mrp', 'stock',
  'opstock', 'discount_percent', 'discperc', 'gst', 'gst_percent', 'cess',
  'cess_percent', 'price', 'quantity', 'qty', 'total_amount', 'subtotal',
  'discount', 'delivery_charge', 'wallet_balance', 'amount', 'cgst', 'sgst',
  'igst', 'gst_amount'
];

const BOOLEAN_FIELDS = [
  'is_active',
  'is_available',
  'is_featured',
  'is_deleted',
  'isfav',
  'is_favourite',
  'isdiscountable',
  'is_discountable',
  'ispackage',
  'is_package'
];

// System Constants
const FETCH_BATCH_SIZE = 1000;
const UPSERT_BATCH_SIZE = 500;
const DEFAULT_LOW_STOCK_BUFFER = 5;
const DEFAULT_GST_RATE = 18;

// Image Optimization Constants
const IMAGE_OPTIMIZATION = {
  MAX_WIDTH: 1200,
  QUALITY: 0.7
};

// --- 2. HELPER FUNCTIONS ---

/**
 * HELPER: Compress Image using Canvas
 * "Image Optimization: Badi photos ko upload karne se pehle compress kar de."
 */
const compressImage = async (file, maxWidth = IMAGE_OPTIMIZATION.MAX_WIDTH, quality = IMAGE_OPTIMIZATION.QUALITY) => {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target.result;
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;

        if (width > maxWidth) {
          height = (maxWidth / width) * height;
          width = maxWidth;
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);

        canvas.toBlob((blob) => {
          const compressedFile = new File([blob], file.name, {
            type: 'image/jpeg',
            lastModified: Date.now(),
          });
          resolve(compressedFile);
        }, 'image/jpeg', quality);
      };
    };
  });
};

// Company management is global. Store operations require a selected company.
const resolveTenantContext = async (tableName) => {
  if (tableName === DB_SCHEMA.COMPANIES.table) return {};
  if (isLocalPosReadOnlyMode) {
    return { tenantId: 1, companyCode: 'NMM001' };
  }

  let userData = null;
  let savedCompany = null;

  try { userData = secureStorage.getItem('nm_user_data'); } catch {}
  try { savedCompany = secureStorage.getItem('nm_current_company'); } catch {}

  let tenantId = userData?.tenant_id;
  let companyCode = userData?.company_code;

  if (savedCompany) {
    if ((tenantId && savedCompany.id && String(tenantId)!==String(savedCompany.id)) ||
        (companyCode && savedCompany.company_code && companyCode!==savedCompany.company_code))
      throw new Error('Store selection changed. Sign in to the selected store again.');
    if (!tenantId && savedCompany.id) tenantId = savedCompany.id;
    if (!companyCode && savedCompany.company_code) companyCode = savedCompany.company_code;
  }

  const id = Number(tenantId);
  if (!Number.isSafeInteger(id) || id <= 0 || !String(companyCode ?? '').trim()) {
    throw new Error('Select a store before accessing store data.');
  }
  return { tenantId: id, companyCode: String(companyCode).trim() };
};

const applyTenantFilter = (request, tableName, schemaEntry, tenantId, companyCode) => {
  if (tableName === 'companies' || !schemaEntry?.tenantColumn) return request;

  if (!tenantId || !companyCode) throw new Error('Missing store scope');
  const scoped = request.eq('company_code', companyCode);
  return schemaEntry.tenantColumn === 'company_code' ? scoped : scoped.eq('tenant_id', tenantId);
};

/**
 * HELPER: Inject tenant_id and/or company_code into a payload record.
 * Safe: does not overwrite existing values. ALSO coerces boolean fields
 * (NULL/''/'false'/0 → false etc; undefined → DEFAULT true for is_active).
 */
const injectTenantIntoRecord = (record, schemaEntry, tenantId, companyCode, partial = false) => {
  const r = { ...record };

  // ------------ BOOLEAN COERCION FIRST ------------
  // Prevents NULL booleans in DB that escape frontend filters.
  for (const field of BOOLEAN_FIELDS) {
    if (field in r) {
      const v = r[field];
      if (v === null || v === undefined || v === '' || v === 'null' || v === 'NULL') {
        r[field] = null;
      } else if (typeof v === 'number') {
        r[field] = v !== 0;
      } else if (typeof v === 'string') {
        const s = v.trim().toLowerCase();
        r[field] = (s === 'true' || s === '1' || s === 'yes' || s === 'y' || s === 'on' || s === 't');
      } else if (typeof v !== 'boolean') {
        r[field] = Boolean(v);
      }
      // else already boolean — keep as-is
    }
  }

  // ------------ is_active DEFAULT = true ------------
  // The #1 reason 0 products show up is is_active=NULL rows in production DB.
  // For any table that supports is_active, ensure it is never NULL on write.
  const tableName = schemaEntry?.table;
  if (!partial && !r.id && tableName && TABLES_WITH_IS_ACTIVE.includes(tableName)) {
    if (r.is_active === null || r.is_active === undefined) {
      r.is_active = true;
    }
  }

  if (schemaEntry?.tenantColumn && tableName !== 'companies') {
    if ((r.tenant_id != null && Number(r.tenant_id) !== tenantId) ||
        (r.company_code && r.company_code !== companyCode)) throw new Error('Store mismatch');
    if (partial) {
      delete r.tenant_id;
      delete r.company_code;
    } else {
      if (schemaEntry.tenantColumn === 'tenant_id') r.tenant_id = tenantId;
      r.company_code = companyCode;
    }
  }

  // ------------ Name and itname mutual sync (Prevents NOT NULL constraint crash) ------------
  if (tableName === DB_SCHEMA.PRODUCTS.table && (!partial || r.name || r.itname || r.itnameprint)) {
    const resolvedName = r.name || r.itname || r.itnameprint;
    if (!resolvedName && !r.id) throw new Error('Product name is required.');
    if (resolvedName && !r.name) r.name = resolvedName;
    if (resolvedName && !r.itname) r.itname = resolvedName;
  }

  // ------------ Rate mutual sync ------------
  if (tableName === DB_SCHEMA.PRODUCTS.table) {
    if (r.sale_rate === undefined && r.restrate !== undefined) r.sale_rate = r.restrate;
    if (r.purchase_rate === undefined && r.purcrate !== undefined) r.purchase_rate = r.purcrate;
    if (r.stock === undefined && r.opstock !== undefined) r.stock = r.opstock;
  }

  return r;
};

/**
 * HELPER: Redact sensitive fields before writing to audit logs.
 * Strips passwords, tokens, secrets regardless of where they appear in the payload tree (top-level only — safe).
 */
const redactForAudit = (obj) => {
  if (!obj || typeof obj !== 'object') return obj;
  const sensitive = new Set(['password', 'token', 'secret', 'authorization', 'cookie', 'purchase_rate', 'purcrate', 'cost_price']);
  if (Array.isArray(obj)) return obj.map((x) => redactForAudit(x));
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    out[k] = sensitive.has(String(k).toLowerCase()) ? '[REDACTED]' : v;
  }
  return out;
};

/**
 * HELPER: Check Low Stock and Create Notification
 * "Agar stock Buffer Limit (e.g., 5 units) se niche gaya, toh use notifications table mein push kar dein."
 */
const checkLowStockAndNotify = async (productId, bufferLimit = DEFAULT_LOW_STOCK_BUFFER) => {
  try {
    const userData = secureStorage.getItem('nm_user_data');
    const companyCode = userData?.company_code;
    const { tenantId, companyCode: resolvedCC } = await resolveTenantContext();
    const finalCC = companyCode || resolvedCC;

    const schemaEntry = DB_SCHEMA.PRODUCTS;
    let productRequest = supabase
      .from(DB_SCHEMA.PRODUCTS.table)
      .select('name, stock')
      .eq('id', productId);
    productRequest = applyTenantFilter(productRequest, DB_SCHEMA.PRODUCTS.table, schemaEntry, tenantId, finalCC);

    const { data: product, error } = await productRequest.maybeSingle();
    if (error || !product) return;

    if (product.stock <= bufferLimit) {
      const message = `Low Stock Alert: ${product.name} has only ${product.stock} units left!`;
      
      if (DB_SCHEMA.NOTIFICATIONS) {
        await supabase.from(DB_SCHEMA.NOTIFICATIONS.table).insert([{
          title: 'Inventory Alert',
          message: message,
          type: 'low_stock',
          reference_id: productId,
          tenant_id: tenantId,
          company_code: finalCC,
          created_at: new Date().toISOString()
        }]);
      }

      if (import.meta.env.DEV) console.warn(`[Inventory Alert] ${message}`);
    }
  } catch (err) {
    if (import.meta.env.DEV) console.error("Low Stock Alert System Failed", err);
  }
};

/**
 * Audit Logger Helper
 * Records structured audit trail into system_logs table.
 */
const logTableAction = async (tableName, action, { oldData = null, newData = null, metadata = {} } = {}) => {
  const timestamp = new Date().toISOString();
  let user = { username: 'system', role: 'system', company_code: 'SYSTEM' };
  try {
    const userData = secureStorage.getItem('nm_user_data');
    if (userData) {
      user = userData;
    }
  } catch (e) {
    if (import.meta.env.DEV) console.warn('Failed to get user data for audit log');
  }
  
  try {
    if (DB_SCHEMA.SYSTEM_LOGS) {
      const {error} = await supabase.from(DB_SCHEMA.SYSTEM_LOGS.table).insert([{
        table_name: tableName,
        action_type: action,
        username: user.username || user.name || user.email,
        user_role: user.role,
        company_code: user.company_code,
        old_data: oldData ? JSON.stringify(redactForAudit(oldData)) : null,
        new_data: newData ? JSON.stringify(redactForAudit(newData)) : null,
        metadata: Object.keys(metadata || {}).length > 0 ? JSON.stringify(redactForAudit(metadata)) : null,
        created_at: timestamp
      }]);
      if (error) throw error;
    }
    if (import.meta.env.DEV) {
      console.log(`[Audit Log] [${user.username}] ${action} on ${tableName} at ${timestamp}`, {
        oldData: redactForAudit(oldData),
        newData: redactForAudit(newData),
        metadata: redactForAudit(metadata)
      });
    }
  } catch (err) {
    if (import.meta.env.DEV) console.error("Audit Log Failed", err);
  }
};

/**
 * HELPER: Validate and Normalize Payload before DB Operations
 * "Data Safety: Database mein kachra (dirty data) jane se pehle check karein."
 */
const validatePayload = (tableName, payload) => {
  if (!payload || (typeof payload !== 'object' && !Array.isArray(payload))) {
    throw new Error(`Invalid payload for ${tableName}`);
  }

  const records = Array.isArray(payload) ? payload : [payload];
  let droppedColumnSummary = [];

  for (let i = 0; i < records.length; i++) {
    const record = records[i];
    if (!record || typeof record !== 'object') continue;
  }
};

const protectHistory = table => {
  if ([DB_SCHEMA.ORDERS.table,DB_SCHEMA.ORDER_ITEMS.table,DB_SCHEMA.PAYMENT_TRANSACTIONS.table].includes(table))
    throw Error('Use the order archive instead of permanent deletion.');
};

export const dbSync = {
  getPkColumn: (tableName) => {
    const schemaEntry = Object.values(DB_SCHEMA).find((s) => s.table === tableName);
    return schemaEntry?.pk || schemaEntry?.primaryKey || 'id';
  },

  subscribe: (tableName, callback, { tenantId, companyCode, onStatus } = {}) => {
    if (isLocalPosTestMode && !isLocalPosReadOnlyMode) {
      return { unsubscribe: () => {} };
    }

    if (tenantId === null || tenantId === undefined || tenantId === ''
      || companyCode === null || companyCode === undefined || companyCode === '') {
      console.error('[dbSync.subscribe] Realtime subscription refused without tenant and company scope:', tableName);
      return { unsubscribe: () => {} };
    }

    try {
      const channelName = 'public:' + tableName + '_' + Math.random().toString(36).substring(7);
      const channel = supabase
        .channel(channelName)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: tableName,
            filter: `tenant_id=eq.${tenantId}`,
          },
          (payload) => {
            if (typeof callback === 'function') callback(payload);
          }
        )
        .subscribe((status) => {
          if (typeof onStatus === 'function') onStatus(status);
        });

      return {
        channel,
        unsubscribe: () => {
          try { supabase.removeChannel(channel); } catch (e) {}
        }
      };
    } catch (err) {
      console.warn('[dbSync.subscribe] failed for', tableName, err);
      onStatus?.('CHANNEL_ERROR');
      return { unsubscribe: () => {} };
    }
  },

  fillProductCosts: async products => {
    const scope=await resolveTenantContext(DB_SCHEMA.PRODUCTS.table);
    let user=null;
    try{user=secureStorage.getItem('nm_user_data');}catch{ /* No privileged data without a session. */ }
    return fillProductCosts(supabase,products,{...scope,user});
  },

  fetchProducts: async ({ includeDeleted = false } = {}) => {
    if (isLocalPosTestMode && !isLocalPosReadOnlyMode) return [];

    const { tenantId, companyCode } = await resolveTenantContext();
    if (!tenantId || !companyCode) {
      throw new Error('A tenant and store scope are required to fetch products.');
    }

    const schemaEntry = DB_SCHEMA.PRODUCTS;
    const rows = [];
    let offset = 0;
    let hasMore = true;
    while (hasMore) {
      let request = supabase
        .from(DB_SCHEMA.PRODUCTS.table)
        .select('*');
      request = applyTenantFilter(request, DB_SCHEMA.PRODUCTS.table, schemaEntry, tenantId, companyCode);
      if (!includeDeleted) request = request.or('is_active.is.null,is_active.eq.true');
      request = request.order('id', { ascending: true }).range(offset, offset + FETCH_BATCH_SIZE - 1);

      const { data, error } = await request;
      if (offset > 0 && error?.code === 'PGRST103') break;
      if (error) {
        console.error('[dbSync.fetchProducts] Baseline product fetch failed:', error);
        throw error;
      }
      if (!Array.isArray(data)) throw new Error('Supabase returned an invalid product baseline response.');
      rows.push(...data);
      hasMore = data.length > 0;
      offset += data.length;
    }
    return rows;
  },

  fetchProductsUpdatedSince: async (updatedAfter) => {
    if (isLocalPosTestMode && !isLocalPosReadOnlyMode) return [];
    const timestamp = Date.parse(updatedAfter);
    if (!Number.isFinite(timestamp)) throw new TypeError('A valid updated_at timestamp is required for product delta sync.');

    const { tenantId, companyCode } = await resolveTenantContext();
    if (!tenantId || !companyCode) {
      throw new Error('A tenant and store scope are required to fetch product changes.');
    }

    const schemaEntry = DB_SCHEMA.PRODUCTS;
    const rows = [];
    let offset = 0;
    let hasMore = true;
    while (hasMore) {
      let request = supabase
        .from(DB_SCHEMA.PRODUCTS.table)
        .select('*')
        .gte('updated_at', new Date(timestamp).toISOString());
      request = applyTenantFilter(request, DB_SCHEMA.PRODUCTS.table, schemaEntry, tenantId, companyCode);
      request = request
        .order('updated_at', { ascending: true })
        .order('id', { ascending: true })
        .range(offset, offset + FETCH_BATCH_SIZE - 1);

      const { data, error } = await request;
      if (offset > 0 && error?.code === 'PGRST103') break;
      if (error) {
        console.error('[dbSync.fetchProductsUpdatedSince] Product delta fetch failed:', error);
        throw error;
      }
      if (!Array.isArray(data)) throw new Error('Supabase returned an invalid product delta response.');
      rows.push(...data);
      hasMore = data.length > 0;
      offset += data.length;
    }
    return rows;
  },

  fetch: async (tableName, query = {}) => {
    if (isLocalPosTestMode && !isLocalPosReadOnlyMode) {
      return [];
    }

    try {
      let allData = [];
      let from = 0;
      let hasMore = true;
      const limit = query.limit ?? Infinity;
      const includeDeleted = query.includeDeleted === true;
      const { tenantId, companyCode } = await resolveTenantContext(tableName);
      const schemaEntry = Object.values(DB_SCHEMA).find((s) => s.table === tableName);
      let effectiveSource = tableName;
      let viewFailed = false;
      let isActiveFilterFailed = false; // defence: is_active column missing?

      // --- READ VIEW preference ---
      // NOTE: raw products table is the authoritative source. readable_products can be
      // empty for valid rows when its built-in filters or RLS conditions hide records,
      // which causes the frontend to show zero products even though data exists.
      if (tableName === DB_SCHEMA.PRODUCTS.table) {
        effectiveSource = DB_SCHEMA.PRODUCTS.table;
      } else if (tableName === DB_SCHEMA.ORDERS.table && DB_SCHEMA.READABLE_ORDERS && !query.rawTable) {
        effectiveSource = DB_SCHEMA.READABLE_ORDERS.table;
      } else if (tableName === DB_SCHEMA.USERS.table && DB_SCHEMA.READABLE_USERS) {
        effectiveSource = DB_SCHEMA.READABLE_USERS.table;
      } else if (tableName === DB_SCHEMA.CATEGORIES.table && DB_SCHEMA.READABLE_CATEGORIES && !query.rawTable) {
        effectiveSource = DB_SCHEMA.READABLE_CATEGORIES.table;
      } else if (tableName === DB_SCHEMA.BRANDS.table && DB_SCHEMA.READABLE_BRANDS) {
        // readable_brands omits image_url; use the authoritative table so Brand Master previews work.
        effectiveSource = DB_SCHEMA.BRANDS.table;
      } else if (tableName === DB_SCHEMA.BANNERS.table && DB_SCHEMA.READABLE_BANNERS) {
        effectiveSource = DB_SCHEMA.READABLE_BANNERS.table;
      } else if (tableName === DB_SCHEMA.COUPONS.table && DB_SCHEMA.READABLE_COUPONS) {
        effectiveSource = DB_SCHEMA.READABLE_COUPONS.table;
      }

      let currentBatchLimit;
      let to;

      const buildRequest = (opts = {}) => {
        const {
          source = effectiveSource,
          applyIsActive = !includeDeleted && !isActiveFilterFailed,
        } = opts;
        let req = supabase.from(source).select(query.select || safeProjection(source));
        req = applyTenantFilter(req, source, schemaEntry, tenantId, companyCode);
        if (applyIsActive && !isActiveFilterFailed && TABLES_WITH_IS_ACTIVE.includes(tableName)) {
          req = req.not('is_active', 'is', false);
        }
        if (query.eq) {
          const eqFilters = Array.isArray(query.eq) ? query.eq : [query.eq];
          eqFilters.forEach((filter) => { req = req.eq(filter.column, filter.value); });
        }
        if (query.neq) {
          const neqFilters = Array.isArray(query.neq) ? query.neq : [query.neq];
          neqFilters.forEach((filter) => { req = req.neq(filter.column, filter.value); });
        }
        if (query.gte) req = req.gte(query.gte.column, query.gte.value);
        if (query.lte) req = req.lte(query.lte.column, query.lte.value);
        if (query.ilike) req = req.ilike(query.ilike.column, query.ilike.value);
        if (query.in && Array.isArray(query.in.values)) {
          req = req.in(query.in.column, query.in.values);
        }
        if (query.order) {
          const orderCol = query.order.column;
          req = req.order(orderCol, { ascending: query.order.ascending ?? true });
        } else if (tableName === DB_SCHEMA.BANNERS.table) {
          req = req.order('sort_order', { ascending: true, nullsFirst: false });
          req = req.order('created_at', { ascending: true });
        } else {
          req = req.order('created_at', { ascending: false });
        }
        const key = schemaEntry?.pk;
        if (key && query.order?.column !== key) req = req.order(key, { ascending: true });
        return req;
      };

      while (hasMore) {
        if (allData.length >= limit) { hasMore = false; break; }

        currentBatchLimit = Math.min(FETCH_BATCH_SIZE, limit - allData.length);
        to = from + currentBatchLimit - 1;

        let request = buildRequest().range(from, to);
        let { data, error } = await request;
        // A server cap can truncate any nonempty page. Only stop at the end of the range.
        if (from > 0 && error?.code === 'PGRST103') break;

        // ============== RETRY 1: is_active column missing? strip filter and retry ==============
        if (error && !isActiveFilterFailed && TABLES_WITH_IS_ACTIVE.includes(tableName)) {
          const msg = (error.message || '').toLowerCase();
          const code = error.code;
          if (
            code === '42703' ||
            msg.includes('does not exist') ||
            msg.includes('is_active')
          ) {
            console.warn(`%c[dbSync.fetch] ⚠ is_active filter unsupported on table "${tableName}" (source=${effectiveSource}). Retrying without it. Error: ${code} ${error.message}`,
              'background:#fef3c7;color:#92400e;padding:2px 6px;border-radius:4px');
            isActiveFilterFailed = true;
            const retryReq = buildRequest({ applyIsActive: false }).range(from, to);
            const retry = await retryReq;
            data = retry.data;
            error = retry.error;
          }
        }

        // ============== RETRY 2: Readable VIEW missing? fallback to raw table ==============
        if (!viewFailed && error && effectiveSource !== tableName) {
          console.warn(`[dbSync.fetch] VIEW "${effectiveSource}" failed for table=${tableName}. Falling back to raw table "${tableName}". Error: ${error.code} ${error.message}`);
          viewFailed = true;
          effectiveSource = tableName;
          const retryReq = buildRequest({ source: tableName }).range(from, to);
          const retry = await retryReq;
          if (!retry.error || !error) {
            data = retry.data;
            error = retry.error;
          } else {
            if (!isActiveFilterFailed && TABLES_WITH_IS_ACTIVE.includes(tableName)) {
              const code = retry.error.code;
              const msg = (retry.error.message || '').toLowerCase();
              if (code === '42703' || msg.includes('does not exist')) {
                isActiveFilterFailed = true;
                const retry2 = await buildRequest({ source: tableName, applyIsActive: false }).range(from, to);
                data = retry2.data; error = retry2.error;
              }
            }
          }
        }

        if (error) {
          console.error('[dbSync.fetch Error]', effectiveSource, error.message);
          if (query.throwOnError) throw error;
          return allData;
        }

        if (!data || data.length === 0) { hasMore = false; break; }
        allData.push(...data);
        from += data.length;

      }
      return allData;
    } catch (err) {
      console.error('[dbSync.fetch Failed]', tableName, err.message);
      if (query.throwOnError) throw err;
      return [];
    }
  },

  insert: async (tableName, payload, options = {}) => {
    if (isLocalPosTestMode && (tableName === DB_SCHEMA.ORDERS?.table || tableName === DB_SCHEMA.ORDER_ITEMS?.table)) {
      throw new Error('Local POS Test Mode - live writes are disabled for POS checkout orders.');
    }

    try {
      validatePayload(tableName, payload);
      const { tenantId, companyCode } = await resolveTenantContext(tableName);
      const schemaEntry = Object.values(DB_SCHEMA).find((s) => s.table === tableName);

      const records = Array.isArray(payload) ? payload : [payload];
      const preparedRecords = records.map((rec) =>
        injectTenantIntoRecord(rec, schemaEntry, tenantId, companyCode)
      );

      console.log(`[dbSync.insert] ${tableName}: ${preparedRecords.length} record(s) for tenant=${tenantId}/${companyCode}`);

      if (options.createOnly) {
        if (tableName !== DB_SCHEMA.PRODUCTS.table || preparedRecords.length !== 1 || preparedRecords[0].id != null) {
          throw new Error('New Item must create one product without an existing item ID.');
        }
        const row = preparedRecords[0];
        const barcode = String(row.barcode ?? '').trim();
        if (!barcode) throw new Error('Enter or generate a barcode before saving.');
        const duplicate = await supabase.from(tableName).select('id')
          .eq('tenant_id', tenantId).eq('company_code', companyCode).eq('barcode', barcode).limit(1);
        if (duplicate.error) throw duplicate.error;
        if (duplicate.data?.length) throw new Error('That barcode already belongs to an item. Search for it in Touch Sale or edit it in Item Master.');
        const {data,error} = await setProductCostWriteVersion(supabase.from(tableName).insert([{...row,barcode}]).select(safeProjection(tableName)),tableName);
        if (error) throw error;
        const saved = data?.[0];
        if (data?.length !== 1 || !saved?.id || String(saved.tenant_id) !== String(tenantId) || saved.company_code !== companyCode) {
          throw new Error('New Item save was not confirmed for this store. Check Item Master before trying again.');
        }
        return Array.isArray(payload) ? data : saved;
      }

      // ============ PRODUCTS TABLE: manual barcode-based smart upsert ============
      // NOTE: Production products table does NOT have a UNIQUE(barcode, tenant_id)
      // constraint, so .upsert(..., { onConflict: 'barcode,tenant_id' }) throws 42P10.
      // We therefore manually:
      //   1. split rows into those with a PK `id` (edit case) vs without (new/excel)
      //   2. for rows without id: SELECT existing by (barcode + tenant_id) + UPDATE
      //      if any, otherwise INSERT
      //   3. for rows with id: do a PK upsert (always safe)
      if (tableName === DB_SCHEMA.PRODUCTS.table) {
        const BATCH_SIZE = 100;
        const results = [];
        let firstError = null;

        for (let i = 0; i < preparedRecords.length; i += BATCH_SIZE) {
          const batch = preparedRecords.slice(i, i + BATCH_SIZE);

          const rowsWithId    = batch.filter(r => r.id);
          const rowsWithoutId = batch.filter(r => !r.id);

          // ---------- A) Rows that already have a PK: safe UPSERT on id ----------
          if (rowsWithId.length > 0) {
            const r = await supabase
              .from(tableName)
              .upsert(rowsWithId, { onConflict: 'id', ignoreDuplicates: false })
              .select(safeProjection(tableName)).setHeader('X-Client-Info','nm-private-cost-v1');
            if (r.error) {
              console.error(`[dbSync.insert/products] id-upsert FAIL:`, r.error.code, r.error.message, r.error.details || '');
              if (!firstError) firstError = r.error;
            } else if (r.data) {
              results.push(...r.data);
              console.log(`[dbSync.insert/products] id-upsert batch ${Math.floor(i/BATCH_SIZE)+1}A: ${r.data.length} rows`);
            }
          }

          // ---------- B) Rows WITHOUT a PK (Excel upload / new product) ----------
          if (rowsWithoutId.length > 0) {
            // B-1: collect unique barcodes, lookup existing rows by barcode+tenant_id
            const barcodes = [...new Set(
              rowsWithoutId
                .map(r => r.barcode)
                .filter(b => typeof b === 'string' ? b.trim().length > 0 : b != null)
            )];

            let existingByBarcode = new Map();
            if (barcodes.length > 0) {
              const lookup = await supabase
                .from(tableName)
                .select('id,barcode,tenant_id')
                .eq('tenant_id', tenantId)
                .eq('company_code', companyCode)
                .in('barcode', barcodes);
              if (lookup.error) {
                throw lookup.error;
              } else if (lookup.data) {
                for (const row of lookup.data) {
                  if (!row.barcode) continue;
                  const barcode = String(row.barcode).trim();
                  if (existingByBarcode.has(barcode)) throw new Error('Multiple products match this barcode. Select a product ID.');
                  existingByBarcode.set(barcode, row);
                }
                console.log(`[dbSync.insert/products] found ${existingByBarcode.size} existing product(s) via barcode match`);
              }
            }

            // B-2: split rowsWithoutId into UPDATE (known barcode) vs INSERT (truly new)
            const toUpdate = []; // { id, patch }
            const toInsert = []; // raw records (without id)

            for (const row of rowsWithoutId) {
              const bkey = row.barcode ? String(row.barcode).trim() : '';
              const existing = bkey ? existingByBarcode.get(bkey) : null;
              if (existing) {
                toUpdate.push({ id: existing.id, patch: row });
              } else {
                toInsert.push(row);
              }
            }

            // B-3: UPDATE rows that matched by barcode
            for (const u of toUpdate) {
              const r = await supabase
                .from(tableName)
                .update({ ...u.patch, updated_at: u.patch.updated_at || new Date().toISOString() })
                .eq('id', u.id)
                .eq('tenant_id', tenantId)
                .eq('company_code', companyCode)
                .select(safeProjection(tableName)).setHeader('X-Client-Info','nm-private-cost-v1');
              if (r.error) {
                console.error(`[dbSync.insert/products] barcode-update id=${u.id} FAIL:`, r.error.code, r.error.message);
                if (!firstError) firstError = r.error;
              } else if (r.data?.[0]) {
                results.push(r.data[0]);
              }
            }

            // B-4: INSERT the truly new rows
            if (toInsert.length > 0) {
              const insertedStripped = toInsert.map(({ id, ...rest }) => rest); // remove any null/undefined id fields
              const r = await supabase
                .from(tableName)
                .insert(insertedStripped)
                .select(safeProjection(tableName)).setHeader('X-Client-Info','nm-private-cost-v1');
              if (r.error) {
                console.error(`[dbSync.insert/products] new-insert FAIL (${toInsert.length} rows):`, r.error.code, r.error.message, r.error.details || '');
                if (!firstError) firstError = r.error;
              } else if (r.data) {
                results.push(...r.data);
                console.log(`[dbSync.insert/products] new-insert batch ${Math.floor(i/BATCH_SIZE)+1}B: ${r.data.length} rows`);
              }
            }
          }
        }

        if (firstError || results.length !== preparedRecords.length) {
          firstError ??= new Error('Only '+results.length+' of '+preparedRecords.length+' product writes were confirmed. Reload before retrying.');
          const e = new Error(`DB insert failed for ${tableName}: ${firstError.message}${firstError.details ? ' | ' + firstError.details : ''}`);
          e.code = firstError.code; e.details = firstError.details; e.hint = firstError.hint;
          throw e;
        }

        console.log(`%c[dbSync.insert] ${tableName}: total ${results.length}/${preparedRecords.length} records written to Supabase.`, 'color:#10b981;font-weight:bold');
        return Array.isArray(payload) ? results : results[0];
      }

      // ============ DEFAULT (non-products) TABLES ============
      const conflictKey = CONFLICT_KEYS[tableName];
      const rows = preparedRecords.map(row => {
        if (!String(row.id ?? '').startsWith('temp-')) return row;
        const {id, ...rest} = row;
        return rest;
      });
      const request = supabase.from(tableName);
      const {data,error} = await setProductCostWriteVersion((conflictKey
        ? request.upsert(rows, { onConflict: conflictKey })
        : request.upsert(rows)).select(safeProjection(tableName)),tableName);
      if (error) throw error;

      if (schemaEntry?.tenantColumn && (!Array.isArray(data) || data.length !== preparedRecords.length)) {
        throw new Error(`${tableName} insert returned ${data?.length || 0} of ${preparedRecords.length} saved row(s)`);
      }

      return Array.isArray(payload) ? data : data?.[0];
    } catch (err) {
      console.error('%c[dbSync.insert FAIL]', 'color:#ef4444;font-weight:bold', tableName, '\n  message:', err.message,
        err.code ? `\n  code:${err.code}` : '',
        err.details ? `\n  details:${err.details}` : '',
        err.hint ? `\n  hint:${err.hint}` : '');
      throw err;
    }
  },

  saveBatch: async (tableName, rows) => {
    if (!Array.isArray(rows) || !rows.length) throw Error('No records selected');
    if (rows.every(row=>row.id==null)) return dbSync.insert(tableName, rows);
    if (rows.some(row=>row.id==null)) throw Error('Separate new records and updates');
    const saved=[];
    for (const {id,...patch} of rows) {
      try { saved.push(await dbSync.update(tableName,id,patch)); }
      catch (error) {
        throw Error('Confirmed '+saved.length+' of '+rows.length+' changes. Reload before retrying. '+error.message);
      }
    }
    return saved;
  },

  update: async (tableName, id, payload, {notifyLowStock=true,expectedUpdatedAt} = {}) => {
    if (isLocalPosTestMode && tableName === DB_SCHEMA.ORDERS?.table) {
      throw new Error('Local POS Test Mode - live writes are disabled.');
    }

    try {
      validatePayload(tableName, payload);
      const pkColumn = dbSync.getPkColumn(tableName);
      const { tenantId, companyCode } = await resolveTenantContext(tableName);
      const schemaEntry = Object.values(DB_SCHEMA).find((s) => s.table === tableName);

      const now = new Date().toISOString();
      const updatePayload = { ...payload, updated_at: payload.updated_at || now };
      if (tableName === DB_SCHEMA.ORDERS?.table && updatePayload.order_status) {
        updatePayload.status = updatePayload.order_status;
      }
      const finalPayload = injectTenantIntoRecord(updatePayload, schemaEntry, tenantId, companyCode, true);

      if (import.meta.env.DEV) {
        console.log('[BULK SAVE] SUPABASE UPDATE START', {
          supabaseUrl: supabaseConfig?.url || 'https://mggkadgemqcyybsplkqc.supabase.co',
          table: tableName,
          productId: id,
          tenantId,
          companyCode,
          payloadKeys: Object.keys(finalPayload)
        });
      }

      let updateRequest = supabase.from(tableName).update(finalPayload).eq(pkColumn, id);
      updateRequest = applyTenantFilter(updateRequest, tableName, schemaEntry, tenantId, companyCode);
      if (expectedUpdatedAt !== undefined) {
        updateRequest = expectedUpdatedAt === null
          ? updateRequest.is('updated_at', null)
          : updateRequest.eq('updated_at', expectedUpdatedAt);
      }

      let data, error, status, statusText;
      try {
        const res = await setProductCostWriteVersion(updateRequest.select(safeProjection(tableName)),tableName);
        data = res.data;
        error = res.error;
        status = res.status;
        statusText = res.statusText;
        if (import.meta.env.DEV) {
          console.log('[BULK SAVE] SUPABASE UPDATE RESPONSE', { status, statusText, error, returnedRowCount: data?.length || 0, data });
        }
      } catch (fetchException) {
        console.error('[BULK SAVE] SUPABASE FETCH EXCEPTION', fetchException);
        throw new Error(`${tableName} update(id=${id}) failed: ${fetchException?.message || String(fetchException)}`);
      }


      if (error) {
        const e = new Error(`${tableName} update(id=${id}) failed: ${error.message}${error.details ? ' | ' + error.details : ''}`);
        e.code = error.code; e.details = error.details; e.hint = error.hint;
        throw e;
      }
      if (tableName === DB_SCHEMA.ORDERS?.table && (!Array.isArray(data) || data.length === 0)) {
        throw new Error(`${tableName} update(id=${id}) did not update a row. Check the order ID, tenant access, and Supabase RLS policies.`);
      }
      if (schemaEntry?.tenantColumn && (!Array.isArray(data) || data.length !== 1)) {
        throw new Error(`${tableName} update(id=${id}) matched no row in the current tenant or was not permitted by RLS`);
      }
      console.log(`%c[dbSync.update] ${tableName} id=${id} OK, returned ${data?.length || 0} row(s)`, 'color:#3b82f6');
      if (notifyLowStock && tableName === DB_SCHEMA.PRODUCTS?.table && data?.[0]) {
        // Low stock check after product update
        try { void checkLowStockAndNotify(data[0].id); } catch (_) {}
      }
      return data?.[0] || null;
    } catch (err) {
      console.error('%c[dbSync.update FAIL]', 'color:#ef4444;font-weight:bold', tableName, 'id=' + id,
        '\n  message:', err.message,
        err.code ? `\n  code:${err.code}` : '',
        err.details ? `\n  details:${err.details}` : '');
      // Clarify Postgres unique_violation (23505) so caller can show user-friendly message
      if (err.code === '23505' || (typeof err.message === 'string' && err.message.includes('23505'))) {
        err.message = `${err.message} (Unique constraint violated — likely duplicate barcode or another unique column. Check the data and try again, or change the field that must be unique.)`;
      }
      throw err;
    }
  },

  executeAtomic: async (functionName, payload, tableName = 'orders', action = 'ATOMIC_OPERATION') => {
    if (isLocalPosTestMode && functionName === 'place_order_atomic') {
      throw new Error('Local POS Test Mode - live atomic mutations are disabled.');
    }
    if (isLocalPosTestMode && functionName === 'admin_adjust_wallet_atomic') {
      throw new Error('Local POS Test Mode - live wallet adjustments are disabled.');
    }

    if (!['place_order_atomic', 'create_purchase_atomic', 'create_purchase_entry_v2', 'admin_adjust_wallet_atomic', 'adjust_stock_atomic'].includes(functionName)) {
      throw new Error(`Unsupported atomic function: ${functionName}`);
    }

    try {
      const rpcArgs = functionName === 'admin_adjust_wallet_atomic' ? payload : { p_payload: payload };
      let rpc = functionName;
      if (import.meta.env.VITE_POS_RECEIPTS_V2 === 'true') {
        if (functionName === 'place_order_atomic') rpc = 'place_order_once';
        if (functionName === 'admin_adjust_wallet_atomic' && payload.p_request_id) rpc = 'adjust_wallet_once';
      }
      const { data, error } = await supabase.rpc(rpc, rpcArgs);
      if (error) {
        const atomicError = new Error(error.message || `${action} failed`);
        atomicError.code = error.code;
        atomicError.details = error.details;
        atomicError.hint = error.hint;
        throw atomicError;
      }

      return data;
    } catch (err) {
      console.error(`[dbSync.${action} FAIL]`, tableName, err.message);
      throw err;
    }
  },

  delete: async (tableName, id, isHard = false) => {
    protectHistory(tableName);
    try {
      const pkColumn = dbSync.getPkColumn(tableName);
      const { tenantId, companyCode } = await resolveTenantContext(tableName);
      const schemaEntry = Object.values(DB_SCHEMA).find((s) => s.table === tableName);

      let req = supabase.from(tableName).delete().eq(pkColumn, id);
      req = applyTenantFilter(req, tableName, schemaEntry, tenantId, companyCode);
      const { error } = await req;
      if (error) {
        const e = new Error(`${tableName} permanent delete(id=${id}) failed: ${error.message}${error.details ? ' | ' + error.details : ''}`);
        e.code = error.code; e.details = error.details; e.hint = error.hint;
        throw e;
      }
      await logTableAction(tableName, 'DELETE_PERMANENT', { oldData: { id } });
      console.log(`%c[dbSync.delete] PERMANENT ${tableName} id=${id} OK`, 'color:#f59e0b');
      return true;
    } catch (err) {
      console.error('%c[dbSync.delete FAIL]', 'color:#ef4444;font-weight:bold', tableName, 'id=' + id,
        '\n  message:', err.message,
        err.code ? `\n  code:${err.code}` : '',
        err.details ? `\n  details:${err.details}` : '');
      throw err;
    }
  },

  deleteAll: async (tableName) => {
    try {
      protectHistory(tableName);
      const { tenantId, companyCode } = await resolveTenantContext(tableName);
      const schemaEntry = Object.values(DB_SCHEMA).find((s) => s.table === tableName);
      let delReq = supabase.from(tableName).delete();
      delReq = applyTenantFilter(delReq, tableName, schemaEntry, tenantId, companyCode);
      const { error } = await delReq;
      if (error) {
        const e = new Error(`${tableName} permanent deleteAll failed: ${error.message}${error.details ? ' | ' + error.details : ''}`);
        e.code = error.code; e.details = error.details; e.hint = error.hint;
        throw e;
      }
      await logTableAction(tableName, 'DELETEALL_PERMANENT', {});
      console.log(`[dbSync.deleteAll] PERMANENT ${tableName}: rows deleted`);
      return { success: true };
    } catch (err) {
      console.error('%c[dbSync.deleteAll FAIL]', 'color:#ef4444;font-weight:bold', tableName, err.message);
      return { success: false, error: err.message || String(err), code: err.code, details: err.details };
    }
  }
};

export default dbSync;
