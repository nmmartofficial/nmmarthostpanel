import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Camera,
  Check,
  ClipboardList,
  Minus,
  Plus,
  Printer,
  Search,
  Settings,
  Tag,
  Trash2,
  X,
  ArrowDown,
  ArrowRight,
  ArrowUp
} from 'lucide-react';
import { Scanner } from '@yudiel/react-qr-scanner';
import QRCode from 'qrcode';
import { toast } from 'sonner';
import { DB_SCHEMA } from '../../dbSchema';
import { supabase } from '../../supabase';
import MRPStripDesignSettings from './MRPStripDesignSettings';
import MRPStripPrintTag from './MRPStripPrintTag';
import {useMrpSharedQueue} from './useMrpSharedQueue.js';
import {appendImportedMrpItems,MAX_BARCODE_IMPORT_BYTES,parseMrpBarcodeList,resolveMrpBarcodes} from '../../utils/mrpBarcodeImport.js';
import {
  createPrintPages,
  createBlankDesignSettings,
  createDefaultDesignCollection,
  createDefaultDesignSettings,
  DEFAULT_DESIGN_ID,
  DEFAULT_PRINT_LAYOUT,
  formatPrintPrice,
  getPrintPageCount,
  getPrintLayoutInfo,
  getTotalTagCount,
  normalizeDesignCollection,
  PRINT_PAGE_MARGIN_MM,
  PRINT_LAYOUTS,
  normalizeDesignSettings,
  normalizePrintProduct,
  validatePrintProduct
} from '../../utils/mrpStripPrinter';

const ACTIVE_FALSE_VALUES = new Set(['false', 'inactive', 'no', 'n']);
const DESIGN_MANAGER_ROLES = new Set(['super_admin', 'admin', 'manager', 'inventory_head']);

const normalizeStoredCollection = (storedDesign) => {
  if (storedDesign?.schemaVersion === 2) return normalizeDesignCollection(storedDesign);
  if (!storedDesign) return createDefaultDesignCollection();
  const collection = createDefaultDesignCollection();
  const legacyDesign = normalizeDesignSettings(storedDesign);
  const legacyId = 'legacy-store-design';
  collection.designs.push({
    id: legacyId,
    name: 'Saved Store Design',
    builtIn: false,
    layoutId: DEFAULT_PRINT_LAYOUT,
    settings: legacyDesign
  });
  collection.activeDesignId = legacyId;
  collection.defaultDesignId = legacyId;
  return collection;
};

