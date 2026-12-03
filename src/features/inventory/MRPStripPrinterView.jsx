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
  X
} from 'lucide-react';
import { Scanner } from '@yudiel/react-qr-scanner';
import { toast } from 'sonner';
import { DB_SCHEMA } from '../../dbSchema';
import { supabase } from '../../supabase';
import MRPStripDesignSettings from './MRPStripDesignSettings';
import MRPStripPrintTag from './MRPStripPrintTag';
import {
  createPrintPages,
  createDefaultDesignSettings,
  formatPrintPrice,
  getPrintPageCount,
  getTotalTagCount,
  normalizeDesignSettings,
  normalizePrintProduct,
  validatePrintProduct
} from '../../utils/mrpStripPrinter';

const ACTIVE_FALSE_VALUES = new Set(['false', 'inactive', 'no', 'n']);
const DESIGN_MANAGER_ROLES = new Set(['super_admin', 'admin', 'manager', 'inventory_head']);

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
  const [queue, setQueue] = useState([]);
  const [barcode, setBarcode] = useState('');
  const [showCameraScanner, setShowCameraScanner] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [nameSearch, setNameSearch] = useState('');
  const [lookupState, setLookupState] = useState({ type: 'idle', message: '' });
  const [failedBarcode, setFailedBarcode] = useState('');
  const [editingItem, setEditingItem] = useState(null);
  const [editForm, setEditForm] = useState({ name: '', mrp: '', salePrice: '' });
  const [editError, setEditError] = useState('');
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [printColorMode, setPrintColorMode] = useState('color');
  const [designDraft, setDesignDraft] = useState(createDefaultDesignSettings);
  const [savedDesign, setSavedDesign] = useState(createDefaultDesignSettings);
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

  const canManageDesign = DESIGN_MANAGER_ROLES.has(String(currentUser?.role || '').toLowerCase())
    && Boolean(isAllowed?.('Products'));
  const isDesignDirty = JSON.stringify(designDraft) !== JSON.stringify(savedDesign);
  const resetDesignDraft = () => {
    setDesignDraft(createDefaultDesignSettings());
    setDesignSaveError('');
    setDesignSaveStatus('');
  };
  const updateDesignDraft = (nextDesign) => {
    setDesignDraft(nextDesign);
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

      const nextDesign = data?.design
        ? normalizeDesignSettings(data.design)
        : createDefaultDesignSettings();
      if (requestId !== designLoadRequestRef.current) return;
      setSavedDesign(nextDesign);
      setDesignDraft(nextDesign);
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

  const saveStoreDesign = async () => {
    if (!canManageDesign || !isDesignReady || !isDesignDirty || isSavingDesign) return;
    setIsSavingDesign(true);
    setDesignSaveError('');
    setDesignSaveStatus('');
    try {
      const { tenantId, companyCode } = getTenantScope(currentUser);
      const design = normalizeDesignSettings(designDraft);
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
      if (!data?.design) throw new Error('The database did not confirm the saved design.');

      const confirmedDesign = normalizeDesignSettings(data.design);
      setSavedDesign(confirmedDesign);
      setDesignDraft(confirmedDesign);
      setHasStoredDesign(true);
      setDesignSaveStatus('Design saved for this store.');
      toast.success('MRP Strip design saved for this store.');
    } catch (error) {
      console.error('[MRP Strip Printer] Store design save failed:', error);
      setDesignSaveError(`Design was not saved: ${error?.message || 'Check your connection and permissions.'}`);
    } finally {
      setIsSavingDesign(false);
    }
  };

  const addProductToQueue = useCallback((product) => {
    const normalized = normalizePrintProduct(product);
    if (normalized.productId === null || normalized.productId === undefined) {
      setLookupState({ type: 'error', message: 'This product has no usable product ID and cannot be queued.' });
      return;
    }

    setDesignPreviewProductId(String(normalized.productId));
    setQueue((previous) => {
      const existing = previous.find((item) => String(item.productId) === String(normalized.productId));
      if (existing) {
        return previous.map((item) => item.queueId === existing.queueId
          ? { ...item, quantity: item.quantity + 1 }
          : item);
      }
      return [...previous, {
        ...normalized,
        queueId: nextQueueIdRef.current++,
        quantity: 1
      }];
    });
    setLookupState({ type: 'success', message: `${normalized.name || 'Product'} added to the print queue.` });
    window.setTimeout(() => barcodeInputRef.current?.focus(), 0);
  }, []);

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
          addProductToQueue(result.product);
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
      addProductToQueue(result.product);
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
          salePrice: Number(editForm.salePrice)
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
  const totalPages = getPrintPageCount(queue);
  const designPreviewProduct = queue.find(
    (item) => String(item.productId) === String(designPreviewProductId)
  ) || queue[0] || null;
  const isQueueComplete = queue.length > 0 && queue.every((item) => {
    const fields = validatePrintProduct(item);
    return fields.name && fields.mrp && fields.salePrice;
  });
  const canPreview = isDesignReady && isQueueComplete;
  const printPages = useMemo(() => createPrintPages(queue), [queue]);

  const invokePrint = () => {
    if (!canPreview) return;
    if (!isPreviewing) {
      setIsPreviewing(true);
      return;
    }
    window.print();
  };

  const downloadPdf = () => {
    if (!canPreview) return;
    if (!isPreviewing) {
      setIsPreviewing(true);
      return;
    }
    toast.info('In the print dialog, choose “Save as PDF” to download this A4 layout.');
    window.print();
  };

  return (
    <section className={`mrp-strip-printer${isPreviewing ? ' mrp-strip-printer--preview' : ''}`}>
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
              <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600">
                A4 landscape · 2 columns × 6 rows · 12 tags per page
                <span className="ml-2">
                  Design: {!isDesignReady
                    ? designLoadError ? 'Unavailable' : 'Loading'
                    : isDesignDirty ? 'Unsaved changes' : hasStoredDesign ? 'Saved for store' : 'Default design'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsDesignPanelOpen(true)}
                className="inline-flex items-center gap-2 rounded-lg border border-violet-200 bg-white px-4 py-2.5 text-xs font-black text-violet-700 hover:bg-violet-50"
              >
                <Settings size={15} /> DESIGN SETTINGS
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
                    if (queue.length && window.confirm('Clear every product from the print queue?')) setQueue([]);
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
              <div className="mrp-queue-table-wrapper">
                <table className="mrp-queue-table w-full min-w-[700px] text-left">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wide text-slate-500">
                      <th className="px-3 py-3">Product</th>
                      <th className="px-3 py-3">Barcode · screen only</th>
                      <th className="px-3 py-3">MRP</th>
                      <th className="px-3 py-3">Sale price</th>
                      <th className="px-3 py-3">Tags</th>
                      <th className="px-3 py-3">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {queue.map((item) => {
                      const fields = validatePrintProduct(item);
                      return (
                        <tr key={item.queueId} className="border-b border-slate-100 last:border-0">
                          <td className="px-3 py-3">
                            <div className="mrp-product-name font-bold text-slate-900">{item.name || 'Name missing'}</div>
                            {(!fields.mrp || !fields.salePrice) && (
                              <div className="mrp-missing-price mt-1 text-[11px] font-bold text-amber-700">Price missing — edit before preview</div>
                            )}
                          </td>
                          <td className="px-3 py-3 text-xs text-slate-600">{item.barcode || 'No barcode'}</td>
                          <td className="px-3 py-3 text-sm font-bold text-slate-700">{fields.mrp ? `₹${formatPrintPrice(item.mrp)}` : 'Missing'}</td>
                          <td className="px-3 py-3 text-sm font-bold text-slate-700">{fields.salePrice ? `₹${formatPrintPrice(item.salePrice)}` : 'Missing'}</td>
                          <td className="px-3 py-3">
                            <div className="mrp-quantity-control inline-flex items-center rounded-lg border border-slate-200">
                              <button type="button" aria-label={`Decrease tags for ${item.name}`} onClick={() => adjustQuantity(item, -1)} className="p-2 text-slate-600 hover:bg-slate-100">
                                <Minus size={14} />
                              </button>
                              <input
                                aria-label={`Tag quantity for ${item.name}`}
                                type="number"
                                min="1"
                                step="1"
                                value={item.quantity}
                                onChange={(event) => updateQuantity(item.queueId, event.target.value)}
                                className="w-14 border-x border-slate-200 py-2 text-center text-sm font-black text-slate-900 outline-none"
                              />
                              <button type="button" aria-label={`Increase tags for ${item.name}`} onClick={() => adjustQuantity(item, 1)} className="p-2 text-slate-600 hover:bg-slate-100">
                                <Plus size={14} />
                              </button>
                            </div>
                          </td>
                          <td className="px-3 py-3">
                            <div className="flex items-center gap-2">
                              <button type="button" onClick={() => openEditor(item)} className="rounded-md border border-blue-200 px-3 py-1.5 text-xs font-black text-blue-700 hover:bg-blue-50">
                                Edit
                              </button>
                              <button type="button" aria-label={`Remove ${item.name}`} onClick={() => setQueue((previous) => previous.filter((entry) => entry.queueId !== item.queueId))} className="rounded-md p-2 text-red-600 hover:bg-red-50">
                                <Trash2 size={15} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            <div className="mrp-queue-footer">
              <div className="text-xs text-slate-500">Each A4 sheet has 12 positions. Unused positions remain blank.</div>
              <button type="button" onClick={invokePrint} disabled={!canPreview} className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-3 text-sm font-black text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40">
                <Printer size={16} /> Preview A4
              </button>
            </div>
            {!isQueueComplete && queue.length > 0 && (
              <p className="mt-3 flex items-center gap-2 text-xs font-bold text-amber-700">
                <AlertCircle size={15} /> Complete the name, MRP and sale price for each queued product to preview.
              </p>
            )}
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
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-black text-white hover:bg-blue-700">
                <Printer size={16} /> Print A4
              </button>
              <button type="button" onClick={downloadPdf} className="inline-flex items-center gap-2 rounded-lg bg-slate-800 px-4 py-2.5 text-sm font-black text-white hover:bg-slate-900">
                <ClipboardList size={16} /> Download PDF
              </button>
            </div>
          </div>
          <p className="no-print mx-auto mb-4 max-w-[297mm] text-xs text-slate-600">
            Previewing {totalPages} A4 page{totalPages === 1 ? '' : 's'} with {totalTags} tag{totalTags === 1 ? '' : 's'}. Choose “Save as PDF” in the browser print dialog to download.
          </p>
          <div className={`mrp-print-root ${printColorMode === 'bw' ? 'mrp-mode-bw' : 'mrp-mode-color'}`}>
            {printPages.map((page, pageIndex) => (
              <div className="mrp-print-page" key={`page-${pageIndex + 1}`}>
                <div className="mrp-print-grid">
                  {page.map((item, tagIndex) => (
                    <MRPStripPrintTag key={`tag-${pageIndex}-${tagIndex}`} product={item} design={designDraft} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {editingItem && (
        <div className="fixed inset-0 z-[500] flex items-center justify-center bg-slate-950/50 p-4" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setEditingItem(null);
        }}>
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
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setShowCameraScanner(false);
          }}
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
          isSaving={isSavingDesign}
          saveError={designSaveError}
          saveStatus={designSaveStatus}
          canPreview={canPreview}
          onRetry={() => void loadStoreDesign()}
          onSave={() => void saveStoreDesign()}
          onReset={resetDesignDraft}
          onPreview={() => {
            setIsDesignPanelOpen(false);
            setIsPreviewing(true);
          }}
          onClose={() => setIsDesignPanelOpen(false)}
        />
      )}
    </section>
  );
}
