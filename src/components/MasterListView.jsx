import React, { useEffect, useRef, useState } from 'react';
import { 
  Search, FileJson, Download, Plus, GitBranch, 
  Edit2, Trash2, Database, X, Save, RefreshCw, Image as ImageIcon
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { cn, generateUUID } from '../utils/helpers';
import { secureStorage } from '../utils/security';
import { handleERPAction, ACTION_TYPES, parseERPCSV } from '../erpController';
import { DB_SCHEMA } from '../dbSchema';
import { dbSync } from '../dbSync';
import { toast } from 'sonner';
import PaginationFooter from './PaginationFooter';
import { buildBannerActionFields } from '../utils/bannerActions';
import { parseBannerDiscount, decodeBannerDiscount, countBannerDiscountMatches } from '../utils/bannerDiscount.js';
import { supabase } from '../supabase';
import { smartSync } from '../utils/smartSync';
import { isLocalPosReadOnlyMode } from '../utils/localPosTestMode';
import { canChangeMainCategory, confirmedCategoryImpact, confirmedMasterStatus, mainCategoryMatches, masterStatusField, selectedMasterStatusRows } from '../utils/masterStatus';

const parseLinkedProductIds = (value) => {
  if (Array.isArray(value)) return value.map(String).filter(Boolean);
  if (typeof value !== 'string') return value == null || value === '' ? [] : [String(value)];
  try {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed)) return parsed.map(String).filter(Boolean);
  } catch (_) {
    // Legacy single IDs and comma-separated values are handled below.
  }
  return value.split(',').map((id) => id.trim()).filter(Boolean);
};

const getProductBarcodeValue = (product) => String(
  product?.barcode ?? product?.Barcode ?? product?.bar_code ?? product?.rawcode ?? product?.RawCodeNew ?? ''
).trim();

const getProductDisplayName = (product) => String(
  product?.name ?? product?.itname ?? product?.item_name ?? product?.product_name ?? product?.RawName ?? ''
).trim();

const toDateInputValue = (value) => {
  if (!value) return '';
  const valueString = String(value);
  const isoDate = valueString.match(/^\d{4}-\d{2}-\d{2}/)?.[0];
  if (isoDate) return isoDate;
  const parsedDate = new Date(valueString);
  return Number.isNaN(parsedDate.getTime()) ? '' : parsedDate.toISOString().slice(0, 10);
};

const SOFT_DELETE_TABLES = new Set([
  DB_SCHEMA.SUBCATEGORIES.table,
  DB_SCHEMA.BRANDS.table,
  DB_SCHEMA.DEPARTMENTS.table,
  DB_SCHEMA.ACCOUNTS.table,
  DB_SCHEMA.ADMIN_USERS.table
]);

const deleteMasterRecord = async (table, id) => {
  if (table === DB_SCHEMA.CATEGORIES.table) return {success:false,error:'Use Deactivate for main categories.'};
  const isSoftDelete = SOFT_DELETE_TABLES.has(table);
  const isAdminUser = table === DB_SCHEMA.ADMIN_USERS.table;
  const result = await handleERPAction(
    table,
    isSoftDelete ? ACTION_TYPES.UPDATE : ACTION_TYPES.DELETE,
    isSoftDelete
      ? { id, is_active: false, ...(isAdminUser ? { status: 'disabled' } : { is_deleted: true }) }
      : { id }
  );
  if (isSoftDelete && result.success && !result.data) {
    return { ...result, success: false, error: `Failed to hide ${table} record ${id}: no record was updated` };
  }
  return result;
};