const createDesignId = () => (
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? `custom-${crypto.randomUUID()}`
    : `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
);

const getMrpQueueStorageKey = (currentUser) => {
  const { tenantId, companyCode } = getTenantScope(currentUser);
  return `nm_mrp_print_queue:${String(tenantId || 'unknown')}:${String(companyCode || 'unknown')}`;
};

const readPersistedMrpQueue = (currentUser) => {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(getMrpQueueStorageKey(currentUser));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    console.warn('[MRP Strip Printer] Could not restore print queue:', error);
    return [];
  }
};

const isProductActive = (product) => {
  if (product?.is_active === false || String(product?.is_active).toLowerCase() === 'false') return false;
  const status = product?.item_status ?? product?.itemstatus;
  return !ACTIVE_FALSE_VALUES.has(String(status ?? '').trim().toLowerCase());
};

const getProductName = (product) =>
  String(product?.name || product?.itname || product?.print_name || product?.itnameprint || '').trim();

const getTenantScope = (currentUser) => {
  if (currentUser?.tenant_id === null || currentUser?.tenant_id === undefined || !currentUser?.company_code) {
    throw new Error('Your account is missing its company/store context. Please sign in again or contact an administrator.');
  }
  return { tenantId: currentUser.tenant_id, companyCode: currentUser.company_code };
};

const fetchScopedProduct = async (currentUser, filterColumn, filterValue) => {
  const { tenantId, companyCode } = getTenantScope(currentUser);
  let request = supabase
    .from(DB_SCHEMA.PRODUCTS.table)
    .select('*')
    .eq('tenant_id', tenantId)
    .eq('company_code', companyCode)
    .eq(filterColumn, filterValue)
    .limit(2);
  const { data, error } = await request;
  if (error) throw error;
  if (!Array.isArray(data)) throw new Error('The product search returned an invalid response.');
  if (data.length === 0) return { product: null, ambiguous: false };
  if (data.length > 1) return { product: null, ambiguous: true };
  if (!isProductActive(data[0])) return { product: null, inactive: true };
  return { product: data[0], ambiguous: false };
};

export default function MRPStripPrinterView({ currentUser, products = [], isAllowed }) {
  const {queue,setQueue,revision,status:queueSync,message:queueSyncMessage}=useMrpSharedQueue(supabase,currentUser);
  const [localDraft,setLocalDraft]=useState(()=>readPersistedMrpQueue(currentUser));
  useEffect(()=>{setLocalDraft(readPersistedMrpQueue(currentUser));},[currentUser?.tenant_id,currentUser?.company_code,currentUser?.id]);
  const [barcode, setBarcode] = useState('');
  const [importText, setImportText] = useState('');
  const [importResult, setImportResult] = useState(null);
  const [importBusy, setImportBusy] = useState(false);
  const importRequest = useRef(0);
  const importLock = useRef(false);
  useEffect(() => {
    importLock.current=false;
    setImportBusy(false);
    setImportResult(null);
    return () => { importRequest.current++; };
  }, [currentUser?.tenant_id,currentUser?.company_code,currentUser?.id]);
  const [showCameraScanner, setShowCameraScanner] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [nameSearch, setNameSearch] = useState('');
  const [lookupState, setLookupState] = useState({ type: 'idle', message: '' });
  const [failedBarcode, setFailedBarcode] = useState('');
  const [editingItem, setEditingItem] = useState(null);
  const [editForm, setEditForm] = useState({ name: '', mrp: '', salePrice: '' });
  const [editError, setEditError] = useState('');
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isRefreshingProducts, setIsRefreshingProducts] = useState(false);
  const [productRefreshError, setProductRefreshError] = useState('');
  const [pendingBrowserPrint, setPendingBrowserPrint] = useState(false);
  const [printColorMode, setPrintColorMode] = useState('color');
  const [printLayout, setPrintLayout] = useState(DEFAULT_PRINT_LAYOUT);
  const [printOffsetXmm, setPrintOffsetXmm] = useState(0);
  const [printOffsetYmm, setPrintOffsetYmm] = useState(0);
  const [designDraft, setDesignDraft] = useState(createDefaultDesignSettings);
  const [savedDesign, setSavedDesign] = useState(createDefaultDesignSettings);
  const [designCollection, setDesignCollection] = useState(createDefaultDesignCollection);
  const [savedDesignCollection, setSavedDesignCollection] = useState(createDefaultDesignCollection);
  const [activeDesignId, setActiveDesignId] = useState(DEFAULT_DESIGN_ID);
  const [designName, setDesignName] = useState('Original 12-tag design');
  const [isCreatingDesign, setIsCreatingDesign] = useState(false);
  const [hasStoredDesign, setHasStoredDesign] = useState(false);
  const [designPreviewProductId, setDesignPreviewProductId] = useState('');
  const [isDesignReady, setIsDesignReady] = useState(false);
  const [designLoadError, setDesignLoadError] = useState('');
  const [designSaveError, setDesignSaveError] = useState('');
  const [designSaveStatus, setDesignSaveStatus] = useState('');
  const [isSavingDesign, setIsSavingDesign] = useState(false);
  const [isDesignPanelOpen, setIsDesignPanelOpen] = useState(false);
  const barcodeInputRef = useRef(null);
  const pendingBarcodesRef = useRef([]);
  const processingBarcodesRef = useRef(false);
  const lastSubmissionRef = useRef({ value: '', time: 0 });
  const nextQueueIdRef = useRef(1);
  const designLoadRequestRef = useRef(0);

  useEffect(() => {
    const maximum = queue.reduce((n,item)=>Math.max(n,Number(item.queueId)||0),0);
    nextQueueIdRef.current = Math.max(nextQueueIdRef.current,maximum+1);
  },[queue]);

  const canManageDesign = DESIGN_MANAGER_ROLES.has(String(currentUser?.role || '').toLowerCase())
    && Boolean(isAllowed?.('Products'));
  const activeDesign = designCollection.designs.find((design) => design.id === activeDesignId)
    || designCollection.designs[0];
  const isDesignDirty = isCreatingDesign
    || JSON.stringify(designDraft) !== JSON.stringify(savedDesign)
    || Boolean(activeDesign && designName.trim() !== activeDesign.name)
    || Boolean(activeDesign && printLayout !== activeDesign.layoutId)
    || JSON.stringify(designCollection) !== JSON.stringify(savedDesignCollection);
  const resetDesignDraft = () => {
    const original = savedDesignCollection.designs.find((design) => design.id === DEFAULT_DESIGN_ID);
    setDesignCollection(savedDesignCollection);
    setActiveDesignId(DEFAULT_DESIGN_ID);
    setPrintLayout(original?.layoutId || DEFAULT_PRINT_LAYOUT);
    setDesignName(original?.name || 'Original 12-tag design');
    setDesignDraft(original?.settings || createDefaultDesignSettings());
    setSavedDesign(original?.settings || createDefaultDesignSettings());
    setIsCreatingDesign(false);
    setDesignSaveError('');
    setDesignSaveStatus('');
  };
  const updateDesignDraft = (nextDesign) => {
    setDesignDraft(nextDesign);
    setDesignSaveError('');
    setDesignSaveStatus('');
  };
  const updatePrintLayout = (nextLayout) => {
    setPrintLayout(nextLayout);
    setDesignSaveError('');
    setDesignSaveStatus('');
  };
  const selectDesign = (designId) => {
    if (isDesignDirty && !window.confirm('Discard the current unsaved design changes?')) return;
    const nextDesign = savedDesignCollection.designs.find((design) => design.id === designId);
    if (!nextDesign) return;
    setDesignCollection(savedDesignCollection);
    setActiveDesignId(nextDesign.id);
    setPrintLayout(nextDesign.layoutId || DEFAULT_PRINT_LAYOUT);
    setDesignName(nextDesign.name);
    setDesignDraft(nextDesign.settings);
    setSavedDesign(nextDesign.settings);
    setIsCreatingDesign(false);
    setDesignSaveError('');
    setDesignSaveStatus('');
  };
  const createNewDesign = (useBlank = true) => {
    if (isDesignDirty && !window.confirm('Discard the current unsaved design changes?')) return;
    const source = useBlank ? createBlankDesignSettings() : (activeDesign?.settings || createDefaultDesignSettings());
    const sourceLayout = isDesignDirty
      ? (savedDesignCollection.designs.find((design) => design.id === activeDesignId)?.layoutId || DEFAULT_PRINT_LAYOUT)
      : printLayout;
    setDesignCollection(savedDesignCollection);
    setActiveDesignId('new-design-draft');
    setPrintLayout(sourceLayout);
    setDesignName('New Design');
    setDesignDraft(source);
    setSavedDesign(createDefaultDesignSettings());
    setIsCreatingDesign(true);
    setDesignSaveError('');
    setDesignSaveStatus('');
  };

  const loadStoreDesign = useCallback(async () => {
    const requestId = ++designLoadRequestRef.current;
    setIsDesignReady(false);
    setDesignLoadError('');
    setDesignSaveError('');
    setDesignSaveStatus('');
    setHasStoredDesign(false);
    setDesignCollection(createDefaultDesignCollection());
    setSavedDesignCollection(createDefaultDesignCollection());
    setPrintLayout(DEFAULT_PRINT_LAYOUT);
    setActiveDesignId(DEFAULT_DESIGN_ID);
    setDesignName('Original 12-tag design');
    setIsCreatingDesign(false);
    setSavedDesign(createDefaultDesignSettings());
    setDesignDraft(createDefaultDesignSettings());
    try {
      const { tenantId, companyCode } = getTenantScope(currentUser);
      const { data, error } = await supabase
        .from(DB_SCHEMA.MRP_STRIP_DESIGNS.table)
        .select('design')
        .eq('tenant_id', tenantId)
        .eq('company_code', companyCode)
        .maybeSingle();
      if (error) throw error;

      const nextCollection = normalizeStoredCollection(data?.design);
      const activeId = nextCollection.defaultDesignId || DEFAULT_DESIGN_ID;
      const nextDesign = nextCollection.designs.find((design) => design.id === activeId)
        || nextCollection.designs[0];
      if (requestId !== designLoadRequestRef.current) return;
      setDesignCollection(nextCollection);
      setSavedDesignCollection(nextCollection);
      setActiveDesignId(nextDesign.id);
      setPrintLayout(nextDesign.layoutId || DEFAULT_PRINT_LAYOUT);
      setDesignName(nextDesign.name);
      setSavedDesign(nextDesign.settings);
      setDesignDraft(nextDesign.settings);
      setHasStoredDesign(Boolean(data?.design));
      setIsDesignReady(true);
    } catch (error) {
      if (requestId !== designLoadRequestRef.current) return;
      console.error('[MRP Strip Printer] Store design could not be loaded:', error);
      setDesignLoadError(
        `The store design could not be loaded: ${error?.message || 'Check your connection.'} Apply the MRP Strip Design Settings migration, then retry.`
      );
    }
  }, [currentUser?.company_code, currentUser?.tenant_id]);

  useEffect(() => {
    void loadStoreDesign();
    return () => {
      designLoadRequestRef.current += 1;
    };
  }, [loadStoreDesign]);

  const persistDesignCollection = async (nextCollection, successMessage = 'Design saved for this store.') => {
    if (!canManageDesign || !isDesignReady || isSavingDesign) return false;
    setIsSavingDesign(true);
    setDesignSaveError('');
    setDesignSaveStatus('');
    try {
      const { tenantId, companyCode } = getTenantScope(currentUser);
      const design = normalizeDesignCollection(nextCollection);
      const { data, error } = await supabase
        .from(DB_SCHEMA.MRP_STRIP_DESIGNS.table)
        .upsert({
          tenant_id: String(tenantId),
          company_code: companyCode,
          design,
          updated_at: new Date().toISOString()
        }, { onConflict: 'tenant_id,company_code' })
        .select('design')
        .single();
      if (error) throw error;
      if (!data?.design) throw new Error('The database did not confirm the saved design collection.');

      const confirmedCollection = normalizeDesignCollection(data.design);
      const confirmedActive = confirmedCollection.designs.find((entry) => entry.id === confirmedCollection.activeDesignId)
        || confirmedCollection.designs[0];
      setDesignCollection(confirmedCollection);
      setSavedDesignCollection(confirmedCollection);
      setActiveDesignId(confirmedActive.id);
      setPrintLayout(confirmedActive.layoutId || DEFAULT_PRINT_LAYOUT);
      setDesignName(confirmedActive.name);
      setSavedDesign(confirmedActive.settings);
      setDesignDraft(confirmedActive.settings);
      setIsCreatingDesign(false);
      setHasStoredDesign(true);
      setDesignSaveStatus(successMessage);
      toast.success(successMessage);
      return true;
    } catch (error) {
      console.error('[MRP Strip Printer] Store design save failed:', error);
      setDesignSaveError(`Design changes were not saved: ${error?.message || 'Check your connection and permissions.'}`);
      return false;
    } finally {
      setIsSavingDesign(false);
    }
  };

  const saveStoreDesign = async () => {
    if (!canManageDesign || !isDesignReady || !isDesignDirty || isSavingDesign) return;
    const name = designName.trim();
    if (!name || name.length > 60) {
      setDesignSaveError('Enter a design name between 1 and 60 characters.');
      return;
    }
    const settings = normalizeDesignSettings(designDraft);
    const designs = [...designCollection.designs];
    let targetId = activeDesignId;
    const savedActiveDesign = savedDesignCollection.designs.find((design) => design.id === activeDesignId);
    const settingsChanged = JSON.stringify(settings) !== JSON.stringify(savedDesign);
    const nameChanged = Boolean(savedActiveDesign && name !== savedActiveDesign.name);
    const layoutChanged = Boolean(savedActiveDesign && printLayout !== savedActiveDesign.layoutId);
    const createsDesign = isCreatingDesign
      || Boolean(savedActiveDesign?.builtIn && (settingsChanged || nameChanged || layoutChanged));
    if (createsDesign) {
      targetId = createDesignId();
      designs.push({ id: targetId, name, builtIn: false, layoutId: printLayout, settings });
    } else {
      const index = designs.findIndex((design) => design.id === targetId);
      if (index < 0) {
        setDesignSaveError('The selected saved design is no longer available. Select it again and retry.');
        return;
      }
      designs[index] = { ...designs[index], name, layoutId: printLayout, settings };
    }
    await persistDesignCollection({
      ...designCollection,
      activeDesignId: targetId,
      defaultDesignId: createsDesign && designCollection.defaultDesignId === activeDesignId
        ? targetId
        : designCollection.defaultDesignId,
      designs
    });
  };

  const renameDesign = () => {
    if (!activeDesign || activeDesign.builtIn) return;
    const nextName = window.prompt('New design name', designName)?.trim();
    if (!nextName || nextName.length > 60 || nextName === designName) return;
    const designs = designCollection.designs.map((design) => (
      design.id === activeDesign.id ? { ...design, name: nextName } : design
    ));
    setDesignCollection({ ...designCollection, designs });
    setDesignName(nextName);
    setDesignSaveError('');
    setDesignSaveStatus('');
  };

  const duplicateDesign = () => {
    if (!activeDesign) return;
    const nextName = window.prompt('Name for the duplicate design', `${activeDesign.name} copy`)?.trim();
    if (!nextName || nextName.length > 60) return;
    setActiveDesignId('new-design-draft');
    setDesignName(nextName);
    setDesignDraft(normalizeDesignSettings(designDraft));
    setSavedDesign(createDefaultDesignSettings());
    setIsCreatingDesign(true);
    setDesignSaveError('');
    setDesignSaveStatus('');
  };

  const deleteDesign = async () => {
    const selectedDesign = savedDesignCollection.designs.find((design) => design.id === activeDesignId);
    if (!selectedDesign || selectedDesign.builtIn) return;
    const warning = isDesignDirty ? 'Discard unsaved changes and ' : '';
    if (!window.confirm(`${warning}delete "${selectedDesign.name}"? This only removes this saved design.`)) return;
    const designs = savedDesignCollection.designs.filter((design) => design.id !== selectedDesign.id);
    const fallbackId = selectedDesign.id === savedDesignCollection.defaultDesignId
      ? DEFAULT_DESIGN_ID
      : savedDesignCollection.defaultDesignId;
    await persistDesignCollection({
      ...savedDesignCollection,
      activeDesignId: fallbackId,
      defaultDesignId: fallbackId,
      designs
    }, 'Design deleted.');
  };

  const setDesignAsDefault = () => {
    if (isCreatingDesign || !activeDesign || activeDesign.id === designCollection.defaultDesignId) return;
    setDesignCollection({
      ...designCollection,
      activeDesignId: activeDesign.id,
      defaultDesignId: activeDesign.id
    });
    setDesignSaveError('');
    setDesignSaveStatus('');
  };

  const restoreOriginalDesign = () => {
    if (isDesignDirty && !window.confirm('Discard the current unsaved design changes and restore the original design?')) return;
    const original = savedDesignCollection.designs.find((design) => design.id === DEFAULT_DESIGN_ID);
    if (!original) return;
    setDesignCollection({
      ...savedDesignCollection,
      activeDesignId: DEFAULT_DESIGN_ID,
      defaultDesignId: DEFAULT_DESIGN_ID
    });
    setActiveDesignId(DEFAULT_DESIGN_ID);
    setPrintLayout(original.layoutId || DEFAULT_PRINT_LAYOUT);
    setDesignName(original.name);
    setSavedDesign(original.settings);
    setDesignDraft(original.settings);
    setIsCreatingDesign(false);
    setDesignSaveError('');
    setDesignSaveStatus('');
  };

  const addProductToQueue = useCallback(async (product) => {
    const normalized = normalizePrintProduct(product);
    if (normalized.productId === null || normalized.productId === undefined) {
      setLookupState({ type: 'error', message: 'This product has no usable product ID and cannot be queued.' });
      return;
    }

    setDesignPreviewProductId(String(normalized.productId));
    const saved=await setQueue((previous) => {
      const existing = previous.find((item) => String(item.productId) === String(normalized.productId));
      if (existing) {
        return previous.map((item) => item.queueId === existing.queueId
          ? {
              ...item,
              ...normalized,
              ...Object.fromEntries(Object.keys(item.manualOverrides || {}).map((field) => [field, item[field]])),
              quantity: item.quantity + 1
            }
          : item);
      }
      return [...previous, {
        ...normalized,
        queueId: nextQueueIdRef.current++,
        quantity: 1,
        manualOverrides: {},
        positionXmm: 0,
        positionYmm: 0
      }];
    });
    if(!saved){setLookupState({type:'error',message:'Shared queue save was not confirmed. Check the list and retry.'});return;}
    setLookupState({ type: 'success', message: `${normalized.name || 'Product'} added to the print queue.` });
    window.setTimeout(() => barcodeInputRef.current?.focus(), 0);
  }, [setQueue]);

  const importBarcodes = async (file = null) => {
    if(importLock.current) return;
    const run = ++importRequest.current;
    importLock.current = true;
    setImportBusy(true);
    setImportResult(null);
    try {
      if(file && (!/\.(csv|txt)$/i.test(file.name) || file.size>MAX_BARCODE_IMPORT_BYTES)){
        throw new Error('Choose a CSV or TXT file under 128 KB.');
      }
      const {tenantId,companyCode}=getTenantScope(currentUser);
      const parsed=parseMrpBarcodeList(file?await file.text():importText);
      const resolved=await resolveMrpBarcodes(parsed.barcodes,async batch=>{
        if(run!==importRequest.current)throw new Error('Barcode import cancelled.');
        const {data,error}=await supabase.from(DB_SCHEMA.PRODUCTS.table).select('*')
          .eq('tenant_id',tenantId).eq('company_code',companyCode).in('barcode',batch).limit(1000);
        if(error || !Array.isArray(data))throw new Error('Product lookup failed. No labels were added. Try again.');
        return data.filter(row=>String(row.tenant_id)===String(tenantId)&&row.company_code===companyCode);
      },isProductActive);
      if(run!==importRequest.current)return;
      const firstId=nextQueueIdRef.current;
      nextQueueIdRef.current+=resolved.products.length;
      if(resolved.products.length){
        const saved=await setQueue(previous=>appendImportedMrpItems(previous,resolved.products,firstId).queue.slice());
        if(run!==importRequest.current)return;
        if(!saved)throw Error('Shared queue save was not confirmed. Review the latest list and retry the import.');
        setDesignPreviewProductId(String(resolved.products[0].productId));
      }
      setImportResult({...resolved,invalid:parsed.invalid,duplicates:parsed.duplicates});
    } catch(error) {
      if(run===importRequest.current)setImportResult({error:error?.message||'Barcode import failed.'});
    } finally {
      if(run===importRequest.current){
        importLock.current=false;
        setImportBusy(false);
      }
    }
  };

  const processPendingBarcodes = useCallback(async () => {
    if (processingBarcodesRef.current) return;
    processingBarcodesRef.current = true;
    while (pendingBarcodesRef.current.length > 0) {
      const code = pendingBarcodesRef.current.shift();
      setLookupState({ type: 'loading', message: `Searching barcode ${code}…` });
      try {
        const result = await fetchScopedProduct(currentUser, 'barcode', code);
        if (result.ambiguous) {
          setLookupState({ type: 'error', message: `Barcode ${code} matches more than one product. Search by product name or contact an administrator.` });
          setFailedBarcode(code);
        } else if (result.inactive) {
          setLookupState({ type: 'error', message: `Barcode ${code} belongs to an inactive product and was not added.` });
          setFailedBarcode(code);
        } else if (!result.product) {
          setLookupState({ type: 'not-found', message: `No product was found for barcode ${code}. Check the barcode and retry.` });
          setFailedBarcode(code);
        } else {
          setFailedBarcode('');
          await addProductToQueue(result.product);
        }
      } catch (error) {
        console.error('[MRP Strip Printer] Barcode lookup failed:', error);
        setLookupState({ type: 'error', message: `Product lookup failed: ${error?.message || 'Check your connection and retry.'}` });
        setFailedBarcode(code);
      }
    }
    processingBarcodesRef.current = false;
    barcodeInputRef.current?.focus();
  }, [addProductToQueue, currentUser]);

  const submitBarcode = useCallback((value = barcode) => {
    const code = String(value || '').trim();
    if (!code) return;
    const now = Date.now();
    if (lastSubmissionRef.current.value === code && now - lastSubmissionRef.current.time < 600) return;
    lastSubmissionRef.current = { value: code, time: now };
    setBarcode('');
    pendingBarcodesRef.current.push(code);
    void processPendingBarcodes();
  }, [barcode, processPendingBarcodes]);

  const handleMobileCameraScan = useCallback((detectedCodes) => {
    const scannedBarcode = typeof detectedCodes === 'string'
      ? detectedCodes.trim()
      : String(detectedCodes?.[0]?.rawValue || '').trim();
    if (!scannedBarcode) return;
    setShowCameraScanner(false);
    submitBarcode(scannedBarcode);
  }, [submitBarcode]);

  const handleCameraError = useCallback((error) => {
    console.error('[MRP Strip Printer] Camera barcode scan failed:', error);
    setCameraError(error?.message || 'Allow camera access and try again. Camera scanning requires HTTPS or localhost.');
  }, []);

  const nameSearchResults = useMemo(() => {
    const query = nameSearch.trim().toLowerCase();
    if (query.length < 2) return [];
    return products
      .filter((product) => isProductActive(product) && getProductName(product).toLowerCase().includes(query))
      .slice(0, 8);
  }, [nameSearch, products]);

  const handleNameProductSelect = async (product) => {
    setNameSearch('');
    setLookupState({ type: 'loading', message: `Loading ${getProductName(product)}…` });
    try {
      const result = await fetchScopedProduct(currentUser, 'id', product.id);
      if (!result.product) {
        setLookupState({ type: 'not-found', message: result.inactive
          ? 'This product is inactive and was not added.'
          : 'This product is no longer available in the current store.' });
        return;
      }
      await addProductToQueue(result.product);
    } catch (error) {
      console.error('[MRP Strip Printer] Product selection failed:', error);
      setLookupState({ type: 'error', message: `Product lookup failed: ${error?.message || 'Check your connection and retry.'}` });
    }
  };

  const retryBarcode = () => {
    if (!failedBarcode) return;
    lastSubmissionRef.current = { value: '', time: 0 };
    submitBarcode(failedBarcode);
  };

  const openEditor = (item) => {
    setEditingItem(item);
    setEditForm({ name: item.name, mrp: item.mrp, salePrice: item.salePrice });
    setEditError('');
  };

  const saveJobEdit = (event) => {
    event.preventDefault();
    const fields = validatePrintProduct(editForm);
    if (!fields.name || !fields.mrp || !fields.salePrice) {
      setEditError('Enter a product name and valid positive MRP and sale price before saving.');
      return;
    }
    setQueue((previous) => previous.map((item) => item.queueId === editingItem.queueId
      ? {
          ...item,
          name: editForm.name.trim(),
          mrp: Number(editForm.mrp),
          salePrice: Number(editForm.salePrice),
          manualOverrides: { ...(item.manualOverrides || {}), name: true, mrp: true, salePrice: true }
        }
      : item));
    setEditingItem(null);
    setEditError('');
  };

  const updateQuantity = (queueId, value) => {
    const quantity = Number(value);
    if (!Number.isInteger(quantity) || quantity < 1) return;
    setQueue((previous) => previous.map((item) => item.queueId === queueId ? { ...item, quantity } : item));
  };

  const adjustQuantity = (item, delta) => {
    updateQuantity(item.queueId, Math.max(1, item.quantity + delta));
  };

  const totalTags = getTotalTagCount(queue);
  const layoutInfo = getPrintLayoutInfo(printLayout, designDraft.customGrid);
  const printPageSize = printLayout === 'custom' && designDraft.customGrid.pageSize === 'custom'
    ? `${layoutInfo.pageWidthMm}mm ${layoutInfo.pageHeightMm}mm`
    : `A4 ${layoutInfo.orientation}`;
  const totalPages = getPrintPageCount(queue, printLayout, designDraft.customGrid);
  const designPreviewProduct = queue.find(
    (item) => String(item.productId) === String(designPreviewProductId)
  ) || queue[0] || null;
  const isQueueComplete = queue.length > 0 && queue.every((item) => {
    const fields = validatePrintProduct(item);
    return fields.name && fields.mrp && fields.salePrice;
  });
  const canPreview = queueSync!=='saving' && queueSync!=='error' && isDesignReady && isQueueComplete && (printLayout !== 'custom' || layoutInfo.fits);
  const printPages = useMemo(
    () => createPrintPages(queue, printLayout, designDraft.customGrid),
    [queue, printLayout, designDraft.customGrid]
  );
  const layoutOptions = Object.values(PRINT_LAYOUTS).map((layout) => (
    layout.id === 'custom'
      ? { ...layout, label: getPrintLayoutInfo('custom', designDraft.customGrid).label }
      : layout
  ));

  const nudgeProductPosition = (queueId, axis, direction) => {
    setQueue((previous) => previous.map((item) => item.queueId === queueId
      ? {
          ...item,
          [axis]: Number(Math.max(-5, Math.min(5, (item[axis] || 0) + direction * 0.5)).toFixed(1))
        }
      : item));
  };

  const nudgePrintPosition = (axis, direction) => {
    const setter = axis === 'printOffsetXmm' ? setPrintOffsetXmm : setPrintOffsetYmm;
    setter((value) => Number(Math.max(-5, Math.min(5, value + direction * 0.5)).toFixed(1)));
  };

  const refreshQueuedProducts = async () => {
    if (isRefreshingProducts) return null;
    setProductRefreshError('');
    setIsRefreshingProducts(true);
    try {
      const customCellNeedsQr = printLayout === 'custom'
        && Object.entries(designDraft.customGrid.cellDesigns).some(([cellIndex, cellDesign]) => (
          Number(cellIndex) < designDraft.customGrid.rows * designDraft.customGrid.columns
          && cellDesign.templateId === 'nmMart'
          && cellDesign.visibility.qr
        ));
      const needsQr = (
        designDraft.templateId === 'nmMart' && designDraft.visibility.qr
      ) || customCellNeedsQr;
      const refreshedQueue = await Promise.all(queue.map(async (item) => {
        const result = await fetchScopedProduct(currentUser, 'id', item.productId);
        if (!result.product) {
          throw new Error(result.inactive
            ? `${item.name || 'A queued product'} is now inactive.`
            : `${item.name || 'A queued product'} is no longer available.`);
        }
        const latest = normalizePrintProduct(result.product);
        const qrDataUrl = needsQr
          && latest.barcode
          ? await QRCode.toDataURL(latest.barcode, { errorCorrectionLevel: 'M', margin: 0, width: 160 })
          : '';
        const manualOverrides = item.manualOverrides || {};
        return {
          ...item,
          ...latest,
          qrBarcode: latest.barcode,
          qrDataUrl,
          name: manualOverrides.name ? item.name : latest.name,
          mrp: manualOverrides.mrp ? item.mrp : latest.mrp,
          salePrice: manualOverrides.salePrice ? item.salePrice : latest.salePrice
        };
      }));
      const incomplete = refreshedQueue.find((item) => {
        const fields = validatePrintProduct(item);
        return !fields.name || !fields.mrp || !fields.salePrice;
      });
      const saved=await setQueue(previous=>previous===queue?refreshedQueue:previous);
      if(!saved){setProductRefreshError('Queue changed or could not be synchronized. No print was started.');return null;}
      if (incomplete) {
        setProductRefreshError(`${incomplete.name || 'A product'} is missing a name, MRP, or sale price after refresh. Edit it before printing.`);
        return null;
      }
      return refreshedQueue;
    } catch (error) {
      console.error('[MRP Strip Printer] Product refresh before printing failed:', error);
      setProductRefreshError(`Product data could not be refreshed: ${error?.message || 'Check your connection and retry.'}`);
      return null;
    } finally {
      setIsRefreshingProducts(false);
    }
  };

  const invokePrint = async () => {
    if (!canPreview || isRefreshingProducts || pendingBrowserPrint) return;
    if (!isPreviewing) {
      const refreshedQueue = await refreshQueuedProducts();
      if (refreshedQueue) setIsPreviewing(true);
      return;
    }
    await printUpdatedQueue();
  };

  const printUpdatedQueue = async (asPdf = false) => {
    if (!canPreview || isRefreshingProducts || pendingBrowserPrint) return;
    const refreshedQueue = await refreshQueuedProducts();
    if (!refreshedQueue) return;
    if (asPdf) toast.info('In the print dialog, choose “Save as PDF” to download this A4 layout.');
    setPendingBrowserPrint(true);
  };

  const downloadPdf = () => printUpdatedQueue(true);

  useEffect(() => {
    if (!pendingBrowserPrint) return;
    let cancelled = false;
    const printAfterImagesLoad = async () => {
      try {
        const qrImages = Array.from(document.querySelectorAll('.mrp-print-root .nm-tag-qr img'));
        await Promise.all(qrImages.map((image) => image.decode()));
        if (!cancelled) window.print();
      } catch (error) {
        console.error('[MRP Strip Printer] Print preview images could not be decoded:', error);
        setProductRefreshError('A QR code could not be prepared for printing. Return to the queue and retry.');
      } finally {
        if (!cancelled) setPendingBrowserPrint(false);
      }
    };
    void printAfterImagesLoad();
    return () => {
      cancelled = true;
    };
  }, [pendingBrowserPrint, queue]);

  return (
    <section className={`mrp-strip-printer${isPreviewing ? ' mrp-strip-printer--preview' : ''}${isDesignPanelOpen ? ' mrp-strip-printer--design-open' : ''}`}>
      {!isPreviewing ? (
        <>
          <div className="mrp-screen-header">
            <div className="flex items-start gap-3">
              <div className="rounded-xl bg-red-50 p-3 text-red-600"><Tag size={22} /></div>
              <div>
                <h1 className="text-xl font-black text-slate-900">MRP Strip Printer</h1>
                <p className="mt-1 text-sm text-slate-500">Scan a barcode or search a product, set tag quantities, then print A4 sheets.</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-3">
              <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600">
                Design
                <select
                  aria-label="Select price tag design"
                  value={activeDesignId}
                  onChange={(event) => selectDesign(event.target.value)}
                  disabled={!isDesignReady}
                  className="max-w-[200px] rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-bold text-slate-800"
                >
                  {isCreatingDesign && <option value={activeDesignId}>{designName} · Draft</option>}
                  {designCollection.designs.map((design) => (
                    <option key={design.id} value={design.id}>{design.name}</option>
                  ))}
                </select>
              </label>
              <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600">
                Layout (saved with design)
                <select
                  aria-label="Select A4 price tag layout"
                  value={printLayout}
                  onChange={(event) => updatePrintLayout(event.target.value)}
                  className="max-w-[220px] rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-bold text-slate-800"
                >
                  {layoutOptions.map((layout) => (
                    <option key={layout.id} value={layout.id}>{layout.label}</option>
                  ))}
                </select>
              </label>
              {printLayout === 'custom' && !layoutInfo.fits && (
                <p className="basis-full text-right text-xs font-bold text-red-700" role="alert">
                    Custom table is {layoutInfo.tableWidthMm.toFixed(1)} × {layoutInfo.tableHeightMm.toFixed(1)} mm; printable area is {layoutInfo.printableWidthMm} × {layoutInfo.printableHeightMm} mm. Reduce rows, columns, tag size, or gaps.
                </p>
              )}
              <button
                type="button"
                onClick={() => setIsDesignPanelOpen(true)}
                className="inline-flex items-center gap-2 rounded-lg border border-violet-200 bg-white px-4 py-2.5 text-xs font-black text-violet-700 hover:bg-violet-50"
              >
                <Settings size={15} /> DESIGN SETTINGS
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsDesignPanelOpen(true);
                  createNewDesign(true);
                }}
                disabled={!isDesignReady || !canManageDesign}
                className="inline-flex items-center gap-2 rounded-lg bg-violet-600 px-4 py-2.5 text-xs font-black text-white hover:bg-violet-700 disabled:opacity-50"
              >
                <Plus size={15} /> CREATE NEW DESIGN
              </button>
            </div>
          </div>

          {!isDesignReady && (
            <div className="mrp-lookup-message error" role="alert">
              <span>{designLoadError || 'Loading the saved design for this store…'}</span>
              {designLoadError && (
                <button type="button" onClick={() => void loadStoreDesign()} className="font-black underline">Retry</button>
              )}
            </div>
          )}

          <div className="mrp-search-panel">
            <form
              className="mrp-barcode-form"
              onSubmit={(event) => {
                event.preventDefault();
                submitBarcode();
              }}
            >
              <label className="block text-xs font-black uppercase tracking-wide text-slate-600" htmlFor="mrp-barcode-input">
                Barcode scanner / manual barcode
              </label>
              <div className="mrp-barcode-input-row mt-2">
                <input
                  ref={barcodeInputRef}
                  id="mrp-barcode-input"
                  value={barcode}
                  onChange={(event) => setBarcode(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      submitBarcode();
                    }
                  }}
                  className="min-w-0 flex-1 rounded-lg border border-slate-300 px-4 py-3 text-base font-bold text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                  placeholder="Scan barcode or type it and press Enter"
                  autoComplete="off"
                  spellCheck="false"
                  autoFocus
                />
                <button
                  type="button"
                  aria-label="Scan barcode with this device camera"
                  title="Scan with camera"
                  onClick={() => {
                    setCameraError('');
                    setShowCameraScanner(true);
                  }}
                  className="mrp-camera-trigger"
                >
                  <Camera size={17} />
                  <span>Camera</span>
                </button>
                <button type="submit" className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-3 text-sm font-black text-white hover:bg-blue-700">
                  <Search size={16} /> Search
                </button>
              </div>
              <p className="mt-2 text-xs text-slate-500">USB/Bluetooth scanners and device-camera barcode scanning are supported.</p>
            </form>

            <div className="mrp-name-search">
              <label className="block text-xs font-black uppercase tracking-wide text-slate-600" htmlFor="mrp-name-search">
                Product name search
              </label>
              <div className="relative mt-2">
                <input
                  id="mrp-name-search"
                  value={nameSearch}
                  onChange={(event) => setNameSearch(event.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                  placeholder="Search product name"
                  autoComplete="off"
                />
                {nameSearchResults.length > 0 && (
                  <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-64 overflow-auto rounded-lg border border-slate-200 bg-white shadow-xl">
                    {nameSearchResults.map((product) => (
                      <button
                        key={product.id}
                        type="button"
                        onClick={() => void handleNameProductSelect(product)}
                        className="flex w-full items-center justify-between border-b border-slate-100 px-4 py-3 text-left last:border-0 hover:bg-blue-50"
                      >
                        <span className="truncate pr-3 text-sm font-bold text-slate-800">{getProductName(product)}</span>
                        <span className="shrink-0 text-xs text-slate-500">{product.barcode || 'No barcode'}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {nameSearch.trim().length >= 2 && nameSearchResults.length === 0 && (
                <p className="mt-2 text-xs text-slate-500">No matching product in the loaded item list.</p>
              )}
            </div>
          </div>

          <section className="mb-3 rounded-xl border border-slate-200 bg-white p-3" aria-labelledby="mrp-import-heading">
            <h2 id="mrp-import-heading" className="text-sm font-black text-slate-900">Import Barcodes</h2>
            <p className="mt-1 text-xs text-slate-600">Upload a CSV with a Barcode column, or paste one barcode per line. Matching items use the current Item Master MRP and add one label per product. Existing queue quantities stay unchanged.</p>
            <div className="mt-2 flex flex-wrap items-end gap-2">
              <label className="flex-1 min-w-[14rem] text-xs font-bold text-slate-700">
                Barcode list
                <textarea aria-label="Barcode list" rows={3} maxLength={MAX_BARCODE_IMPORT_BYTES} value={importText} disabled={importBusy}
                  onChange={event=>setImportText(event.target.value)}
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm" />
              </label>
              <button type="button" onClick={()=>void importBarcodes()} disabled={importBusy||!importText.trim()}
                className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-black text-white disabled:opacity-50">
                {importBusy?'Looking up products…':'Import to print queue'}
              </button>
              <label className="max-w-full text-xs font-bold text-slate-700">Import CSV / TXT
                <input type="file" accept=".csv,.txt,text/csv,text/plain" disabled={importBusy}
                  aria-label="Import barcode CSV or text file" className="mt-1 block max-w-full text-xs"
                  onChange={event=>{const file=event.target.files?.[0];event.target.value='';if(file)void importBarcodes(file);}}/>
              </label>
            </div>
            {importResult?.error&&<p className="mt-2 text-sm text-red-700" role="alert">{importResult.error}</p>}
            {importResult&&!importResult.error&&<div className="mt-2 rounded-lg bg-slate-50 p-2 text-xs text-slate-800">
              <p role="status">{importResult.products.length} matched · {importResult.skipped.length+importResult.invalid.length} skipped · {importResult.duplicates} duplicate rows ignored. Nothing was printed.</p>
              {!!(importResult.skipped.length||importResult.invalid.length)&&<details className="mt-1"><summary>Show skipped rows</summary>
                <ul className="max-h-36 overflow-auto">{importResult.skipped.map(item=><li key={item.barcode}>{item.barcode}: {item.reason}</li>)}
                  {importResult.invalid.map(line=><li key={'line-'+line}>Line {line}: invalid barcode. Keep barcodes as text, not scientific notation.</li>)}</ul>
              </details>}
            </div>}
          </section>

          {lookupState.message && (
            <div
              role={lookupState.type === 'error' || lookupState.type === 'not-found' ? 'alert' : 'status'}
              className={`mrp-lookup-message ${lookupState.type}`}
            >
              <span>{lookupState.message}</span>
              {failedBarcode && lookupState.type !== 'loading' && (
                <button type="button" onClick={retryBarcode} className="font-black underline">Retry barcode lookup</button>
              )}
            </div>
          )}

          <div className="rounded-lg border border-slate-200 p-2 text-xs" role="status">
            <strong>Shared store print queue</strong>{' '}
            {queueSync==='ready'?'Synced across devices':queueSync==='saving'?'Saving…':queueSync==='loading'?'Connecting…':queueSyncMessage}
            {revision===0&&localDraft.length>0&&<button type="button" className="ml-3 font-bold underline"
              onClick={async()=>{
                const draft=localDraft;
                if(await setQueue(current=>current.length?current:draft,0)){
                  try { window.localStorage.removeItem(getMrpQueueStorageKey(currentUser)); } catch { /* Shared save is already confirmed. */ }
                  setLocalDraft([]);
                }
              }}>Move this device’s previous list to the shared queue</button>}
          </div>

          <div className="mrp-queue-panel">
            <div className="mrp-queue-heading">
              <div className="flex items-center gap-2">
                <ClipboardList size={18} className="text-blue-600" />
                <h2 className="text-base font-black text-slate-900">Print queue</h2>
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-black text-slate-600">{queue.length} products</span>
              </div>
              <div className="flex items-center gap-4">
                <div className="text-right">
                  <div className="text-xs font-bold uppercase text-slate-500">Total tags</div>
                  <div className="text-lg font-black text-slate-900">{totalTags}</div>
                </div>
                <div className="text-right">
                  <div className="text-xs font-bold uppercase text-slate-500">A4 pages</div>
                  <div className="text-lg font-black text-slate-900">{totalPages}</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (queue.length && window.confirm('Clear this store’s print queue on all devices?')) setQueue([]);
                  }}
                  disabled={queue.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-2 text-xs font-black text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Trash2 size={14} /> Clear queue
                </button>
              </div>
            </div>

            {queue.length === 0 ? (
              <div className="mrp-queue-empty text-center">
                <Printer size={30} className="mx-auto text-slate-300" />
                <p className="mt-3 text-sm font-bold text-slate-500">Scan a barcode to add the first product.</p>
              </div>
            ) : (
              <div className="mrp-queue-grid">
                {queue.map((item) => {
                  const fields = validatePrintProduct(item);
                  return (
                    <article key={item.queueId} className="mrp-queue-card">
                      <div className="mrp-queue-card-heading">
                        <div className="mrp-queue-product-details">
                          <div className="mrp-queue-product-name" title={item.name || 'Name missing'}>{item.name || 'Name missing'}</div>
                          <div className="mrp-queue-barcode">{item.barcode || 'No barcode'}</div>
                          {item.packSize && <div className="text-[11px] text-slate-500">{item.packSize}</div>}
                        </div>
                        <div className="mrp-queue-actions">
                          <button type="button" onClick={() => openEditor(item)} className="mrp-queue-edit-button">
                            Edit
                          </button>
                          <button type="button" aria-label={`Remove ${item.name}`} onClick={() => setQueue((previous) => previous.filter((entry) => entry.queueId !== item.queueId))} className="mrp-queue-remove-button">
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </div>

                      <div className="mrp-queue-prices">
                        <div className="mrp-queue-price">
                          <span>MRP</span>
                          <strong>{fields.mrp ? `₹${formatPrintPrice(item.mrp)}` : 'Missing'}</strong>
                        </div>
                        <div className="mrp-queue-price mrp-queue-sale-price">
                          <span>Sale price</span>
                          <strong>{fields.salePrice ? `₹${formatPrintPrice(item.salePrice)}` : 'Missing'}</strong>
                        </div>
                      </div>

                      {(!fields.mrp || !fields.salePrice) && (
                        <div className="mrp-queue-missing-price">Price missing — edit before preview</div>
                      )}

                      <div className="mrp-queue-card-footer">
                        <span className="mrp-queue-tags-label">Tags</span>
                        <div className="mrp-quantity-control">
                          <button type="button" aria-label={`Decrease tags for ${item.name}`} onClick={() => adjustQuantity(item, -1)}>
                            <Minus size={14} />
                          </button>
                          <input
                            aria-label={`Tag quantity for ${item.name}`}
                            type="number"
                            min="1"
                            step="1"
                            value={item.quantity}
                            onChange={(event) => updateQuantity(item.queueId, event.target.value)}
                          />
                          <button type="button" aria-label={`Increase tags for ${item.name}`} onClick={() => adjustQuantity(item, 1)}>
                            <Plus size={14} />
                          </button>
                        </div>
                      </div>
                      <div className="mrp-tag-position-controls" role="group" aria-label={`Adjust print position for ${item.name}`}>
                        <span>Position · X {item.positionXmm || 0} mm · Y {item.positionYmm || 0} mm</span>
                        <div>
                          <button type="button" aria-label={`Move ${item.name} up`} onClick={() => nudgeProductPosition(item.queueId, 'positionYmm', -1)}><ArrowUp size={13} /></button>
                          <button type="button" aria-label={`Move ${item.name} down`} onClick={() => nudgeProductPosition(item.queueId, 'positionYmm', 1)}><ArrowDown size={13} /></button>
                          <button type="button" aria-label={`Move ${item.name} left`} onClick={() => nudgeProductPosition(item.queueId, 'positionXmm', -1)}><ArrowLeft size={13} /></button>
                          <button type="button" aria-label={`Move ${item.name} right`} onClick={() => nudgeProductPosition(item.queueId, 'positionXmm', 1)}><ArrowRight size={13} /></button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            <div className="mrp-queue-footer">
              <div className="text-xs text-slate-500">
                {layoutInfo.tagsPerPage} positions per page. Each custom table stays together on one page.
              </div>
              <button type="button" onClick={invokePrint} disabled={!canPreview || isRefreshingProducts || pendingBrowserPrint} className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-3 text-sm font-black text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40">
                <Printer size={16} /> {isRefreshingProducts || pendingBrowserPrint ? 'Preparing print…' : 'Preview Layout'}
              </button>
            </div>
            {!isQueueComplete && queue.length > 0 && (
              <p className="mt-3 flex items-center gap-2 text-xs font-bold text-amber-700">
                <AlertCircle size={15} /> Complete the name, MRP and sale price for each queued product to preview.
              </p>
            )}
            {productRefreshError && <p className="mt-3 text-xs font-bold text-red-700" role="alert">{productRefreshError}</p>}
          </div>
        </>
      ) : (
        <div className="mrp-preview-screen">
          <div className="mrp-preview-controls no-print">
            <button type="button" onClick={() => setIsPreviewing(false)} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-black text-slate-700 hover:bg-slate-50">
              <ArrowLeft size={16} /> Back to Editing
            </button>
            <div className="mrp-color-options" role="group" aria-label="Print color mode">
              <span className="text-xs font-black uppercase tracking-wide text-slate-600">Print mode</span>
              <button
                type="button"
                aria-pressed={printColorMode === 'color'}
                onClick={() => setPrintColorMode('color')}
                className={printColorMode === 'color' ? 'selected color' : 'color'}
              >
                Color
              </button>
              <button
                type="button"
                aria-pressed={printColorMode === 'bw'}
                onClick={() => setPrintColorMode('bw')}
                className={printColorMode === 'bw' ? 'selected bw' : 'bw'}
              >
                Black &amp; White
              </button>
            </div>
            <label className="flex items-center gap-2 text-xs font-bold text-slate-600">
              Layout
              <select value={printLayout} onChange={(event) => updatePrintLayout(event.target.value)} className="rounded-lg border border-slate-300 bg-white px-2 py-2">
                {layoutOptions.map((layout) => (
                  <option key={layout.id} value={layout.id}>{layout.label}</option>
                ))}
              </select>
            </label>
            <div className="mrp-print-position-controls" role="group" aria-label="Adjust all tag positions">
              <span>All tags · X {printOffsetXmm} mm · Y {printOffsetYmm} mm</span>
              <button type="button" aria-label="Move all tags up" onClick={() => nudgePrintPosition('printOffsetYmm', -1)}><ArrowUp size={14} /></button>
              <button type="button" aria-label="Move all tags down" onClick={() => nudgePrintPosition('printOffsetYmm', 1)}><ArrowDown size={14} /></button>
              <button type="button" aria-label="Move all tags left" onClick={() => nudgePrintPosition('printOffsetXmm', -1)}><ArrowLeft size={14} /></button>
              <button type="button" aria-label="Move all tags right" onClick={() => nudgePrintPosition('printOffsetXmm', 1)}><ArrowRight size={14} /></button>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => void printUpdatedQueue()} disabled={!canPreview || isRefreshingProducts || pendingBrowserPrint} className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-black text-white hover:bg-blue-700 disabled:opacity-50">
                <Printer size={16} /> {isRefreshingProducts || pendingBrowserPrint ? 'Preparing…' : printLayout === 'custom' ? 'Print Pages' : 'Print A4'}
              </button>
              <button type="button" onClick={downloadPdf} disabled={!canPreview || isRefreshingProducts || pendingBrowserPrint} className="inline-flex items-center gap-2 rounded-lg bg-slate-800 px-4 py-2.5 text-sm font-black text-white hover:bg-slate-900 disabled:opacity-50">
                <ClipboardList size={16} /> Download PDF
              </button>
            </div>
          </div>
          {printLayout === 'custom' && !layoutInfo.fits && (
            <p className="no-print mx-auto mb-4 max-w-[297mm] text-sm font-bold text-red-700" role="alert">
              This complete table cannot fit on the selected page ({layoutInfo.pageWidthMm} × {layoutInfo.pageHeightMm} mm). Printable area: {layoutInfo.printableWidthMm} × {layoutInfo.printableHeightMm} mm; table: {layoutInfo.tableWidthMm.toFixed(1)} × {layoutInfo.tableHeightMm.toFixed(1)} mm. Reduce rows, columns, tag size, or gaps. Printing is disabled.
            </p>
          )}
          <p className="no-print mx-auto mb-4 max-w-[297mm] text-xs text-slate-600">
            Previewing {totalPages} {printLayout === 'custom' ? 'custom page' : 'A4 page'}{totalPages === 1 ? '' : 's'} with {totalTags} tag{totalTags === 1 ? '' : 's'}. Choose “Save as PDF” in the browser print dialog to download.
          </p>
          {productRefreshError && <p className="no-print mx-auto mb-3 max-w-[297mm] text-xs font-bold text-red-700" role="alert">{productRefreshError}</p>}
          <style>
            {`@media print { @page { size: ${printPageSize}; margin: ${PRINT_PAGE_MARGIN_MM}mm; } }`}
          </style>
          <div
            className={`mrp-print-root mrp-print-root--${printLayout} ${printColorMode === 'bw' ? 'mrp-mode-bw' : 'mrp-mode-color'}`}
            style={printLayout === 'custom' ? {
              '--mrp-page-width': `${layoutInfo.pageWidthMm}mm`,
              '--mrp-page-height': `${layoutInfo.pageHeightMm}mm`,
              '--mrp-printable-width': `${layoutInfo.printableWidthMm}mm`,
              '--mrp-printable-height': `${layoutInfo.printableHeightMm}mm`
            } : undefined}
          >
            {printPages.map((page, pageIndex) => (
              <div
                className={`mrp-print-page mrp-print-page--${layoutInfo.orientation}${printLayout === 'custom' ? ' mrp-print-page--custom' : ''}`}
                key={`page-${pageIndex + 1}`}
                style={printLayout === 'custom' ? {
                  width: `${layoutInfo.pageWidthMm}mm`,
                  height: `${layoutInfo.pageHeightMm}mm`,
                  aspectRatio: 'auto',
                  '--mrp-page-width': `${layoutInfo.pageWidthMm}mm`,
                  '--mrp-page-height': `${layoutInfo.pageHeightMm}mm`
                } : undefined}
              >
                <div
                  className={printLayout === 'custom' ? 'mrp-custom-printable-area' : ''}
                  style={printLayout === 'custom' ? {
                    justifyContent: layoutInfo.alignment
                  } : undefined}
                >
                  <div
                    className={`mrp-print-grid mrp-print-grid--${printLayout}`}
                    style={printLayout === 'custom' ? {
                      position: 'relative',
                      left: `${layoutInfo.tableOffsetXmm}mm`,
                      top: `${layoutInfo.tableOffsetYmm}mm`,
                      width: `${layoutInfo.tableWidthMm}mm`,
                      height: `${layoutInfo.tableHeightMm}mm`,
                      gridTemplateColumns: `repeat(${layoutInfo.columns}, ${layoutInfo.tagWidthMm}mm)`,
                      gridTemplateRows: `repeat(${layoutInfo.rows}, ${layoutInfo.tagHeightMm}mm)`,
                      columnGap: `${layoutInfo.horizontalGapMm}mm`,
                      rowGap: `${layoutInfo.verticalGapMm}mm`
                    } : undefined}
                  >
                    {page.map((item, tagIndex) => {
                      const cellDesign = printLayout === 'custom'
                        ? designDraft.customGrid.cellDesigns[tagIndex]
                        : null;
                      const tagDesign = cellDesign
                        ? { ...designDraft, ...cellDesign, customGrid: designDraft.customGrid }
                        : designDraft;
                      return (
                        <MRPStripPrintTag
                          key={`tag-${pageIndex}-${tagIndex}`}
                          product={item}
                          design={tagDesign}
                          layoutId={printLayout}
                          positionXmm={printOffsetXmm + (item?.positionXmm || 0)}
                          positionYmm={printOffsetYmm + (item?.positionYmm || 0)}
                        />
                      );
                    })}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {editingItem && (
        <div className="fixed inset-0 z-[500] flex items-center justify-center bg-slate-950/50 p-4" role="presentation">
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="mrp-edit-title"
            onSubmit={saveJobEdit}
            className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl"
          >
            <div className="mb-5 flex items-start justify-between">
              <div>
                <h2 id="mrp-edit-title" className="text-lg font-black text-slate-900">Edit print-job details</h2>
                <p className="mt-1 text-xs text-slate-500">Changes apply only to this print queue and are not saved to the product.</p>
              </div>
              <button type="button" onClick={() => setEditingItem(null)} aria-label="Close editor" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100">
                <X size={18} />
              </button>
            </div>
            <label className="mb-4 block text-xs font-black uppercase text-slate-600">
              Product name
              <input value={editForm.name} onChange={(event) => setEditForm((previous) => ({ ...previous, name: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm font-bold normal-case text-slate-900 outline-none focus:border-blue-500" />
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-xs font-black uppercase text-slate-600">
                MRP (₹)
                <input type="number" min="0.01" step="0.01" value={editForm.mrp} onChange={(event) => setEditForm((previous) => ({ ...previous, mrp: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm font-bold normal-case text-slate-900 outline-none focus:border-blue-500" />
              </label>
              <label className="block text-xs font-black uppercase text-slate-600">
                Sale price (₹)
                <input type="number" min="0.01" step="0.01" value={editForm.salePrice} onChange={(event) => setEditForm((previous) => ({ ...previous, salePrice: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm font-bold normal-case text-slate-900 outline-none focus:border-blue-500" />
              </label>
            </div>
            {validatePrintProduct(editForm).mrp && validatePrintProduct(editForm).salePrice
              && Number(editForm.salePrice) > Number(editForm.mrp) && (
                <div role="status" className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs font-bold text-amber-800">
                  Sale price is higher than MRP. Review before printing.
                </div>
              )}
            {editError && <p role="alert" className="mt-4 text-sm font-bold text-red-700">{editError}</p>}
            <div className="mt-6 flex flex-col-reverse justify-between gap-2 sm:flex-row">
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setEditingItem(null)} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50">Cancel</button>
                <button type="submit" className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-black text-white hover:bg-blue-700">
                  <Check size={16} /> Save for this print job
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {showCameraScanner && (
        <div
          className="mrp-camera-overlay"
          role="presentation"
        >
          <section className="mrp-camera-dialog" role="dialog" aria-modal="true" aria-labelledby="mrp-camera-title">
            <header className="mrp-camera-header">
              <div>
                <h2 id="mrp-camera-title">Scan product barcode</h2>
                <p>Point your phone’s rear camera at the barcode.</p>
              </div>
              <button
                type="button"
                aria-label="Close camera scanner"
                onClick={() => setShowCameraScanner(false)}
              >
                <X size={20} />
              </button>
            </header>
            <div className="mrp-camera-view">
              <Scanner
                onScan={handleMobileCameraScan}
                onError={handleCameraError}
                constraints={{ facingMode: 'environment' }}
                scanDelay={500}
                allowMultiple={false}
                components={{ audio: false, onOff: true, torch: true, finder: false }}
                styles={{
                  container: { width: '100%', height: '100%' },
                  video: { width: '100%', height: '100%', objectFit: 'cover' }
                }}
              />
            </div>
            {cameraError
              ? <p className="mrp-camera-error" role="alert">{cameraError}</p>
              : <p className="mrp-camera-hint">Allow camera access. HTTPS is required except on localhost; the scanned code is searched in this store.</p>}
          </section>
        </div>
      )}

      {isDesignPanelOpen && (
        <MRPStripDesignSettings
          settings={designDraft}
          setSettings={updateDesignDraft}
          previewProduct={designPreviewProduct}
          previewProducts={queue}
          onSelectPreviewProduct={setDesignPreviewProductId}
          isDesignReady={isDesignReady}
          loadError={designLoadError}
          canManageDesign={canManageDesign}
          hasUnsavedChanges={isDesignDirty}
          isPersisted={hasStoredDesign}
          designCollection={designCollection}
          activeDesignId={activeDesignId}
          designName={designName}
          setDesignName={setDesignName}
          isCreatingDesign={isCreatingDesign}
          isSaving={isSavingDesign}
          saveError={designSaveError}
          saveStatus={designSaveStatus}
          canPreview={canPreview}
          printLayout={printLayout}
          onPrintLayoutChange={updatePrintLayout}
          onRetry={() => void loadStoreDesign()}
          onSave={() => void saveStoreDesign()}
          onSelectDesign={selectDesign}
          onCreateNewDesign={createNewDesign}
          onRenameDesign={() => void renameDesign()}
          onDuplicateDesign={() => void duplicateDesign()}
          onDeleteDesign={() => void deleteDesign()}
          onSetDefault={() => void setDesignAsDefault()}
          onRestoreOriginal={() => void restoreOriginalDesign()}
          onReset={resetDesignDraft}
          onPreview={() => {
            setIsDesignPanelOpen(false);
            void invokePrint();
          }}
          onClose={() => setIsDesignPanelOpen(false)}
        />
      )}
    </section>
  );
}
