import { toast } from 'sonner';
import { smartSync } from './utils/smartSync';
import { dbSync } from './dbSync';
import { DB_SCHEMA, TABLE_COLUMN_MAPPINGS } from './dbSchema';
import { secureStorage } from './utils/security';

/**
 * Generic Export to Excel function
 * @param {Array} data - Array of objects to export
 * @param {string} fileName - Name of the Excel file (without .xlsx)
 * @param {string} sheetName - Name of the sheet (default: 'Sheet1')
 */
export const exportToExcel = async (data, fileName, sheetName = 'Sheet1') => {
  if (!data || data.length === 0) {
    alert("No data to export!");
    return;
  }
  
  // Dynamic import of XLSX library
  const XLSX = await import('xlsx');
  
  // Convert data to worksheet
  const worksheet = XLSX.utils.json_to_sheet(data);
  
  // Create workbook
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
  
  // Download file
  XLSX.writeFile(workbook, `${fileName}.xlsx`);
};

/**
 * NM MART ERP - Modular Action Controller
 * Handles all 54+ button actions using a unified switch-case logic.
 * Integrated with dbSync for Audit Logging and Database-First synchronization.
 */

export const ERP_MODULES = {
  ITEM_MASTER: DB_SCHEMA.PRODUCTS.table,
  CATEGORY_MASTER: DB_SCHEMA.CATEGORIES.table,
  SUBCAT_MASTER: DB_SCHEMA.SUBCATEGORIES.table,
  BRAND_MASTER: DB_SCHEMA.BRANDS.table,
  ORDER_MASTER: DB_SCHEMA.ORDERS.table,
  ORDER_ITEMS: DB_SCHEMA.ORDER_ITEMS.table,
  BANNER_MASTER: DB_SCHEMA.BANNERS.table,
  COUPON_MASTER: DB_SCHEMA.COUPONS.table,
  OFFER_MASTER: DB_SCHEMA.OFFERS.table,
  PINCODE_MASTER: DB_SCHEMA.PINCODES.table,
  WALLET_MASTER: DB_SCHEMA.WALLET_MASTER.table,
  WALLET_TX: DB_SCHEMA.WALLET_TRANSACTIONS.table,
  ADDRESS_MASTER: DB_SCHEMA.ADDRESSES.table,
  HOME_CONFIG: DB_SCHEMA.HOME_CONFIG.table,
  APP_CONFIG: DB_SCHEMA.APP_CONFIG.table,
  CART_MASTER: DB_SCHEMA.CART.table,
  WISHLIST_MASTER: DB_SCHEMA.WISHLIST.table
};

export const ACTION_TYPES = {
  INSERT: 'INSERT',
  UPDATE: 'UPDATE',
  DELETE: 'DELETE',
  BULK_UPSERT: 'UPSERT',
  FETCH: 'FETCH',
  ATOMIC_ORDER: 'ATOMIC_ORDER',
  ATOMIC_PURCHASE: 'ATOMIC_PURCHASE',
  ADJUST_STOCK: 'ADJUST_STOCK',
  UPLOAD_IMAGE: 'UPLOAD_IMAGE',
  WALLET_ADJUST: 'WALLET_ADJUST',
  MAINTENANCE_EXPORT: 'MAINTENANCE_EXPORT',
  CLEAR_CACHE: 'CLEAR_CACHE',
  GENERATE_BILL: 'GENERATE_BILL',
  GENERATE_GST_INVOICE: 'GENERATE_GST_INVOICE'
};

const PRODUCT_CANONICAL_COLUMN_MAP = {
  itname: 'name',
  itnameprint: 'print_name',
  itemdescription: 'description',
  hsncode: 'hsn_code',
  picture: 'image_url',
  takerate: 'take_rate',
  restrate: 'retail_rate',
  dlvrate: 'delivery_rate',
  onlinerate: 'sale_rate',
  purcrate: 'purchase_rate',
  discperc: 'discount_percent',
  isfav: 'is_favourite',
  unitcode: 'unit_name',
  brandcode: 'brand_name',
  isdiscountable: 'is_discountable',
  gst: 'gst_percent',
  cess: 'cess_percent',
  shopid: 'shop_id',
  ispackage: 'is_package',
  itemstatus: 'item_status'
};