export default function MasterListView({ title, table, bucket, fields, data, uploadImage, fetchInitialData, loading, customColumnMapping, filterField, filterOptions = [], ...relatedData }) {
  const [searchTerm, setSearchTerm] = useState('');
  const [masterFilter, setMasterFilter] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [formData, setFormData] = useState({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [productSearchTerm, setProductSearchTerm] = useState('');
  const [showProductDropdown, setShowProductDropdown] = useState(false);
  const [categorySearchTerm, setCategorySearchTerm] = useState('');
  const [showCategoryDropdown, setShowCategoryDropdown] = useState(false);
  const [selectedProductIds, setSelectedProductIds] = useState([]);
  const [multiProductSearchTerm, setMultiProductSearchTerm] = useState('');
  const [showMultiProductDropdown, setShowMultiProductDropdown] = useState(false);
  const [showInactiveDepartments, setShowInactiveDepartments] = useState(false);
  const [inactiveDepartments, setInactiveDepartments] = useState([]);
  const [showInactiveAccounts, setShowInactiveAccounts] = useState(false);
  const [inactiveAccounts, setInactiveAccounts] = useState([]);
  const [showInactiveAdminUsers, setShowInactiveAdminUsers] = useState(false);
  const [inactiveAdminUsers, setInactiveAdminUsers] = useState([]);

  const [categoryFilter,setCategoryFilter] = useState('active');
  const [inactiveCategories,setInactiveCategories] = useState([]);
  const [categoryListState,setCategoryListState] = useState('');
  const [categoryReview,setCategoryReview] = useState(null);
  const [categoryReviewError,setCategoryReviewError] = useState('');
  const [categoryBusy,setCategoryBusy] = useState(false);
  const categoryAction = useRef(false);
  const [categoryRevision,setCategoryRevision] = useState(0);
  const isMainCategory = table === DB_SCHEMA.CATEGORIES.table;
  const canChangeCategory = !isLocalPosReadOnlyMode && canChangeMainCategory(relatedData.currentUser);
  const isDepartmentMaster = table === DB_SCHEMA.DEPARTMENTS.table;
  const isAccountMaster = table === DB_SCHEMA.ACCOUNTS.table;
  const isAdminUserMaster = table === DB_SCHEMA.ADMIN_USERS.table;
  const isBannerMaster = table === DB_SCHEMA.BANNERS.table;
  const tableFields = isBannerMaster
    ? fields.filter(field => !field.editorOnly && (field.name !== 'link_id' || field.type === 'product-multi-search'))
      .map(field => field.name === 'link_id' ? { ...field, label: 'Linked Item' } : field)
    : fields;
  const hasMultiProductField = fields.some((field) => field.type === 'product-multi-search');
  const selectedProducts = (relatedData.products || []).filter((product) =>
    selectedProductIds.some((id) => String(id) === String(product.id))
  );

  const addLinkedProduct = (product) => {
    if (!product) return;
    const productId = String(product.id);
    const nextIds = [...new Set([...parseLinkedProductIds(formData.link_id), productId])];
    setSelectedProductIds(nextIds);
    setFormData((current) => ({ ...current, link_id: JSON.stringify(nextIds) }));
    setMultiProductSearchTerm('');
    setShowMultiProductDropdown(false);
  };

  const removeLinkedProduct = (productId) => {
    setSelectedProductIds((current) => {
      const next = current.filter((id) => String(id) !== String(productId));
      setFormData((currentForm) => ({ ...currentForm, link_id: JSON.stringify(next) }));
      return next;
    });
  };

  // Helper to get full image URL from filename or URL
  const getImageUrl = (src) => {
    if (!src) return null;
    if (src.startsWith('http')) return src;
    const baseUrl = import.meta.env.VITE_SUPABASE_URL;
    if (!baseUrl) {
      console.error('VITE_SUPABASE_URL environment variable is not set');
      return null;
    }
    return `${baseUrl}/storage/v1/object/public/${bucket || 'images'}/${src}`;
  };
  
  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(20);
  const [selectedIds, setSelectedIds] = useState([]);

  useEffect(() => {
    if (!isDepartmentMaster || !showInactiveDepartments) {
      setInactiveDepartments([]);
      return undefined;
    }

    let cancelled = false;
    dbSync.fetch(table, { includeDeleted: true })
      .then((records) => {
        if (!cancelled) {
          setInactiveDepartments((records || []).filter((record) =>
            record.is_active === false || record.is_deleted === true
          ));
        }
      })
      .catch((error) => {
        if (!cancelled) toast.error(`Could not load inactive departments: ${error.message}`);
      });

    return () => {
      cancelled = true;
    };
  }, [data, isDepartmentMaster, showInactiveDepartments, table]);

  useEffect(() => {
    if (!isAccountMaster || !showInactiveAccounts) {
      setInactiveAccounts([]);
      return undefined;
    }

    let cancelled = false;
    dbSync.fetch(table, { includeDeleted: true })
      .then((records) => {
        if (!cancelled) {
          setInactiveAccounts((records || []).filter((record) =>
            record.is_active === false || record.is_deleted === true
          ));
        }
      })
      .catch((error) => {
        if (!cancelled) toast.error(`Could not load inactive accounts: ${error.message}`);
      });

    return () => {
      cancelled = true;
    };
  }, [data, isAccountMaster, showInactiveAccounts, table]);

  useEffect(() => {
    if (!isAdminUserMaster || !showInactiveAdminUsers) {
      setInactiveAdminUsers([]);
      return undefined;
    }

    let cancelled = false;
    dbSync.fetch(table, { includeDeleted: true })
      .then((records) => {
        if (!cancelled) {
          setInactiveAdminUsers((records || []).filter((record) =>
            record.is_active === false || record.status === 'disabled'
          ));
        }
      })
      .catch((error) => {
        if (!cancelled) toast.error(`Could not load inactive users: ${error.message}`);
      });

    return () => {
      cancelled = true;
    };
  }, [data, isAdminUserMaster, showInactiveAdminUsers, table]);

  useEffect(() => {
    if (!isMainCategory || categoryFilter==='active') return undefined;
    let cancelled=false;
    setCategoryListState('loading');setInactiveCategories([]);
    dbSync.fetch(DB_SCHEMA.CATEGORIES.table,{
      rawTable:true,includeDeleted:true,throwOnError:true,eq:{column:'is_active',value:false}
    }).then(rows=>{
      if (!cancelled){setInactiveCategories(rows);setCategoryListState('');}
    }).catch(()=>{
      if (!cancelled)setCategoryListState('error');
    });
    return ()=>{cancelled=true;};
  },[isMainCategory,categoryFilter,categoryRevision,data]);

  const reviewCategory = async (row) => {
    if (!isMainCategory || !canChangeCategory || categoryAction.current) return;
    categoryAction.current=true;setCategoryBusy(true);
    setCategoryReview({id:row.id,name:row.name});setCategoryReviewError('');
    try {
      const {data:impact,error}=await supabase.rpc('admin_main_category_status',{p_category_id:String(row.id)});
      if (error || !confirmedCategoryImpact(impact,row.id)) throw new Error('Could not load the linked items. Nothing has changed.');
      setCategoryReview(impact);
    } catch(error){setCategoryReviewError(error.message);}
    finally{categoryAction.current=false;setCategoryBusy(false);}
  };

  const confirmCategory = async () => {
    if (!canChangeCategory || !confirmedCategoryImpact(categoryReview,categoryReview?.id) || categoryAction.current) return;
    categoryAction.current=true;setCategoryBusy(true);setCategoryReviewError('');
    const active=!categoryReview.active;
    try {
      const {data:updated,error}=await supabase.rpc('admin_main_category_status',{
        p_category_id:categoryReview.id,p_target_active:active,p_expected:categoryReview
      });
      if (error?.code==='MC001') {
        setCategoryReview({id:categoryReview.id,name:categoryReview.name});
        throw new Error('Category or linked items changed. Reload the preview before confirming.');
      }
      if (error || !confirmedCategoryImpact(updated,categoryReview.id,active)) {
        setCategoryReview({id:categoryReview.id,name:categoryReview.name});
        throw new Error('Status was not confirmed. Reload the preview to see the current state.');
      }
      smartSync.invalidateResource(DB_SCHEMA.CATEGORIES.table);
      setCategoryReview(null);setCategoryRevision(v=>v+1);
      toast.success(active?'Main category activated':'Main category deactivated. Linked items were kept.');
      try {await fetchInitialData(true,true);} catch {toast.error('Status saved, but the list did not refresh. Reload the page.');}
    } catch(error){setCategoryReviewError(error.message);}
    finally{categoryAction.current=false;setCategoryBusy(false);}
  };

  const canDeactivateAdminUsers = (ids) => {
    if (!isAdminUserMaster) return true;
    const selectedUsers = (data || []).filter((user) => ids.some((id) => String(id) === String(user.id)));
    const currentUserId = relatedData.currentUser?.id;
    const deactivatesSelf = selectedUsers.some((user) =>
      currentUserId != null && (
        String(user.id) === String(currentUserId)
        || (user.auth_user_id != null && String(user.auth_user_id) === String(currentUserId))
      )
    );
    if (deactivatesSelf) {
      toast.error('You cannot disable your own User Master account');
      return false;
    }

    const activeSuperAdmins = (data || []).filter((user) =>
      user.role === 'super_admin' && user.is_active !== false && user.status !== 'disabled'
    );
    const selectedSuperAdmins = selectedUsers.filter((user) =>
      user.role === 'super_admin' && user.is_active !== false && user.status !== 'disabled'
    );
    if (selectedSuperAdmins.length > 0 && activeSuperAdmins.length <= selectedSuperAdmins.length) {
      toast.error('At least one active Super Admin must remain');
      return false;
    }
    return true;
  };

  // Bulk Actions
  const toggleSelectAll = () => {
    if (selectedIds.length === paginatedData.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(paginatedData.map(item => item.id));
    }
  };

  const toggleSelect = (id) => {
    setSelectedIds(prev =>
      prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]
    );
  };

  const updateMasterStatus = async (item, status) => {
    const field=masterStatusField(item);
    if (!field || isMainCategory) return false;
    const result=await handleERPAction(table,ACTION_TYPES.UPDATE,{
      id:item.id,[field]:status,
      ...((isDepartmentMaster || isAccountMaster) && status ? { is_deleted: false } : {}),
      ...(isAdminUserMaster ? { status: status ? 'active' : 'disabled' } : {})
    },{silentSuccess:true});
    return confirmedMasterStatus(result,item.id,field,status);
  };

  const handleBulkStatus = async (status) => {
    if (isMainCategory || isSubmitting) return;
    const rows=selectedMasterStatusRows(recordsForDisplay,selectedIds).filter(row=>row[masterStatusField(row)]!==status);
    if (!rows.length) return;
    if (!status && !canDeactivateAdminUsers(rows.map(row=>row.id))) return;
    if (!window.confirm(`Change status for ${rows.length} selected record(s)?`)) return;
    setIsSubmitting(true);
    const failed=[];
    try {
      for (const row of rows) if (!await updateMasterStatus(row,status)) failed.push(row.id);
      if (failed.length) toast.error(`${failed.length} of ${rows.length} status changes were not confirmed.`);
      else toast.success(`Updated ${rows.length} record(s)`);
      setSelectedIds(failed);
      if (rows.length>failed.length) await fetchInitialData(true,true);
    } finally {setIsSubmitting(false);}
  };

  const handleBulkDelete = async () => {
    if (isMainCategory) return;
    if (isAdminUserMaster && !canDeactivateAdminUsers(selectedIds)) return;
    const confirmMessage = SOFT_DELETE_TABLES.has(table)
      ? `Hide ${selectedIds.length} selected items?`
      : `PERMANENTLY DELETE ${selectedIds.length} items? This cannot be undone!`;
    if (!window.confirm(confirmMessage)) return;
    setIsSubmitting(true);
    try {
      let successCount = 0;
      for (const id of selectedIds) {
        const res = await deleteMasterRecord(table, id);
        if (res.success) successCount++;
      }
      toast.success(SOFT_DELETE_TABLES.has(table)
        ? `Hidden ${successCount} items`
        : `Deleted ${successCount} items`);
      setSelectedIds([]);
      fetchInitialData();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Import Logic
  const handleImportCSV = async () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.csv,.xlsx,.xls'; // Accept both CSV and Excel files
    input.onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      
      try {
        // Check if file is an image
        if (file.type.startsWith('image/')) {
          throw new Error("यह फ़ाइल इमेज है! इमेज अपलोड करने के लिए 'Create New' बटन पर क्लिक करें, फिर फॉर्म में इमेज फील्ड चुनें!");
        }

        // First, fetch any related data we might need for select fields
        // For example, for subcategories, we need categories to map name to id
        let fetchedRelatedData = {};
        if (relatedData.categories) {
          fetchedRelatedData.categories = relatedData.categories;
        }
        if (relatedData.products) {
          fetchedRelatedData.products = relatedData.products;
        }

        // Create mapping from field labels to names
        const columnMapping = {};
        
        // First, add any top-level custom mappings
        if (customColumnMapping) {
          Object.entries(customColumnMapping).forEach(([key, value]) => {
            columnMapping[key] = value;
          });
        }
        
        // Then add standard mappings
        fields.forEach(f => {
          columnMapping[f.label] = f.name;
          columnMapping[f.name] = f.name; // also map actual name
          
          // Add common variations automatically
          const labelLower = f.label.toLowerCase();
          if (labelLower.includes('category')) {
            columnMapping['Category'] = f.name;
            columnMapping['Category Name'] = f.name;
          }
          if (labelLower.includes('subcategory')) {
            columnMapping['Subcategory'] = f.name;
            columnMapping['Sub Category'] = f.name;
          }
          if (labelLower.includes('name')) {
            columnMapping['Name'] = f.name;
          }
          if (labelLower.includes('active')) {
            columnMapping['Active'] = f.name;
            columnMapping['Is Active'] = f.name;
          }
        });
        
        console.log("Column mapping for import:", columnMapping);
        
        const parsedData = await parseERPCSV(file, columnMapping);
        if (parsedData.length === 0) throw new Error("No data found in file");

        // Process the data to map select fields (like category_id) from name to ID
        const processedData = parsedData.map(item => {
          const processedItem = { ...item };
          
          fields.forEach(field => {
            if (field.type === 'select' && processedItem[field.name]) {
              const value = processedItem[field.name];
              
              // If options are available, try to map name to value
              if (field.options && Array.isArray(field.options)) {
                const option = field.options.find(opt => 
                  String(opt.label).toLowerCase() === String(value).toLowerCase() || 
                  String(opt.value) === String(value)
                );
                if (option) {
                  processedItem[field.name] = option.value;
                }
              }
              
              // Special case for category_id: use relatedData.categories
              if (field.name === 'category_id' && fetchedRelatedData.categories) {
                const category = fetchedRelatedData.categories.find(c => 
                  String(c.name).toLowerCase() === String(value).toLowerCase() || 
                  String(c.id) === String(value)
                );
                if (category) {
                  processedItem[field.name] = category.id;
                }
              }
            }
          });
          
          return processedItem;
        });

        // Generate IDs for new records
        const userData = secureStorage.getItem('nm_user_data');
        const shopId = userData?.shop_id;

        const recordsToInsert = processedData.map(item => {
          const { id, ...rest } = item;
          return {
            ...rest,
            ...(Number.isInteger(id) ? { id } : {}),
            shop_id: shopId,
            is_active: item.is_active !== undefined ? item.is_active : true
          };
        });

        console.log("Processed records to insert:", recordsToInsert);

        // Use insert instead of upsert
        const res = await handleERPAction(table, ACTION_TYPES.INSERT, recordsToInsert);
        if (res.success) {
          alert(`Successfully imported ${recordsToInsert.length} records!`);
          // Silent refresh after import to avoid UI flickering
          setTimeout(() => fetchInitialData(true, true), 500);
        } else {
          throw new Error(res.error);
        }
      } catch (error) {
        console.error("Import Error:", error);
        alert(`Import Failed: ${error.message}`);
      }
    };
    input.click();
  };

  const recordsIncludingInactive = isMainCategory && categoryFilter!=='active'
    ? [...(data || []), ...inactiveCategories]
    : isDepartmentMaster && showInactiveDepartments
    ? [...(data || []), ...inactiveDepartments]
    : isAccountMaster && showInactiveAccounts
      ? [...(data || []), ...inactiveAccounts]
      : isAdminUserMaster && showInactiveAdminUsers
        ? [...(data || []), ...inactiveAdminUsers]
        : isAdminUserMaster
          ? (data || []).filter((user) => user.is_active !== false && user.status !== 'disabled')
          : data || [];
  const recordsForDisplay = isMainCategory || (isDepartmentMaster && showInactiveDepartments) || (isAccountMaster && showInactiveAccounts) || (isAdminUserMaster && showInactiveAdminUsers)
    ? Array.from(new Map(recordsIncludingInactive.map((item) => [String(item.id), item])).values())
    : recordsIncludingInactive;
  const canBulkChange = !isMainCategory && selectedMasterStatusRows(recordsForDisplay,selectedIds).length>0;
  const filteredData = recordsForDisplay.filter(item =>
    (!isMainCategory || mainCategoryMatches(item,categoryFilter)) &&
    (!filterField || !masterFilter || String(item?.[filterField] || '') === masterFilter) &&
    Object.values(item).some(val => String(val).toLowerCase().includes(searchTerm.toLowerCase()))
  );

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm,categoryFilter]);

  const totalPages = Math.ceil(filteredData.length / rowsPerPage);
  const paginatedData = filteredData.slice((currentPage - 1) * rowsPerPage, currentPage * rowsPerPage);

  const handleSubmit = async (e) => {
    e.preventDefault();

    const requiredField = fields.find((field) => {
  if (!field.required || (field.condition && !field.condition(formData))) return false;

  // Image field: check uploaded file OR existing image URL
  if (field.type === 'image') {
    const imageFile = formData[`${field.name}_file`];
    const imageUrl = formData[field.name];

    return !imageFile && (!imageUrl || String(imageUrl).trim() === '');
  }

  // Normal fields
  return (
    formData[field.name] === undefined ||
    formData[field.name] === null ||
    String(formData[field.name]).trim() === ''
  );
});

if (requiredField) {
  toast.error(`${requiredField.label || requiredField.name} is required`);
  return;
}

    if (table === DB_SCHEMA.SUBCATEGORIES.table) {
      const parentCategoryId = formData.category_id == null ? '' : String(formData.category_id).trim();
      const parentCategory = (relatedData.categories || []).find((category) =>
        String(category.id) === parentCategoryId && category.is_active !== false && category.is_deleted !== true
      );
      if (!parentCategory) {
        toast.error('A valid parent category is required');
        return;
      }
    }

    const numericError = fields.find((field) => field.type === 'number' && formData[field.name] !== undefined && formData[field.name] !== '' && !Number.isFinite(Number(formData[field.name])));
    if (numericError) {
      toast.error(`${numericError.label || numericError.name} must be a valid number`);
      return;
    }

    // --- Detailed Validation Bariki ---
    if (table === DB_SCHEMA.PRODUCTS.table) {
      if (formData.sale_rate > formData.mrp) {
        toast.error("Sale Rate cannot be higher than MRP!");
        return;
      }
    }

    if (table === DB_SCHEMA.CATEGORIES.table) {
      const name = String(formData.name || '').trim();
      if (name) {
        const duplicateCategory = (data || []).find((item) => item && String(item.name || '').trim().toLowerCase() === name.toLowerCase() && String(item.id) !== String(editingItem?.id || ''));
        if (duplicateCategory) {
          toast.error(`Category "${name}" already exists. Please use the existing category or edit it instead.`);
          return;
        }
      }
    }


    if (table === DB_SCHEMA.BRANDS.table) {
      const name = String(formData.name || '').trim();
      if (name) {
        const duplicateBrand = (data || []).find((item) => item && String(item.name || '').trim().toLowerCase() === name.toLowerCase() && String(item.id) !== String(editingItem?.id || ''));
        if (duplicateBrand) {
          toast.error(`Brand "${name}" already exists. Please reuse the existing brand instead of creating a duplicate.`);
          return;
        }
      }
    }

    if ([DB_SCHEMA.UNITS.table, DB_SCHEMA.DEPARTMENTS.table].includes(table)) {
      const name = String(formData.name || '').trim().toLowerCase();
      const code = String(formData.code || '').trim().toLowerCase();
      let recordsToCheck = data || [];
      if (isDepartmentMaster) {
        try {
          recordsToCheck = await dbSync.fetch(table, { includeDeleted: true });
        } catch (error) {
          toast.error(`Could not verify department duplicates: ${error.message}`);
          return;
        }
      }
      const duplicate = recordsToCheck.find((item) => {
        if (String(item.id) === String(editingItem?.id || '')) return false;
        return (name && String(item.name || '').trim().toLowerCase() === name)
          || (code && String(item.code || '').trim().toLowerCase() === code);
      });
      if (duplicate) {
        toast.error('A record with the same name or code already exists');
        return;
      }
    }

    if (table === DB_SCHEMA.COUPONS.table) {
      const code = String(formData.code || '').trim().toUpperCase();
      const duplicate = (data || []).find((item) => String(item.id) !== String(editingItem?.id || '') && String(item.code || '').trim().toUpperCase() === code);
      if (duplicate) {
        toast.error(`Coupon code "${code}" already exists`);
        return;
      }
      const discountValue = Number(formData.discount_value);
      const minimum = Number(formData.min_order_amount || 0);
      const maximum = Number(formData.max_discount || 0);
      if (
        !code
        || !Number.isFinite(discountValue)
        || discountValue < 0
        || (formData.discount_type === 'percentage' && discountValue > 100)
        || !Number.isFinite(minimum)
        || minimum < 0
        || !Number.isFinite(maximum)
        || maximum < 0
      ) {
        toast.error('Enter a valid coupon code, discount and non-negative limits');
        return;
      }
    }

    if (table === DB_SCHEMA.OFFERS.table) {
      const offerType = String(formData.offer_type || '').toLowerCase();
      const discountValue = Number(formData.discount_value || 0);
      const minimum = Number(formData.min_order_amount || 0);
      if (!['bogo', 'percentage', 'fixed', 'discount', 'bundle'].includes(offerType)) {
        toast.error('Choose a supported offer type');
        return;
      }
      if (
        !Number.isFinite(discountValue)
        || discountValue < 0
        || (offerType === 'percentage' && discountValue > 100)
        || !Number.isFinite(minimum)
        || minimum < 0
      ) {
        toast.error('Offer discounts and minimum order amounts must be valid and non-negative');
        return;
      }
      if (offerType === 'bogo') {
        const buyQty = Number(formData.buy_qty);
        const getQty = Number(formData.get_qty);
        if (!Number.isInteger(buyQty) || buyQty <= 0 || !Number.isInteger(getQty) || getQty <= 0) {
          toast.error('Buy X Get Y requires positive whole-number quantities');
          return;
        }
      }
      if (
        formData.applies_to_type
        && !['all', 'product', 'category'].includes(String(formData.applies_to_type).toLowerCase())
      ) {
        toast.error('Choose a valid offer target');
        return;
      }
    }

    if (table === DB_SCHEMA.USERS.table || table === DB_SCHEMA.DELIVERY_CUSTOMERS.table) {
      if (formData.mobile && !/^[6-9]\d{9}$/.test(formData.mobile)) {
        toast.error("Invalid Mobile Number! Please enter 10 digits.");
        return;
      }
    }

    if (isAccountMaster) {
      const mobile = String(formData.mobile || '').trim();
      const email = String(formData.email || '').trim();
      const gstin = String(formData.gst_no || '').trim().toUpperCase();
      const pan = String(formData.pan_no || '').trim().toUpperCase();

      if (mobile && !/^[6-9]\d{9}$/.test(mobile)) {
        toast.error('Mobile number must be a valid 10-digit Indian mobile number');
        return;
      }
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        toast.error('Enter a valid email address');
        return;
      }
      if (gstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)) {
        toast.error('Enter a valid 15-character GSTIN');
        return;
      }
      if (pan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) {
        toast.error('Enter a valid PAN');
        return;
      }
      const creditLimit = formData.credit_limit;
      if (creditLimit !== undefined && creditLimit !== '' && Number(creditLimit) < 0) {
        toast.error('Credit Limit cannot be negative');
        return;
      }
    }

    if (isAdminUserMaster) {
      const username = String(formData.username || '').trim().toLowerCase();
      const email = String(formData.email || '').trim();
      const phone = String(formData.phone || '').trim();
      if (!/^[a-z0-9][a-z0-9._@-]{1,99}$/.test(username)) {
        toast.error('Username must be 2-100 characters and use only letters, numbers, dot, underscore, @, or hyphen');
        return;
      }
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        toast.error('Enter a valid email address');
        return;
      }
      if (phone && !/^[6-9]\d{9}$/.test(phone)) {
        toast.error('Phone must be a valid 10-digit Indian mobile number');
        return;
      }
      if (
        editingItem
        && relatedData.currentUser?.id != null
        && String(editingItem.id) === String(relatedData.currentUser.id)
        && formData.role !== editingItem.role
      ) {
        toast.error('You cannot change your own User Master role');
        return;
      }

      let allAdminUsers;
      try {
        allAdminUsers = await dbSync.fetch(table, { includeDeleted: true });
      } catch (error) {
        toast.error(`Could not verify user uniqueness: ${error.message}`);
        return;
      }
      const duplicateUser = (allAdminUsers || []).find((user) =>
        String(user.id) !== String(editingItem?.id || '')
        && (
          String(user.username || '').trim().toLowerCase() === username
          || (email && String(user.email || '').trim().toLowerCase() === email.toLowerCase())
        )
      );
      if (duplicateUser) {
        toast.error('Username or email is already assigned to another user');
        return;
      }
      if (formData.is_active === false && !canDeactivateAdminUsers([editingItem?.id].filter(Boolean))) return;
    }

    if (isBannerMaster) {
      const linkType = String(formData.link_type || 'none');
      if (!formData.banner_type) {
        toast.error('Choose a banner placement');
        return;
      }
      if (!['none', 'product', 'category', 'brand', 'url', 'discount'].includes(linkType)) {
        toast.error('Choose a valid banner click action');
        return;
      }
      if (linkType === 'discount') {
        if (formData.banner_type !== 'app' || (editingItem && editingItem.banner_type !== 'app')) {
          toast.error('Use a separate App Banner for this discount, so shared banners stay unchanged.');
          return;
        }
        if (!parseBannerDiscount(formData.discount_mode || 'minimum', formData.discount_percent_input)) {
          toast.error('Enter a discount above 0% and up to 100%, with up to two decimal places.');
          return;
        }
      } else if (linkType === 'product') {
        const linkedProductIds = selectedProductIds.length > 0
          ? selectedProductIds
          : parseLinkedProductIds(formData.link_id || formData.linked_product_id);
        if (linkedProductIds.length === 0) {
          toast.error('Choose at least one product for this banner');
          return;
        }
        const missingProduct = linkedProductIds.find((id) =>
          !(relatedData.products || []).some((product) => String(product.id) === String(id))
        );
        if (missingProduct) {
          toast.error('A linked product is no longer available. Select a valid product.');
          return;
        }
      } else if (linkType === 'brand') {
        const options = fields.find(field => field.name === 'link_id' && field.type === 'select')?.options || [];
        if (!options.some(option => option.value === String(formData.link_id || '').trim())) {
          toast.error('Choose an active brand for this banner');
          return;
        }
      } else if (linkType === 'category') {
        const categoryId = String(formData.link_id || '').trim();
        if (!categoryId || !(relatedData.categories || []).some((category) => String(category.id) === categoryId)) {
          toast.error('Choose a valid category for this banner');
          return;
        }
      } else if (linkType === 'url') {
        const targetUrl = String(formData.link_url || '').trim();
        try {
          const parsedUrl = new URL(targetUrl, window.location.origin);
          if (!['http:', 'https:'].includes(parsedUrl.protocol)) throw new Error('unsupported protocol');
        } catch {
          toast.error('Enter a valid http or https target URL');
          return;
        }
      }

      if (formData.start_date && formData.end_date && String(formData.end_date) < String(formData.start_date)) {
        toast.error('End date cannot be earlier than start date');
        return;
      }
      if (formData.sort_order !== undefined && formData.sort_order !== '' && (
        !Number.isInteger(Number(formData.sort_order)) || Number(formData.sort_order) < 0
      )) {
        toast.error('Display Order must be a non-negative whole number');
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const finalData = { ...formData };
        if (hasMultiProductField && (!isBannerMaster || finalData.link_type === 'product')) {
          finalData.link_id = JSON.stringify(selectedProductIds);
        }
      const allowedKeys = new Set(fields.filter(f => !f.editorOnly).map(f => f.name));

      for (const field of fields) {
        if (field.type === 'image') {
          if (finalData[`${field.name}_file`]) {
            const { url, error: uploadError } = await uploadImage(
              finalData[`${field.name}_file`],
              bucket || 'images',
              !isBannerMaster
            );
            if (uploadError) throw new Error(`Image Upload Failed: ${uploadError}`);
            if (url) {
              finalData[field.name] = url;
              delete finalData[`${field.name}_file`];
            }
          }

          if (!finalData[field.name]) {
            finalData[field.name] = null;
          }
        } else if (field.type === 'boolean' && !(field.name in finalData)) {
          finalData[field.name] = true;
        }
      }

      for (const key of Object.keys(finalData)) {
        if (!allowedKeys.has(key) && !key.endsWith('_file')) {
          delete finalData[key];
        }
      }

      if ([DB_SCHEMA.CATEGORIES.table, DB_SCHEMA.SUBCATEGORIES.table, DB_SCHEMA.BRANDS.table, DB_SCHEMA.BANNERS.table, DB_SCHEMA.DEPARTMENTS.table].includes(table)) {
        if (finalData.name && typeof finalData.name === 'string') {
          finalData.name = finalData.name.trim();
        }
        if (finalData.description && typeof finalData.description === 'string') {
          finalData.description = finalData.description.trim();
        }
      }
      if (isDepartmentMaster) {
        if (typeof finalData.code === 'string') finalData.code = finalData.code.trim();
        if (finalData.is_active !== false) finalData.is_deleted = false;
      }
      if (isAccountMaster) {
        for (const key of ['name', 'mobile', 'email', 'address']) {
          if (typeof finalData[key] === 'string') finalData[key] = finalData[key].trim();
        }
        for (const key of ['gst_no', 'pan_no']) {
          if (typeof finalData[key] === 'string') finalData[key] = finalData[key].trim().toUpperCase();
        }
        if (finalData.is_active !== false) finalData.is_deleted = false;
      }
      if (isAdminUserMaster) {
        finalData.username = String(finalData.username || '').trim().toLowerCase();
        if (typeof finalData.full_name === 'string') finalData.full_name = finalData.full_name.trim();
        if (typeof finalData.email === 'string') finalData.email = finalData.email.trim().toLowerCase();
        if (typeof finalData.phone === 'string') finalData.phone = finalData.phone.trim();
        finalData.is_active = finalData.is_active !== false;
        finalData.status = finalData.is_active ? 'active' : 'disabled';
      }
      if (isBannerMaster) {
        const linkType = String(finalData.link_type || 'none');
        let bannerActionFields;
        if (linkType === 'discount') {
          bannerActionFields = buildBannerActionFields({ linkType, discountMode: formData.discount_mode || 'minimum',
            discountPercent: formData.discount_percent_input });
        } else if (linkType === 'product') {
          const productIds = selectedProductIds.length > 0
            ? selectedProductIds
            : parseLinkedProductIds(finalData.link_id || finalData.linked_product_id);
          bannerActionFields = buildBannerActionFields({ linkType, productIds });
        } else if (linkType === 'brand') {
          bannerActionFields = buildBannerActionFields({ linkType, brandId: finalData.link_id });
        } else if (linkType === 'category') {
          bannerActionFields = buildBannerActionFields({ linkType, categoryId: finalData.link_id });
        } else if (linkType === 'url') {
          bannerActionFields = buildBannerActionFields({ linkType, targetUrl: finalData.link_url });
        } else {
          bannerActionFields = buildBannerActionFields({ linkType: 'none' });
        }
        Object.assign(finalData, bannerActionFields);
        if (finalData.title) finalData.title = String(finalData.title).trim();
      }

      if (isMainCategory && editingItem) delete finalData.is_active;
      let res;
      if (editingItem) {
        res = await handleERPAction(table, ACTION_TYPES.UPDATE, { id: editingItem.id, ...finalData });
      } else {
        // ID removed to let Database handle auto-incrementing numbers (1, 2, 3...)
        res = await handleERPAction(table, ACTION_TYPES.INSERT, finalData);
      }

      if (res && !res.success) {
        throw new Error(`Database Error [Table: ${table}]: ${res.error}`);
      }

      if ([DB_SCHEMA.CATEGORIES.table, DB_SCHEMA.SUBCATEGORIES.table].includes(table)) {
        const savedRecord = Array.isArray(res?.data) ? res.data[0] : res?.data;
        const savedCategoryId = editingItem?.id ?? savedRecord?.id;
        if (savedCategoryId === undefined || savedCategoryId === null) {
          throw new Error(`Database did not return the saved ${title.toLowerCase()} ID`);
        }

        const savedCategories = await dbSync.fetch(table, {
          rawTable: true,
          includeDeleted: true,
          eq: { column: 'id', value: savedCategoryId },
          limit: 1
        });
        const savedCategory = savedCategories.find((category) => String(category.id) === String(savedCategoryId));
        if (!savedCategory) {
          throw new Error(`${title} ${savedCategoryId} was not found in the database after saving`);
        }

        const mismatchedField = fields.find((field) =>
          Object.prototype.hasOwnProperty.call(finalData, field.name)
          && savedCategory[field.name] !== finalData[field.name]
        );
        if (mismatchedField) {
          throw new Error(`${title} ${savedCategoryId} was saved, but ${mismatchedField.label || mismatchedField.name} did not match the submitted value`);
        }
      }

      setShowForm(false);
      setEditingItem(null);
      setFormData({});
      
      // Force immediate refresh from server so the new record appears in the UI right away
      await fetchInitialData(true, true);
      
      const savedTitle = [DB_SCHEMA.CATEGORIES.table, DB_SCHEMA.SUBCATEGORIES.table, DB_SCHEMA.DEPARTMENTS.table].includes(table) ? title : title.slice(0, -1);
      alert(`${savedTitle} saved successfully!`);
    } catch (error) {
      console.error("Form Submission Error:", error);
      alert(`Operation Failed!\n\nReason: ${error.message}\n\nPlease check your internet connection or database permissions.`);
    } finally {
      setIsSubmitting(false);
    }
  };

  const renderMultiProductPicker = () => {
    const term = multiProductSearchTerm.trim().toLowerCase();
    const matches = (relatedData.products || []).filter((product) =>
      (getProductDisplayName(product).toLowerCase().includes(term) || getProductBarcodeValue(product).toLowerCase().includes(term))
      && !selectedProductIds.some((id) => String(id) === String(product.id))
    );
    const addFromInput = () => {
      if (!term) {
        setShowMultiProductDropdown(true);
        return;
      }

      const exactByBarcode = matches.find((product) => getProductBarcodeValue(product).toLowerCase() === term);
      if (exactByBarcode) {
        addLinkedProduct(exactByBarcode);
        return;
      }

      const exactByName = matches.find((product) => getProductDisplayName(product).toLowerCase() === term);
      if (exactByName) {
        addLinkedProduct(exactByName);
        return;
      }

      if (matches.length === 1) {
        addLinkedProduct(matches[0]);
      } else if (matches.length > 1) {
        setShowMultiProductDropdown(true);
      } else {
        const alreadySelected = (relatedData.products || []).some((product) =>
          selectedProductIds.some((id) => String(id) === String(product.id))
          && (
            getProductBarcodeValue(product).toLowerCase() === term
            || getProductDisplayName(product).toLowerCase() === term
          )
        );
        toast.info(alreadySelected ? 'This product is already linked to the banner' : 'No matching product found');
      }
    };
    return <div className="space-y-3">
      <div className="relative flex gap-2">
        <input
          type="text"
          placeholder="Search product name or scan barcode..."
          value={multiProductSearchTerm}
          onChange={(e) => {
            setMultiProductSearchTerm(e.target.value);
            setShowMultiProductDropdown(true);
          }}
          onFocus={() => {
            if (multiProductSearchTerm.trim()) setShowMultiProductDropdown(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              e.stopPropagation();
              addFromInput();
            }
          }}
          className="min-w-0 flex-1 bg-white border-2 border-neutral-100 rounded-xl px-4 py-2.5 text-[11px] font-black focus:border-primary-500 outline-none"
        />
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            addFromInput();
          }}
          className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-primary-600 px-3 py-2 text-[10px] font-black uppercase tracking-widest text-white hover:bg-primary-700"
        >
          <Plus size={14} /> Add
        </button>
        {showMultiProductDropdown && (
          <div className="absolute left-0 right-0 top-full z-[60] mt-2 max-h-52 overflow-y-auto rounded-xl border border-neutral-100 bg-white shadow-xl">
            {matches.slice(0, 20).map((product) => (
              <button
                key={product.id}
                type="button"
                onClick={() => addLinkedProduct(product)}
                className="w-full border-b border-slate-100 px-4 py-2.5 text-left text-[11px] font-bold text-slate-700 last:border-0 hover:bg-blue-50"
              >
                {getProductDisplayName(product)} {getProductBarcodeValue(product) ? `(${getProductBarcodeValue(product)})` : ''}
              </button>
            ))}
            {matches.length === 0 && (
              <div className="px-4 py-3 text-[10px] font-black uppercase tracking-widest text-neutral-500">
                {term ? 'No matching products found' : 'All available products are already linked'}
              </div>
            )}
          </div>
        )}
      </div>
      {selectedProducts.length > 0 && <div className="flex flex-wrap gap-2">{selectedProducts.map((product) => <span key={product.id} className="inline-flex items-center gap-2 rounded-full bg-blue-50 px-3 py-1.5 text-[10px] font-black text-blue-700">{getProductDisplayName(product)}<button type="button" onClick={() => removeLinkedProduct(product.id)} className="text-blue-500 hover:text-red-600" aria-label={`Remove ${getProductDisplayName(product)}`}><X size={13} /></button></span>)}</div>}
    </div>;
  };

  return (
    <div className="flex flex-col space-y-4">
      {/* Header Section matching Item Master style */}
      <div className="flex flex-col md:flex-row gap-4 justify-between items-center bg-white p-4 rounded-xl border border-neutral-200 shadow-enterprise flex-shrink-0">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-primary-600 rounded-lg text-white shadow-md">
            <GitBranch size={20} />
          </div>
          <h2 className="text-base font-black text-neutral-800 uppercase tracking-widest">{title}</h2>
        </div>
        
        <div className="flex flex-col md:flex-row items-center gap-3 w-full md:w-auto">
          <div className="relative w-full md:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" size={14} />
            <input 
              type="text"
              placeholder={`Search ${title}...`}
              className="w-full bg-neutral-50 border border-neutral-200 rounded-lg pl-9 pr-4 py-2 text-[10px] font-black focus:ring-2 focus:ring-primary-500 focus:border-transparent transition-all placeholder-neutral-400 text-neutral-900 outline-none"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
          {filterField && filterOptions.length > 0 && (
            <select
              value={masterFilter}
              onChange={(e) => setMasterFilter(e.target.value)}
              className="w-full md:w-52 bg-neutral-50 border border-neutral-200 rounded-lg px-3 py-2 text-[10px] font-black uppercase tracking-widest text-neutral-700 outline-none"
            >
              <option value="">All Placements</option>
              {filterOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          )}
          {isMainCategory && <label className="text-xs font-bold">Status
            <select value={categoryFilter} onChange={e=>{setCategoryFilter(e.target.value);setSelectedIds([]);}} className="ml-2 rounded border p-2">
              <option value="active">Active</option><option value="inactive">Inactive</option><option value="all">All</option>
            </select>
          </label>}
          {isDepartmentMaster && (
            <button
              type="button"
              onClick={() => setShowInactiveDepartments((current) => !current)}
              className="w-full md:w-auto bg-amber-50 text-amber-800 px-4 py-2 rounded-lg font-black uppercase tracking-widest text-[9px] border border-amber-200 hover:bg-amber-100"
            >
              {showInactiveDepartments ? 'Hide Inactive' : 'Show Inactive'}
            </button>
          )}
          {isAccountMaster && (
            <button
              type="button"
              onClick={() => setShowInactiveAccounts((current) => !current)}
              className="w-full md:w-auto bg-amber-50 text-amber-800 px-4 py-2 rounded-lg font-black uppercase tracking-widest text-[9px] border border-amber-200 hover:bg-amber-100"
            >
              {showInactiveAccounts ? 'Hide Inactive' : 'Show Inactive'}
            </button>
          )}
          {isAdminUserMaster && (
            <button
              type="button"
              onClick={() => setShowInactiveAdminUsers((current) => !current)}
              className="w-full md:w-auto bg-amber-50 text-amber-800 px-4 py-2 rounded-lg font-black uppercase tracking-widest text-[9px] border border-amber-200 hover:bg-amber-100"
            >
              {showInactiveAdminUsers ? 'Hide Inactive' : 'Show Inactive'}
            </button>
          )}
          
          <div className="flex items-center gap-2 w-full md:w-auto">
            {!isMainCategory && <button
              onClick={async () => {
                if (isMainCategory || (isAdminUserMaster && !canDeactivateAdminUsers((data || []).map((item) => item.id)))) return;
                console.log('[MasterListView Delete All] Button clicked! table:', table, 'data:', data);
                let confirmMessage = `क्या आप वाकई सभी ${title} को PERMANENTLY DELETE करना चाहते हैं? ये वापस नहीं लाया जा सकता!`;
                if (SOFT_DELETE_TABLES.has(table)) {
                  confirmMessage = `क्या आप वाकई सभी ${title} को hide करना चाहते हैं?`;
                }
                
                if (!window.confirm(confirmMessage)) {
                  console.log('[MasterListView Delete All] User cancelled');
                  return;
                }
                
                // Delete all records
                const itemsToDelete = data || [];
                console.log('[MasterListView Delete All] Items to delete:', itemsToDelete);
                let hasError = false;
                let firstErrorMsg = null;
                
                for (const item of itemsToDelete) {
                  console.log('[MasterListView Delete All] Deleting item:', item);
                  const res = await deleteMasterRecord(table, item.id);
                  console.log('[MasterListView Delete All] Deleted item, response:', res);
                  
                  if (!res.success) {
                    hasError = true;
                    if (!firstErrorMsg) {
                      firstErrorMsg = res.error;
                    }
                    break; // Stop at first error
                  }
                }
                
                if (hasError) {
                  if (firstErrorMsg && firstErrorMsg.startsWith('409_CONFLICT:')) {
                    const errorMsg = firstErrorMsg.replace('409_CONFLICT:', '');
                    alert(`⚠️ SAB DELETE NAHI HO PAYE!\n\n${errorMsg}\n\nकृपया पहले जुड़े Records को हटाएँ!`);
                  } else {
                    alert(`Delete All Failed!\n\n${firstErrorMsg}`);
                  }
                } else {
                  console.log('[MasterListView Delete All] All items processed, refreshing from Supabase');
                  await fetchInitialData(true, true);
                  alert(SOFT_DELETE_TABLES.has(table)
                    ? `सभी ${title} सफलतापूर्वक hide कर दिए गए!`
                    : `सभी ${title} सफलतापूर्वक DELETE कर दिए गए!`);
                }
              }}
              className="flex-1 md:flex-none bg-red-600 text-white px-4 py-2 rounded-lg font-black uppercase tracking-widest text-[9px] flex items-center justify-center gap-2 hover:bg-red-700 transition-all border border-red-600 shadow-sm"
            >
              <Trash2 size={14} /> Delete All
            </button>}
            <button 
              onClick={handleImportCSV}
              className="flex-1 md:flex-none bg-white text-primary-600 px-4 py-2 rounded-lg font-black uppercase tracking-widest text-[9px] flex items-center justify-center gap-2 hover:bg-primary-50 transition-all border border-primary-600 shadow-sm"
            >
              <FileJson size={14} /> Import
            </button>
            <button 
              onClick={() => handleERPAction(table, ACTION_TYPES.MAINTENANCE_EXPORT, { fileName: `${title}_Export` })}
              className="flex-1 md:flex-none bg-white text-neutral-700 px-4 py-2 rounded-lg font-black uppercase tracking-widest text-[9px] flex items-center justify-center gap-2 hover:bg-neutral-50 transition-all border border-neutral-200 shadow-sm"
            >
              <Download size={14} className="text-primary-600" /> Export
            </button>
            <button 
              onClick={() => { 
                setEditingItem(null); 
                setCategorySearchTerm('');
                // Initialize form data with default values for fields
                const defaultFormData = {};
                fields.forEach(field => {
                  if (field.type === 'boolean') {
                    defaultFormData[field.name] = true;
                  }
                });
                setFormData(defaultFormData); 
                setShowForm(true); 
              }}
              className="flex-1 md:flex-none bg-primary-600 text-white px-5 py-2 rounded-lg font-black uppercase tracking-widest text-[9px] flex items-center justify-center gap-2 shadow-lg shadow-primary-600/20 hover:translate-y-[-1px] transition-all hover:bg-primary-700"
            >
              <Plus size={14} /> Create New
            </button>
          </div>
        </div>
      </div>

      {isMainCategory && categoryFilter!=='active' && categoryListState==='error' && <p role="alert" className="rounded bg-red-50 p-2 text-red-800">Could not load inactive categories. <button type="button" onClick={()=>setCategoryRevision(v=>v+1)} className="underline">Retry</button></p>}
      {isMainCategory && categoryFilter!=='active' && categoryListState==='loading' && <p role="status">Loading inactive categories…</p>}
      {isMainCategory && categoryReview && <dialog ref={node=>{if(node && !node.open)node.showModal();}}
        aria-labelledby="main-category-review-title" onCancel={event=>{event.preventDefault();if(!categoryAction.current)setCategoryReview(null);}}
        className="m-auto max-h-[90dvh] w-[94vw] max-w-xl overflow-auto rounded-xl bg-white p-0 shadow-xl backdrop:bg-slate-900/60">
        <section className="space-y-3 p-4">
          <h3 id="main-category-review-title" className="text-lg font-bold">Review category · {categoryReview.name}</h3>
          {categoryBusy&&<p role="status">Checking category…</p>}
          {categoryReviewError&&<p role="alert" className="text-red-800">{categoryReviewError}</p>}
          {confirmedCategoryImpact(categoryReview,categoryReview.id)&&<>
            <p>Changing the category status can affect storefront visibility. It does not delete or unlink any items.</p>
            <div className="grid grid-cols-2 gap-3">
              {[['Products',categoryReview.products],['Subcategories',categoryReview.subcategories]].map(([label,group])=>
                <div key={label} className="rounded border p-2"><h4 className="font-bold">{label} linked: {group.count}</h4>
                  <ul className="max-h-40 overflow-auto text-sm">{group.names.map((name,i)=><li key={i}>{name || 'Unnamed record'}</li>)}</ul>
                  {group.count>group.names.length&&<p className="text-xs">And {group.count-group.names.length} more</p>}
                </div>)}
            </div>
            <button type="button" disabled={categoryBusy} onClick={()=>void confirmCategory()} className="mr-2 rounded bg-blue-800 px-4 py-2 font-bold text-white disabled:opacity-50">
              {categoryReview.active?'Deactivate category':'Activate category'}
            </button>
          </>}
          {categoryReviewError&&<button type="button" disabled={categoryBusy} onClick={()=>void reviewCategory(categoryReview)} className="mr-2 rounded border px-3 py-2">Reload preview</button>}
          <button type="button" autoFocus disabled={categoryBusy} onClick={()=>setCategoryReview(null)} className="rounded border px-3 py-2">Cancel</button>
        </section>
      </dialog>}
      <div className="flex-1 bg-white rounded-xl border border-neutral-200 overflow-hidden shadow-enterprise flex flex-col relative">
        {/* Bulk Action Bar */}
        <AnimatePresence>
          {!isMainCategory && selectedIds.length > 0 && (
            <motion.div
              initial={{ y: -50, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: -50, opacity: 0 }}
              className="absolute top-0 left-0 right-0 z-20 bg-slate-900 text-white px-6 py-3 flex items-center justify-between shadow-2xl"
            >
              <div className="flex items-center gap-4">
                <span className="text-xs font-black uppercase tracking-widest bg-blue-600 px-3 py-1 rounded-full">{selectedIds.length} Selected</span>
                <button onClick={() => setSelectedIds([])} className="text-[10px] font-bold text-slate-400 hover:text-white uppercase tracking-widest">Clear Selection</button>
              </div>
              <div className="flex items-center gap-3">
                {canBulkChange && <><button disabled={isSubmitting} onClick={() => handleBulkStatus(true)} className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 px-4 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all">
                  <RefreshCw size={14} /> Activate
                </button>
                <button disabled={isSubmitting} onClick={() => handleBulkStatus(false)} className="flex items-center gap-2 bg-amber-600 hover:bg-amber-700 px-4 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all">
                  <X size={14} /> Inactivate
                </button>
                </>}
                <button disabled={isSubmitting} onClick={handleBulkDelete} className="flex items-center gap-2 bg-red-600 hover:bg-red-700 px-4 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all">
                  <Trash2 size={14} /> Bulk Delete
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="w-full overflow-x-auto">
          <table className="w-full text-left border-collapse sticky-header">
            <thead className="sticky top-0 z-10 bg-white">
              <tr className="bg-neutral-50 border-b border-neutral-200">
                <th className="px-4 py-4 w-12 text-center">
                  {!isMainCategory&&<input
                    type="checkbox"
                    checked={selectedIds.length === paginatedData.length && paginatedData.length > 0}
                    onChange={toggleSelectAll}
                    className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />}
                </th>
                <th className="px-4 py-4 text-[9px] font-black text-neutral-500 uppercase tracking-widest w-16">SNo.</th>
                {tableFields.map((f, i) => (
                  <th
                    key={`${f.name}-${f.type}`}
                    className={cn(
                      "px-4 py-4 text-[9px] font-black text-neutral-500 uppercase tracking-widest",
                      i > 1 && "hidden md:table-cell"
                    )}
                  >
                    {f.label}
                  </th>
                ))}
                <th className="px-4 py-4 text-[9px] font-black text-neutral-500 uppercase tracking-widest text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 table-striped">
              {loading ? (
                [1,2,3,4,5].map(i => (
                  <tr key={i} className="animate-pulse">
                    <td className="px-4 py-4 w-12"><div className="h-4 bg-slate-100 rounded w-4 mx-auto" /></td>
                    <td className="px-4 py-4 w-16"><div className="h-4 bg-slate-100 rounded w-8" /></td>
                    {tableFields.map((_, idx) => (
                      <td key={idx} className={cn("px-4 py-4", idx > 1 && "hidden md:table-cell")}>
                        <div className="h-4 bg-slate-50 rounded w-full" />
                      </td>
                    ))}
                    <td className="px-4 py-4"><div className="h-8 bg-slate-50 rounded w-20 ml-auto" /></td>
                  </tr>
                ))
              ) : paginatedData.length > 0 ? paginatedData.map((item, index) => (
                <tr
                  key={item.id}
                  className={cn(
                    "odd:bg-white even:bg-slate-100 hover:bg-primary-50 transition-colors group",
                    selectedIds.includes(item.id) && "bg-blue-50/50"
                  )}
                >
                  <td className="px-4 py-3 text-center">
                    {!isMainCategory&&<input
                      type="checkbox"
                      checked={selectedIds.includes(item.id)}
                      onChange={() => toggleSelect(item.id)}
                      className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                    />}
                  </td>
                  <td className="px-4 py-3 text-[10px] font-black text-neutral-400">
                    {(currentPage - 1) * rowsPerPage + index + 1}
                  </td>
                  {tableFields.map((f, i) => (
                    <td
                      key={`${f.name}-${f.type}`}
                      className={cn(
                        "px-4 py-3",
                        i > 1 && "hidden md:table-cell"
                      )}
                    >
                      {f.type === 'image' ? (
                        <div 
                          className="w-10 h-10 rounded-lg overflow-hidden border border-neutral-200 bg-gradient-to-br from-primary-50 to-primary-100 flex items-center justify-center text-primary-300"
                          style={{
                            backgroundImage: getImageUrl(item[f.name]) ? `url(${getImageUrl(item[f.name])})` : 'none',
                            backgroundSize: 'cover',
                            backgroundPosition: 'center'
                          }}
                        >
                          {(() => {
                            // Check if we have an image
                            if (getImageUrl(item[f.name])) {
                              // We'll use the background image, and show nothing else
                              return null;
                            }
                            // Otherwise, show placeholder text
                            return <ImageIcon size={14} />;
                          })()}
                        </div>
                      ) : f.type === 'boolean' ? (
                        <span className={cn(
                          "text-[8px] font-black uppercase tracking-widest px-2.5 py-1 rounded-full",
                          (isMainCategory && f.name==='is_active' ? item[f.name]!==false : item[f.name]) ? "bg-success-50 text-success-700 border border-success-100" : "bg-error-50 text-error-700 border border-error-100"
                        )}>
                          {(isMainCategory && f.name==='is_active' ? item[f.name]!==false : item[f.name]) ? 'Active' : 'Inactive'}
                        </span>
                      ) : isBannerMaster && f.name === 'link_id' && item.link_type === 'discount' ? (
                        <span className="text-[10px] font-bold text-neutral-700">
                          {(() => {
                            const rule = decodeBannerDiscount(item.action_value || item.link_id);
                            return rule ? `${rule.percent}%${rule.mode === 'minimum' ? '+' : ''} off` : 'Invalid discount';
                          })()}
                        </span>
                      ) : isBannerMaster && f.name === 'link_id' && item.link_type === 'brand' ? (
                        <span className="text-[10px] font-bold text-neutral-700">
                          {relatedData.brands?.find(brand => String(brand.id) === String(item.link_id))?.name || item.link_id}
                        </span>
                      ) : isBannerMaster && f.name === 'link_id' && item.link_type === 'category' ? (
                        <span className="text-[10px] font-bold text-neutral-700">
                          {relatedData.categories?.find(category => String(category.id) === String(item.link_id))?.name || item.link_id}
                        </span>
                      ) : f.type === 'product-multi-search' ? (
                        <span className="text-[10px] font-bold text-neutral-700">
                          {parseLinkedProductIds(item[f.name]).map((id) => getProductDisplayName((relatedData.products || []).find((product) => String(product.id) === String(id))) || id).join(', ') || '-'}
                        </span>
                      ) : f.type === 'product-search' ? (
                        <span className="text-[10px] font-bold text-neutral-700">
                          {relatedData.products?.find(p => p.id === item[f.name])?.name || item[f.name]}
                        </span>
                      ) : f.type === 'category-search' || f.name === 'category_id' ? (
                        <span className="text-[10px] font-bold text-neutral-700">
                          {relatedData.categories?.find(c => c.id === item[f.name])?.name || item[f.name]}
                        </span>
                      ) : (
                        <span className="text-[10px] font-bold text-neutral-700">{item[f.name]}</span>
                      )}
                    </td>
                  ))}
                  <td className="px-4 py-3 text-right">
                    <div className="flex items-center justify-end gap-1">
                      <button 
                        onClick={() => {
                          setEditingItem(item);
                          const linkType = item.link_type || item.action_type || 'none';
                          const linkedValue = item.link_id ?? item.action_value ?? item.linked_product_id ?? '';
                          const productIds = parseLinkedProductIds(linkedValue || item.linked_product_id);
                          const normalizedLinkId = linkType === 'product'
                            ? JSON.stringify(productIds)
                            : String(productIds[0] || '');
                          const discountRule = linkType === 'discount' ? decodeBannerDiscount(item.action_value || item.link_id) : null;
                          const editedFormData = {
                            ...item,
                            discount_mode: discountRule?.mode || 'minimum',
                            discount_percent_input: discountRule ? String(discountRule.percent) : '',
                            link_type: linkType,
                            link_id: normalizedLinkId,
                            link_url: item.link_url || (linkType === 'url' ? item.action_value : '')
                          };
                          fields.filter((field) => field.type === 'date').forEach((field) => {
                            editedFormData[field.name] = toDateInputValue(item[field.name]);
                          });
                          setFormData(editedFormData);
                          setSelectedProductIds(linkType === 'product' ? productIds : []);
                          setMultiProductSearchTerm('');
                          setCategorySearchTerm('');
                          setShowForm(true);
                        }}
                        className="p-2 text-primary-600 hover:bg-primary-50 rounded-lg transition-all border border-transparent hover:border-primary-100 shadow-sm hover:shadow-md"
                        title="Edit"
                      >
                        <Edit2 size={14} />
                      </button>
                      {isMainCategory ? (canChangeCategory && <button type="button" disabled={categoryBusy} onClick={()=>void reviewCategory(item)}
                        className="rounded border px-2 py-1 text-xs font-bold text-blue-800 disabled:opacity-50">
                        {item.is_active===false?'Activate':'Deactivate'}
                      </button>) : (masterStatusField(item) && <button type="button" disabled={isSubmitting}
                        onClick={async()=>{
                          const activating=!item[masterStatusField(item)];
                          if(!activating&&!canDeactivateAdminUsers([item.id]))return;
                          setIsSubmitting(true);
                          try {
                            if(!await updateMasterStatus(item,activating)) {
                              toast.error('Status change was not confirmed.');return;
                            }
                            toast.success(activating?'Record activated':'Record deactivated');
                            await fetchInitialData(true,true);
                          }finally{setIsSubmitting(false);}
                        }}
                        className="rounded border px-2 py-1 text-xs font-bold text-amber-800 disabled:opacity-50"
                        title={item[masterStatusField(item)]?'Deactivate':'Activate'}
                      >{item[masterStatusField(item)]?'Deactivate':'Activate'}</button>)}
                      {!isMainCategory && <button
                        onClick={async () => {
                          console.log('[MasterListView Delete] Button clicked! item:', item, 'table:', table);
                          // Confirmation for all master tables
                          let confirmMessage = "क्या आप वाकई इस entry को DELETE करना चाहते हैं?";
                          if (table === DB_SCHEMA.PRODUCTS.table) {
                            confirmMessage = "क्या आप वाकई SURE हैं? ये इस Item Master entry को DELETE कर देगा!";
                          } else if (SOFT_DELETE_TABLES.has(table)) {
                            confirmMessage = `क्या आप वाकई SURE हैं? ये इस ${title} को hide कर देगा!`;
                          }
                          
                          if (!window.confirm(confirmMessage)) return;
                          if (isAdminUserMaster && !canDeactivateAdminUsers([item.id])) return;
                          
                          const res = await deleteMasterRecord(table, item.id);

                          if (res.success) {
                            const deletedLabel = table === DB_SCHEMA.DEPARTMENTS.table
                                ? 'Department'
                                : table === DB_SCHEMA.ACCOUNTS.table
                                  ? 'Account'
                                  : title.slice(0, -1);
                            toast.success(SOFT_DELETE_TABLES.has(table)
                              ? `${deletedLabel} hidden`
                              : `${deletedLabel} permanently deleted`);
                            await fetchInitialData(true, true);
                          } else {
                            if (res.error && res.error.startsWith('409_CONFLICT:')) {
                              alert(`⚠️ DELETE नहीं हो पाया!\n\n${res.error.replace('409_CONFLICT:', '')}`);
                            } else {
                              toast.error(`Delete Failed: ${res.error}`);
                            }
                          }
                        }}
                        className="p-2 text-red-500 hover:bg-red-50 rounded-lg transition-all border border-transparent hover:border-red-100 shadow-sm hover:shadow-md"
                        title="Delete"
                      >
                        <Trash2 size={14} />
                      </button>}
                    </div>
                  </td>
                </tr>
              )) : (
                <tr>
                  <td colSpan={tableFields.length + 3} className="px-4 py-20 text-center">
                    <motion.div
                      initial={{ opacity: 0, scale: 0.9 }}
                      animate={{ opacity: 1, scale: 1 }}
                      className="flex flex-col items-center gap-4"
                    >
                      <div className="w-20 h-20 bg-slate-50 rounded-full flex items-center justify-center border border-slate-100 shadow-inner">
                        <Database size={40} className="text-slate-200" />
                      </div>
                      <div>
                        <p className="text-sm font-black text-slate-800 uppercase tracking-widest">No {title} Found</p>
                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mt-1">Get started by creating your first entry</p>
                      </div>
                      <button
                        onClick={() => { setEditingItem(null); setFormData({}); setShowForm(true); }}
                        className="mt-2 bg-blue-600 text-white px-6 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest shadow-lg shadow-blue-200 hover:translate-y-[-2px] transition-all"
                      >
                        Create Now
                      </button>
                    </motion.div>
                  </td>
                </tr>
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


      <AnimatePresence>
        {showForm && (
          <div className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md">
            <motion.div 
              initial={{ scale: 0.95, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 20 }}
              className="bg-white rounded-[26px] shadow-2xl w-full max-w-[440px] sm:max-w-[480px] max-h-[90vh] overflow-hidden border border-slate-200"
            >
              <div className="p-5 sm:p-6 border-b border-neutral-100 flex items-center justify-between bg-neutral-50/50">
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-primary-600 rounded-lg text-white">
                    <Plus size={18} />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-neutral-900 uppercase tracking-widest">
                      {title} [ {editingItem ? 'MODIFY' : 'NEW'} ]
                    </h3>
                    <p className="text-[8px] font-black text-neutral-400 uppercase tracking-widest mt-0.5">Enter details below to {editingItem ? 'update' : 'create'} record</p>
                  </div>
                </div>
                <button onClick={() => setShowForm(false)} className="p-2 hover:bg-white rounded-xl transition-all border border-transparent hover:border-neutral-200 hover:shadow-sm">
                  <X size={20} className="text-neutral-400" />
                </button>
              </div>

              <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-5 max-h-[calc(90vh-120px)] overflow-y-auto">
                <div className="grid grid-cols-1 gap-4 sm:gap-5">
                  {fields.filter(f => (!f.condition || f.condition(formData)) && !(isMainCategory && editingItem && f.name==='is_active')).map(f => (
                    <div key={`${f.name}-${f.type}`} className="space-y-1.5">
                      <div className="flex items-center justify-between px-1">
                        <label className="text-[9px] font-black text-neutral-500 uppercase tracking-widest">{f.label}</label>
                        {f.required && <span className="text-[8px] font-black text-error-500 uppercase tracking-widest">Required</span>}
                      </div>
                      
                      {f.type === 'banner-discount' ? (
                        <div className="space-y-2">
                          <div className="flex flex-wrap gap-2">
                            <input aria-label="Discount %" type="text" inputMode="decimal" autoComplete="off"
                              className="min-w-24 flex-1 rounded-xl border p-2 text-xs"
                              placeholder="e.g. 33 or 47.5" value={formData.discount_percent_input || ''}
                              onChange={e => setFormData({ ...formData, discount_percent_input: e.target.value })} required />
                            <select aria-label="Discount match" className="rounded-xl border p-2 text-xs"
                              value={formData.discount_mode || 'minimum'}
                              onChange={e => setFormData({ ...formData, discount_mode: e.target.value })}>
                              <option value="minimum">At least this %</option>
                              <option value="exact">Exact %</option>
                            </select>
                          </div>
                          <p className="text-xs text-slate-600">Choose App Banner as placement. Use a separate banner so website links stay unchanged. Requires an updated Android app.</p>
                          {(() => {
                            const rule = parseBannerDiscount(formData.discount_mode || 'minimum', formData.discount_percent_input);
                            return rule && !loading && Array.isArray(relatedData.products)
                              ? <p role="status" className="text-xs font-semibold text-blue-800">
                                  {countBannerDiscountMatches(relatedData.products, rule)} matching in-stock products in the loaded catalog
                                </p>
                              : null;
                          })()}
                        </div>
                      ) : f.type === 'image' ? (
                        <div className="flex items-center gap-4 bg-neutral-50 p-3 rounded-xl border-2 border-dashed border-neutral-200 hover:border-primary-400 transition-colors group relative overflow-hidden">
                          <input 
                            type="file" 
                            onChange={(e) => setFormData({ ...formData, [`${f.name}_file`]: e.target.files[0] })}
                            className="absolute inset-0 opacity-0 cursor-pointer z-10"
                          />
                          <div className="w-16 h-16 rounded-lg bg-white border border-neutral-200 overflow-hidden shadow-sm flex-shrink-0">
                            {(formData[`${f.name}_file`] || formData[f.name]) ? (
                              <img 
                                src={formData[`${f.name}_file`] ? URL.createObjectURL(formData[`${f.name}_file`]) : formData[f.name]} 
                                alt="Preview" 
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center text-neutral-300 bg-neutral-50">
                                <ImageIcon size={24} />
                              </div>
                            )}
                          </div>
                          <div className="flex-1">
                            <p className="text-[10px] font-black text-neutral-700 uppercase tracking-widest">
                              {formData[`${f.name}_file`]?.name || 'Choose Image File'}
                            </p>
                            <p className="text-[8px] font-black text-neutral-400 uppercase tracking-widest mt-0.5">Click or drag to upload</p>
                          </div>
                          {(formData[`${f.name}_file`] || formData[f.name]) && (
                            <button 
                              type="button"
                              onClick={() => {
                                setFormData({ ...formData, [f.name]: null, [`${f.name}_file`]: null });
                                setSelectedProductIds([]);
                                setMultiProductSearchTerm('');
                              }}
                              className="absolute top-2 right-2 p-1.5 bg-error-500 text-white rounded-lg shadow-lg z-20 hover:scale-110 transition-transform"
                            >
                              <Trash2 size={12} />
                            </button>
                          )}
                        </div>
                      ) : f.type === 'product-multi-search' ? renderMultiProductPicker() : f.type === 'product-search' ? (
                        <div className="relative">
                          <input 
                            type="text"
                            placeholder={`Search product to link...`}
                            value={
                                formData[f.name]
                                ? (relatedData.products?.find(p => String(p.id) === String(formData[f.name]))?.name || productSearchTerm)
                                : productSearchTerm
                            }
                            onChange={(e) => {
                              setProductSearchTerm(e.target.value);
                              setShowProductDropdown(true);
                            }}
                            onFocus={() => setShowProductDropdown(true)}
                            onBlur={() => setTimeout(() => setShowProductDropdown(false), 200)}
                            className="w-full bg-white border-2 border-neutral-100 rounded-xl px-4 py-2.5 text-[11px] font-black focus:border-primary-500 focus:ring-4 focus:ring-primary-50 transition-all text-neutral-900 shadow-sm placeholder-neutral-300 outline-none"
                            required={f.required}
                          />
                          <AnimatePresence>
                            {showProductDropdown && (
                              <motion.div 
                                initial={{ opacity: 0, y: -10 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: -10 }}
                                className="absolute top-full left-0 right-0 mt-2 bg-white border border-slate-200 rounded-xl shadow-2xl z-50 max-h-64 overflow-y-auto"
                              >
                                {(relatedData.products || [])
                                  .filter(p => (p.name || '').toLowerCase().includes(productSearchTerm.toLowerCase()))
                                  .map(product => (
                                    <button
                                      key={product.id}
                                      type="button"
                                      onClick={() => {
                                        setFormData({ ...formData, [f.name]: product.id });
                                        setProductSearchTerm(product.name);
                                        setShowProductDropdown(false);
                                      }}
                                      className="w-full px-4 py-3 text-left text-[11px] font-bold text-slate-700 hover:bg-blue-50 transition-colors border-b border-slate-100 last:border-0"
                                    >
                                      {product.name}
                                    </button>
                                  ))
                                }
                                {(relatedData.products || []).filter(p => p.name?.toLowerCase().includes(productSearchTerm.toLowerCase())).length === 0 && (
                                  <div className="px-4 py-4 text-[11px] font-bold text-slate-400 text-center">
                                    No products found
                                  </div>
                                )}
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </div>
                      ) : f.type === 'category-search' ? (
                        <div className="relative">
                          <input 
                            type="text"
                            placeholder={`Search category to link...`}
                            value={
                                formData[f.name]
                                ? (relatedData.categories?.find(c => String(c.id) === String(formData[f.name]))?.name || categorySearchTerm)
                                : categorySearchTerm
                            }
                            onChange={(e) => {
                              setCategorySearchTerm(e.target.value);
                              setFormData({ ...formData, [f.name]: '' });
                              setShowCategoryDropdown(true);
                            }}
                            onFocus={() => setShowCategoryDropdown(true)}
                            onBlur={() => setTimeout(() => setShowCategoryDropdown(false), 200)}
                            className="w-full bg-white border-2 border-slate-100 rounded-xl px-4 py-2.5 text-[11px] font-black focus:border-blue-500 focus:ring-4 focus:ring-blue-50 transition-all text-slate-900 shadow-sm placeholder-slate-300"
                            required={f.required}
                          />
                          <AnimatePresence>
                            {showCategoryDropdown && (
                              <motion.div 
                                initial={{ opacity: 0, y: -10 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: -10 }}
                                className="absolute top-full left-0 right-0 mt-2 bg-white border border-slate-200 rounded-xl shadow-2xl z-50 max-h-64 overflow-y-auto"
                              >
                                {(relatedData.categories || [])
                                  .filter(c => (c.name || '').toLowerCase().includes(categorySearchTerm.toLowerCase()))
                                  .map(category => (
                                    <button
                                      key={category.id}
                                      type="button"
                                      onClick={() => {
                                        setFormData({ ...formData, [f.name]: category.id });
                                        setCategorySearchTerm(category.name);
                                        setShowCategoryDropdown(false);
                                      }}
                                      className="w-full px-4 py-3 text-left text-[11px] font-bold text-slate-700 hover:bg-blue-50 transition-colors border-b border-slate-100 last:border-0"
                                    >
                                      {category.name}
                                    </button>
                                  ))
                                }
                                {(relatedData.categories || []).filter(c => c.name?.toLowerCase().includes(categorySearchTerm.toLowerCase())).length === 0 && (
                                  <div className="px-4 py-4 text-[11px] font-bold text-slate-400 text-center">
                                    No categories found
                                  </div>
                                )}
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </div>
                      ) : f.type === 'select' ? (
                        <select 
                          value={formData[f.name] || ''}
                          onChange={(e) => {
                            const value = e.target.value;
                            if (isBannerMaster && f.name === 'link_type') {
                              setFormData({
                                ...formData,
                                link_type: value,
                                link_id: '',
                                link_url: '',
                                linked_product_id: null,
                                action_value: null,
                                discount_mode: 'minimum',
                                discount_percent_input: ''
                              });
                              setSelectedProductIds([]);
                              setMultiProductSearchTerm('');
                              setCategorySearchTerm('');
                            } else {
                              setFormData({ ...formData, [f.name]: value });
                            }
                          }}
                          className="w-full bg-white border-2 border-slate-100 rounded-xl px-4 py-2.5 text-[11px] font-black focus:border-blue-500 focus:ring-4 focus:ring-blue-50 transition-all text-slate-900 appearance-none shadow-sm"
                          required={f.required}
                        >
                          <option value="">Select {f.label}</option>
                          {f.options.map(opt => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                        </select>
                      ) : f.type === 'boolean' ? (
                        <div className="flex items-center gap-4 bg-slate-50 p-3 rounded-xl border border-slate-200">
                          <button
                            type="button"
                            onClick={() => setFormData({ ...formData, [f.name]: !formData[f.name] })}
                            className={cn(
                              "w-12 h-6 rounded-full transition-all relative shadow-inner",
                              formData[f.name] ? "bg-emerald-500" : "bg-slate-300"
                            )}
                          >
                            <div className={cn(
                              "absolute top-1 w-4 h-4 bg-white rounded-full transition-all shadow-md",
                              formData[f.name] ? "left-7" : "left-1"
                            )} />
                          </button>
                          <div>
                            <p className="text-[10px] font-black text-slate-800 uppercase tracking-widest">{formData[f.name] ? 'ACTIVE' : 'INACTIVE'}</p>
                            <p className="text-[8px] font-black text-slate-400 uppercase tracking-widest">Visibility Status</p>
                          </div>
                        </div>
                      ) : (
                        <input 
                          type={f.type || 'text'}
                          placeholder={`Enter ${f.label.toLowerCase()}...`}
                          value={formData[f.name] || ''}
                          onChange={(e) => setFormData({ ...formData, [f.name]: e.target.value })}
                          className="w-full bg-white border-2 border-slate-100 rounded-xl px-4 py-2.5 text-[11px] font-black focus:border-blue-500 focus:ring-4 focus:ring-blue-50 transition-all text-slate-900 shadow-sm placeholder-slate-300"
                          required={f.required}
                        />
                      )}
                    </div>
                  ))}
                </div>

                <div className="flex gap-3 pt-2">
                  <button 
                    type="button" 
                    onClick={() => setShowForm(false)}
                    className="flex-1 bg-neutral-100 text-neutral-500 font-black py-3.5 rounded-xl uppercase tracking-widest text-[10px] hover:bg-neutral-200 transition-all shadow-sm"
                  >
                    Discard
                  </button>
                  <button 
                    type="submit" 
                    disabled={isSubmitting}
                    className="flex-1 bg-primary-600 text-white font-black py-3.5 rounded-xl uppercase tracking-widest text-[10px] shadow-lg shadow-primary-600/20 hover:translate-y-[-2px] active:translate-y-[0px] transition-all flex items-center justify-center gap-2 hover:bg-primary-700"
                  >
                    {isSubmitting ? <RefreshCw className="animate-spin" size={16} /> : <Save size={16} />}
                    {editingItem ? 'Update Record' : 'Confirm Entry'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

    </div>
  );
}