const SENSITIVE_ERP_TABLES = new Set([
  DB_SCHEMA.ADMIN_USERS.table,
  DB_SCHEMA.ACCOUNTS.table,
  DB_SCHEMA.CREDITS.table,
  DB_SCHEMA.COUPONS.table,
  DB_SCHEMA.PINCODES.table,
  DB_SCHEMA.OFFERS.table,
  DB_SCHEMA.ADDRESSES.table,
  DB_SCHEMA.WALLET_MASTER.table,
  DB_SCHEMA.WALLET_TRANSACTIONS.table,
  DB_SCHEMA.USERS.table,
  DB_SCHEMA.DELIVERY_BOYS.table,
  DB_SCHEMA.DELIVERY_CUSTOMERS.table,
  DB_SCHEMA.PRODUCTS.table,
  DB_SCHEMA.CATEGORIES.table,
  DB_SCHEMA.SUBCATEGORIES.table,
  DB_SCHEMA.BRANDS.table,
  DB_SCHEMA.BANNERS.table,
  DB_SCHEMA.ORDERS.table
]);

const getCurrentERPUser = () => {
  try {
    return secureStorage.getItem('nm_user_data');
  } catch {
    return null;
  }
};

const ROLE_WRITE_TABLES = {
  inventory_head: new Set([
    DB_SCHEMA.PRODUCTS.table,
    DB_SCHEMA.UNITS.table,
    DB_SCHEMA.CATEGORIES.table,
    DB_SCHEMA.SUBCATEGORIES.table,
    DB_SCHEMA.BRANDS.table,
    DB_SCHEMA.DEPARTMENTS.table,
    DB_SCHEMA.ACCOUNTS.table,
    DB_SCHEMA.PURCHASES.table
  ]),
  sales_manager: new Set([
    DB_SCHEMA.USERS.table,
    DB_SCHEMA.DELIVERY_CUSTOMERS.table,
    DB_SCHEMA.ADDRESSES.table,
    DB_SCHEMA.ORDERS.table
  ]),
  accountant: new Set([
    DB_SCHEMA.ACCOUNTS.table,
    DB_SCHEMA.CREDITS.table,
    DB_SCHEMA.EXPENSES.table,
    DB_SCHEMA.WALLET_MASTER.table,
    DB_SCHEMA.WALLET_TRANSACTIONS.table
  ])
};

const ERP_ROLE_ALIASES = {
  inventory: 'inventory_head',
  inventory_manager: 'inventory_head',
  stock_manager: 'inventory_head',
  store_manager: 'inventory_head',
  purchase_manager: 'inventory_head',
  sales: 'sales_manager',
  finance: 'accountant'
};

const validateERPWriteAuthorization = (moduleName, actionType) => {
  const user = getCurrentERPUser();
  const rawRole = String(user?.role || 'viewer')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  const role = ERP_ROLE_ALIASES[rawRole] || rawRole;
  const protectedActions = new Set([ACTION_TYPES.INSERT, ACTION_TYPES.UPDATE, ACTION_TYPES.DELETE, ACTION_TYPES.BULK_UPSERT]);

  if (!protectedActions.has(actionType)) {
    return;
  }

  if (!SENSITIVE_ERP_TABLES.has(moduleName)) {
    return;
  }

  if (['super_admin', 'admin'].includes(role) || ROLE_WRITE_TABLES[role]?.has(moduleName)) {
    return;
  }

  if (import.meta.env.DEV) {
    console.warn('[ERP Authorization] Write blocked', {
      moduleName,
      actionType,
      rawRole,
      normalizedRole: role
    });
  }

  throw new Error('Security Error: Insufficient privilege for ERP write operation.');
};

const normalizeUploadPayloadForTable = (tableKey, payload) => {
  if (!Array.isArray(payload) || tableKey !== 'PRODUCTS') {
    return payload;
  }

  return payload.map((record) => {
    const normalized = { ...record };

    Object.entries(record).forEach(([key, value]) => {
      const canonicalKey = PRODUCT_CANONICAL_COLUMN_MAP[key];
      if (canonicalKey && normalized[canonicalKey] === undefined) {
        normalized[canonicalKey] = value;
      }
    });

    return normalized;
  });
};

/**
 * Main Controller Function
 * @param {string} moduleName - The module table name or bucket name
 * @param {string} actionType - The action constant from ACTION_TYPES
 * @param {object|array} payload - Data for the operation
 */
export const handleERPAction = async (moduleName, actionType, payload, options = {}) => {
  // --- Smart Logic Audit ---
  if (import.meta.env.DEV) {
    console.log(`[ERP Dispatch] ${actionType} -> ${moduleName}`, payload);
  }

  // Guard: Prevention of duplicate submissions
  if (window._isERPProcessing) {
    console.warn("Action ignored: ERP is already processing a request");
    return { success: false, error: "System Busy" };
  }

  window._isERPProcessing = true;
  const requestKey = `${moduleName}:${actionType}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
  window.__erpRequestKey = requestKey;
  
  let toastId = null;
  try {
    let data = null;

    // Show loading for heavy operations
    if (['INSERT', 'UPDATE', 'DELETE', 'UPSERT'].includes(actionType)) {
      toastId = toast.loading(`Syncing ${moduleName}...`);
    }

    validateERPWriteAuthorization(moduleName, actionType);

    switch (actionType) {
      case ACTION_TYPES.FETCH:
        data = await dbSync.fetch(moduleName, payload);
        break;

      case ACTION_TYPES.INSERT:
        // Bariki: Automatic Timestamping (ID is handled by DB auto-increment)
        const insertPayload = Array.isArray(payload) ? payload : [payload];
        const sanitizedInsert = insertPayload.map(item => ({
          ...item,
          created_at: item.created_at || new Date().toISOString(),
          updated_at: new Date().toISOString()
        }));
        data = await dbSync.insert(moduleName, sanitizedInsert, options);
        break;

      case ACTION_TYPES.UPDATE:
        if (!payload.id) throw new Error("Update requires an ID");
        const { id, ...updateData } = payload;
        // Bariki: Protect critical system fields
        delete updateData.created_at;
        updateData.updated_at = new Date().toISOString();
        data = await dbSync.update(moduleName, id, updateData);
        break;

      case ACTION_TYPES.DELETE:
        if (!payload.id) throw new Error("Delete requires an ID");
        // Bariki: Hard delete only for non-inventory tables
        const hardDeleteTables = ['app_config', 'system_logs', 'notifications', 'cart', 'wishlist'];
        const isHard = hardDeleteTables.includes(moduleName);
        data = await dbSync.delete(moduleName, payload.id, isHard);
        break;

      case ACTION_TYPES.BULK_UPSERT:
        // Bariki: Split huge datasets automatically in Controller
        data = await dbSync.saveBatch(moduleName, payload);
        break;

      case ACTION_TYPES.ATOMIC_ORDER:
        data = await dbSync.executeAtomic('place_order_atomic', payload, DB_SCHEMA.ORDERS.table, 'ATOMIC_PLACE_ORDER');
        break;

      case ACTION_TYPES.ATOMIC_PURCHASE:
        data = await dbSync.executeAtomic('create_purchase_entry_v2', payload, DB_SCHEMA.PURCHASES.table, 'ATOMIC_CREATE_PURCHASE');
        break;

      case ACTION_TYPES.ADJUST_STOCK:
        data = await dbSync.executeAtomic('adjust_stock_atomic', payload, DB_SCHEMA.PRODUCTS.table, 'ATOMIC_ADJUST_STOCK');
        break;

      case ACTION_TYPES.WALLET_ADJUST:
        data = await dbSync.executeAtomic('admin_adjust_wallet_atomic', {
          p_user_id: payload?.user_id,
          p_tenant_id: payload?.tenant_id,
          p_company_code: payload?.company_code,
          p_amount: payload?.amount,
          p_type: payload?.type,
          p_reason: payload?.reason,
        }, DB_SCHEMA.WALLET_MASTER.table, 'ATOMIC_WALLET_ADJUST');
        break;

      case ACTION_TYPES.MAINTENANCE_EXPORT:
        data = await dbSync.fetch(moduleName, {throwOnError:true});
        await exportToExcel(data, moduleName === DB_SCHEMA.PRODUCTS.table ? 'Store_Products' : payload.fileName);
        break;

      case ACTION_TYPES.CLEAR_CACHE:
        if (typeof window.__NM_REFRESH_DATA__ !== 'function') throw Error('Refresh unavailable');
        await window.__NM_REFRESH_DATA__(true,true,{fullRefresh:true});
        break;

      default:
        throw new Error(`Invalid Action: ${actionType}`);
    }

    if ([ACTION_TYPES.INSERT,ACTION_TYPES.UPDATE,ACTION_TYPES.BULK_UPSERT,ACTION_TYPES.DELETE].includes(actionType)) {
      smartSync.invalidateResource(moduleName);
    }
    if (toastId && (options.silentSuccess || [DB_SCHEMA.CATEGORIES.table, DB_SCHEMA.SUBCATEGORIES.table].includes(moduleName))) {
      toast.dismiss(toastId);
    } else if (toastId) {
      toast.success(`${actionType} Successful`, { id: toastId });
    }
    return { success: true, data };

  } catch (error) {
    if (toastId) toast.dismiss(toastId);
    console.error(`[Controller Logic Failure]`, error);
    const code = error?.code || error?.status || 'none';
    const details = error?.details || '';
    const hint = error?.hint || '';
    if (import.meta.env.DEV) {
      console.error(`[handleERPAction] Full error breakdown:`, {
        message: error.message, code, details, hint, stack: error.stack
      });
    }
    const safeMsg = error?.message
      ? String(error.message).replace(/Security Error: RLS Policy denied this (insert|update|deletion)\./g, 'DB policy check failed — check browser Console for actual error.')
      : 'Unknown error';
    toast.error(`Error: ${safeMsg}${code && code !== 'none' ? ` (${code})` : ''}`);
    return { success: false, error: safeMsg, code, details, hint };
  } finally {
    window._isERPProcessing = false;
  }
};

/**
 * Parse Excel or CSV file properly using XLSX library
 * Handles both .xlsx and .csv files
 * @param {File} file - The uploaded file
 * @param {object} columnMapping - Maps display labels to database columns
 * @returns {Array} - Parsed data
 */
export const parseERPCSV = async (file, columnMapping, uniqueField = null) => {
  // Dynamic import of XLSX library
  const XLSX = await import('xlsx');
  
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    
    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target.result);
        const workbook = XLSX.read(data, { type: 'array' });
        
        // Get first sheet
        const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
        
        // Convert sheet to JSON
        const jsonData = XLSX.utils.sheet_to_json(firstSheet, { header: 1, defval: "", raw: false });
        
        // Clean up empty rows at the end and filter out rows that are entirely empty
        const cleanRows = jsonData.filter(row => row && row.some(cell => cell !== null && cell !== undefined && String(cell).trim() !== ""));

        if (cleanRows.length === 0) {
          reject(new Error("File is empty or contains no valid data rows"));
          return;
        }
        
        // Get headers from first row
        const headers = cleanRows[0].map(h => String(h || "").trim());
        if (import.meta.env.DEV) {
          console.log("Excel file headers found:", headers);
          console.log("Expected column mapping keys:", Object.keys(columnMapping));
        }
        
        // Create case-insensitive header map
        const headerMap = {};
        headers.forEach((header, index) => {
          if (header) headerMap[header.toLowerCase()] = index;
        });
        
        // Create case-insensitive column mapping lookup
        const normalizedColumnMapping = {};
        Object.keys(columnMapping).forEach(key => {
          normalizedColumnMapping[key.toLowerCase()] = columnMapping[key];
        });
        
        // Find which of our expected headers are present
        const matchedHeaders = Object.keys(normalizedColumnMapping).filter(key => headerMap[key] !== undefined);
        if (import.meta.env.DEV) {
          console.log("Matched headers:", matchedHeaders);
        }
        
        // Parse data rows (starting from row index 1)
        const parsedData = cleanRows.slice(1).map(row => {
          const record = {};
          let hasAnyValue = false;
          
          Object.keys(normalizedColumnMapping).forEach((headerKey) => {
            const dbColumn = normalizedColumnMapping[headerKey];
            const colIndex = headerMap[headerKey];
            
            if (colIndex !== undefined) {
              const value = row[colIndex];
              let cleanValue = (value === undefined || value === null) ? '' : String(value).trim();
              
              if (cleanValue !== '') {
                hasAnyValue = true;
                if (dbColumn !== 'barcode' && !isNaN(Number(cleanValue)) && cleanValue !== '') {
                  record[dbColumn] = Number(cleanValue);
                } else {
                  record[dbColumn] = cleanValue;
                }
              } else {
                record[dbColumn] = null; // Important for numeric fields in DB
              }
            }
          });
          
          return hasAnyValue ? record : null;
        }).filter(record => record !== null);

        if (parsedData.length === 0) {
          const expectedHeaders = Object.keys(columnMapping).join(", ");
          const foundHeaders = headers.join(", ");
          reject(new Error(`No data found matching the required headers.\n\nExpected headers (any of): ${expectedHeaders}\n\nFound headers: ${foundHeaders}\n\nPlease check your Excel column names.`));
          return;
        }
        
        // Remove duplicates based on unique field if specified
        let uniqueData = parsedData;
        if (uniqueField) {
          uniqueData = [];
          const seenValues = new Set();
          
          // Iterate in reverse to keep last occurrence of each unique value
          for (let i = parsedData.length - 1; i >= 0; i--) {
            const item = parsedData[i];
            const fieldValue = item[uniqueField] ? String(item[uniqueField]).trim() : null;
            
            if (fieldValue && !seenValues.has(fieldValue)) {
              seenValues.add(fieldValue);
              uniqueData.unshift(item);
            } else if (!fieldValue) {
              // If no unique field value, add it (but we'll let DB handle)
              uniqueData.unshift(item);
            }
          }
        }
        
        if (import.meta.env.DEV) {
          console.log("Parsed unique data:", uniqueData);
        }
        resolve(uniqueData);
      } catch (error) {
        console.error("[Parse Error]", error);
        reject(new Error("Failed to parse file. Please use a valid Excel or CSV file."));
      }
    };
    
    reader.onerror = () => reject(new Error("Failed to read file"));
    reader.readAsArrayBuffer(file);
  });
};

/**
 * Generic function to upload Excel/CSV data for any table
 * @param {File} file - The Excel/CSV file
 * @param {string} tableKey - The table key from DB_SCHEMA (e.g., 'PRODUCTS', 'CATEGORIES')
 * @param {function} setLoading - Loading state setter
 * @param {function} onSuccess - Success callback (receives processed data and message)
 * @param {function} onError - Error callback
 * @param {string} uniqueField - Optional unique field for deduplication
 * @param {function} processData - Optional custom function to process parsed data before upload
 */
export const uploadExcelForTable = async (
  file, 
  tableKey, 
  setLoading = null, 
  onSuccess = null, 
  onError = null, 
  uniqueField = null,
  processData = null
) => {
  console.log("[uploadExcelForTable] ENTERING function");
  
  if (!file) {
    console.log("[uploadExcelForTable] EXITING: No file selected");
    if (onError) onError(new Error("No file selected"));
    return;
  }
  
  try {
    console.log("[uploadExcelForTable] Setting loading to true");
    if (setLoading) setLoading(true);
    
    console.log("[uploadExcelForTable] Getting table info for", tableKey);
    // Get table info from DB_SCHEMA
    const tableInfo = DB_SCHEMA[tableKey];
    if (!tableInfo) {
      throw new Error(`Invalid table: ${tableKey}`);
    }
    console.log("[uploadExcelForTable] Table info found:", tableInfo);
    
    console.log("[uploadExcelForTable] Getting column mappings");
    // Get column mappings for this table
    const columnMapping = TABLE_COLUMN_MAPPINGS[tableKey] || {};
    
    console.log("[uploadExcelForTable] Parsing Excel file");
    // Parse the Excel file
    const parsedData = await parseERPCSV(file, columnMapping, uniqueField);
    if (!parsedData || parsedData.length === 0) {
      throw new Error("No data found in file");
    }
    console.log("[uploadExcelForTable] Excel parsed, record count:", parsedData.length);
    
    if (import.meta.env.DEV) {
      console.log(`Uploading ${parsedData.length} records to ${tableInfo.table}`);
      console.log("Parsed data sample:", parsedData[0]);
    }
    
    try {
      console.log("DEBUG 1");
      let processedData = parsedData;
      
      console.log("DEBUG 2 - Normalize payload FIRST (preserve original + add canonical)");
      processedData = normalizeUploadPayloadForTable(tableKey, processedData);

      console.log("DEBUG 3 - Then apply custom processData");
      if (processData) {
        console.log("DEBUG 3a");
        processedData = await processData(processedData);
      }

      console.log("DEBUG 4");
      const expectedColumns = new Set(Object.values(TABLE_COLUMN_MAPPINGS[tableKey] || {}));

      console.log("DEBUG 5");
      const payloadColumns = Object.keys(processedData[0] || {});

      console.log("DEBUG 6");
      const unknownColumns = payloadColumns.filter(column => !expectedColumns.has(column));

      console.log("DEBUG 7");
      if (unknownColumns.length > 0 && import.meta.env.DEV) {
        console.warn(`[${tableKey} Upload] Payload contains columns outside the active Supabase mapping`, {
          unknownColumns,
          expectedColumns: Array.from(expectedColumns)
        });
      }

      console.log("DEBUG 8");
      // Upload to database
      const result = await dbSync.insert(tableInfo.table, processedData);

      console.log("DEBUG 9");
      
      smartSync.invalidateResource(tableInfo.table);
      const successMessage = `SUCCESS! ${processedData.length} records imported to ${tableKey}`;
      if (import.meta.env.DEV) console.log(successMessage);
      if (onSuccess) onSuccess(processedData, successMessage);
      alert(successMessage);
    } catch (e) {
      console.error("UPLOAD FLOW ERROR", e);
      throw e;
    }
    
  } catch (error) {
    console.error(`[uploadExcelForTable][${tableKey} Upload Error]`, error);
    console.error("[uploadExcelForTable] Error stack:", error.stack);
    console.error("[uploadExcelForTable] Full error breakdown:", {
      message: error?.message, code: error?.code, details: error?.details, hint: error?.hint
    });
    if (onError) onError(error);
    const code = error?.code || error?.status || '';
    const rawMsg = String(error?.message || 'Unknown error');
    const filteredMsg = rawMsg.replace(
      /Security Error: RLS Policy denied this (insert|update|deletion)\./g,
      'DB policy check failed — open F12 → Console for the ACTUAL Supabase error code and details.'
    );
    alert(`Upload Failed: ${filteredMsg}${code ? ` [code: ${code}]` : ''}`);
  } finally {
    console.log("[uploadExcelForTable] EXITING function (finally block)");
    if (setLoading) setLoading(false);
  }
};

/**
 * Download a sample Excel template for any table
 * @param {string} tableKey - The table key from DB_SCHEMA
 */
export const downloadExcelTemplate = async (tableKey) => {
  try {
    // Dynamic import of XLSX library
    const XLSX = await import('xlsx');
    
    // Get column mappings for this table
    const columnMapping = TABLE_COLUMN_MAPPINGS[tableKey];
    if (!columnMapping) {
      throw new Error(`No column mapping found for table: ${tableKey}`);
    }
    
    // Create sample data row
    const headers = Object.keys(columnMapping);
    const sampleRow = {};
    headers.forEach(header => {
      const dbColumn = columnMapping[header];
      // Add sample values based on column name
      if (dbColumn.includes('name') || dbColumn.includes('title')) {
        sampleRow[header] = 'Sample ' + dbColumn;
      } else if (dbColumn.includes('id')) {
        sampleRow[header] = ''; // Leave empty for auto-generated IDs
      } else if (dbColumn.includes('price') || dbColumn.includes('rate') || dbColumn.includes('amount') || dbColumn.includes('total') || dbColumn.includes('discount') || dbColumn.includes('gst') || dbColumn.includes('cess') || dbColumn.includes('stock') || dbColumn.includes('quantity')) {
        sampleRow[header] = 100;
      } else if (dbColumn.includes('is_') || dbColumn.includes('active')) {
        sampleRow[header] = 'Yes';
      } else if (dbColumn.includes('date')) {
        sampleRow[header] = new Date().toISOString().split('T')[0];
      } else {
        sampleRow[header] = 'Sample ' + dbColumn;
      }
    });
    
    // Create worksheet and workbook
    const worksheet = XLSX.utils.json_to_sheet([sampleRow]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, `${tableKey} Template`);
    
    // Download file
    XLSX.writeFile(workbook, `${tableKey}_Template.xlsx`);
    
  } catch (error) {
    console.error("[Template Download Error]", error);
    alert(`Failed to download template: ${error.message}`);
  }
};

/**
 * Example Usage for 54+ Buttons:
 * 
 * 1. Add Item Button:
 * handleERPAction(ERP_MODULES.ITEM_MASTER, ACTION_TYPES.INSERT, { name: 'New Item', price: 100 })
 * 
 * 2. Bulk Product Upload:
 * const data = parseERPCSV(csvContent, { 'Product Name': 'name', 'MRP': 'mrp' });
 * handleERPAction(ERP_MODULES.ITEM_MASTER, ACTION_TYPES.BULK_UPSERT, data);
 * 
 * 3. Update Order Status:
 * handleERPAction(ERP_MODULES.ORDER_MASTER, ACTION_TYPES.UPDATE, { id: 123, status: 'Shipped' })
 */
