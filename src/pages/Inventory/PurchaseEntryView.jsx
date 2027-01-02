import React, { useState, useMemo, useEffect } from 'react';
import { 
  ShoppingBag, Search, Plus, Trash2, Save, X, RefreshCw, ChevronDown, Package, CreditCard
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { cn } from '../../utils/helpers';
import { handleERPAction, ACTION_TYPES } from '../../erpController';
import { DB_SCHEMA } from '../../dbSchema';
import { dayKey } from '../../utils/reporting';
import { purchaseLine, purchaseTotals, purchaseError, purchaseSaveMessage, scanProducts } from '../../utils/inventoryPurchase';

export default function PurchaseEntryView({ products, accounts, purchases = [], fetchInitialData,
  inventoryError, loading, reportZone, currentUser, purchaseDraftIds = [], setPurchaseDraftIds,
  compactPOS=false, onClose, onBusyChange, onDirtyChange }) {
  const blank = () => ({
    invoice_number: '', supplier_id: '', invoice_date: dayKey(new Date(), reportZone),
    paid_amount: 0, notes: '', tax_type: 'Exclude'
  });
  const [formData, setFormData] = useState(blank);
  const active = useMemo(() => products.filter(p => p.is_active !== false && !p.is_deleted), [products]);
  const [rows, setItems] = useState(() => active.filter(p => purchaseDraftIds.includes(p.id)).map(purchaseLine));
  useEffect(() => {
    if (purchaseDraftIds.length) setPurchaseDraftIds([]);
  }, [purchaseDraftIds, setPurchaseDraftIds]);
  const saving = React.useRef(false);
  const totals = purchaseTotals(rows, formData.paid_amount);
  const { items, total } = totals;
  const [saveNotice, setSaveNotice] = useState('');
  const [saveError, setSaveError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [showProductSearch, setShowProductSearch] = useState(false);

  const suppliers = useMemo(() => accounts.filter(a => String(a.account_type).toLowerCase() === 'supplier' && a.is_active !== false && !a.is_deleted), [accounts]);

  useEffect(()=>{
    onDirtyChange?.(Boolean(rows.length||formData.invoice_number||formData.supplier_id||formData.notes||Number(formData.paid_amount)));
  },[rows,formData,onDirtyChange]);

  const filteredProducts = useMemo(() => {
    if (!searchTerm) return [];
    return active.filter(p =>
      (p.itname || p.name || '').toLowerCase().includes(searchTerm.toLowerCase()) || 
      String(p.barcode ?? '').toLowerCase().includes(searchTerm.toLowerCase())
    );
  }, [active, searchTerm]);

  const addItem = product => {
    if (rows.some(row => String(row.product_id) === String(product.id) && !row.batch_number?.trim())) {
      return setSaveError('This item already has an unlabelled line. Enter a batch number before adding another batch.');
    }
    setSaveError('');
    setItems(prev => [...prev, purchaseLine(product)]);
    setSearchTerm('');
    setShowProductSearch(false);
  };

  const scan = event => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const matches = scanProducts(active, searchTerm);
    if (matches.length === 1) addItem(matches[0]);
    else if(compactPOS) setSaveError(matches.length?'Multiple products share this barcode. Select the item by name.':'No exact barcode match. Select a matching item by name.');
    else alert(matches.length ? 'Multiple products share this barcode. Select manually.' : 'No exact barcode match.');
  };
  const updateItem = (index, field, value) =>
    setItems(prev => prev.map((row, i) => i === index ? {...row, [field]: value} : row));
  const removeItem = index => setItems(prev => prev.filter((_, i) => i !== index));

  const handleSubmit = async e => {
    e.preventDefault();
    if (saving.current || inventoryError || loading) return;
    setSaveNotice('');
    setSaveError('');
    if (!currentUser?.tenant_id || !currentUser?.company_code) return setSaveError('Sign in to the active store again.');
    const error = purchaseError(formData, totals, suppliers, active, purchases, dayKey(new Date(), reportZone));
    if (error) return setSaveError(error);
    saving.current = true;
    setIsSubmitting(true);
    onBusyChange?.(true);
    try {
      const paid = Number(formData.paid_amount);
      const purchaseRes = await handleERPAction(DB_SCHEMA.PURCHASES.table, ACTION_TYPES.ATOMIC_PURCHASE, {
        purchase_header: {
          tenant_id: currentUser.tenant_id,
          company_code: currentUser.company_code,
          supplier_id: formData.supplier_id,
          invoice_number: formData.invoice_number.trim(),
          invoice_date: formData.invoice_date,
          subtotal: totals.subtotal,
          gst_amount: totals.totalGst || 0,
          discount_amount: 0,
          round_off: 0,
          total_amount: total,
          paid_amount: paid,
          balance_due: totals.balance,
          tax_type: formData.tax_type || 'Exclude',
          notes: formData.notes || formData.remarks,
          status: 'completed',
          payment_status: paid >= total ? 'paid' : (paid > 0 ? 'partial' : 'unpaid')
        },
        items: items.map((item) => ({
          product_id: item.product_id,
          batch_number: item.batch_number?.trim() || null,
          expiry_date: item.expiry_date || null,
          quantity: Number(item.quantity),
          rate: Number(item.rate),
          gst_percent: Number(item.gst_percent || 0),
          gst_amount: Number(item.gst_amount || 0),
          discount_percent: Number(item.discount_percent || 0),
          discount_amount: Number(item.discount_amount || 0),
          total: Number(item.total || 0)
        }))
      });

      if (!purchaseRes.success || !purchaseRes.data?.purchase_id || Number(purchaseRes.data.item_count) !== items.length || Number(purchaseRes.data.total_amount) !== total) {
        throw new Error(purchaseRes.error || 'Atomic purchase transaction failed');
      }

      setItems([]);
      setFormData(blank());
      try {
        await fetchInitialData(true, true, { fullProductRefresh: true });
        setSaveNotice('Purchase recorded. Stock updated.');
      } catch {
        setSaveNotice('Purchase recorded. Refresh inventory before continuing.');
      }
    } catch (error) {
      setSaveError(purchaseSaveMessage(error.message));
    } finally {
      saving.current = false;
      setIsSubmitting(false);
      onBusyChange?.(false);
    }
  };

  if(compactPOS) {
    const set=(name,v)=>setFormData(prev=>({...prev,[name]:v}));
    const lineInput=(row,index,field,label,type='text',step)=> <input aria-label={label+' row '+(index+1)}
      type={type} step={step} value={row[field]??''} onChange={e=>updateItem(index,field,e.target.value)}/>;
    return <form className="counter-purchase-form" onSubmit={handleSubmit}>
      <fieldset disabled={isSubmitting||Boolean(inventoryError)||loading}>
        <div className="counter-purchase-header">
          <label>Party <select required aria-label="Supplier" value={formData.supplier_id} onChange={e=>set('supplier_id',e.target.value)}>
            <option value="">Select supplier</option>{suppliers.map(s=><option value={s.id} key={s.id}>{s.name}</option>)}
          </select></label>
          <label>Bill No. <input required maxLength={50} aria-label="Supplier invoice number" value={formData.invoice_number} onChange={e=>set('invoice_number',e.target.value)}/></label>
          <label>Date <input required type="date" aria-label="Supplier invoice date" value={formData.invoice_date} onChange={e=>set('invoice_date',e.target.value)}/></label>
          <label>Tax Type <input value="Exclude" readOnly title="Enter purchase rates before GST"/></label>
        </div>
        <div className="counter-purchase-lookup">
          <label>Scan Code / Item Name <input aria-label="Scan Code or Item Name" value={searchTerm} onKeyDown={scan}
            onFocus={()=>setShowProductSearch(true)} onChange={e=>{setSearchTerm(e.target.value);setShowProductSearch(true);}}/></label>
          {showProductSearch&&searchTerm&&<ul aria-label="Matching items">{filteredProducts.slice(0,15).map(product=>
            <li key={product.id}><button type="button" onClick={()=>addItem(product)}>{product.itname||product.name} · {product.barcode||'No barcode'}</button></li>)}
            {!filteredProducts.length&&<li>No matching active item</li>}
          </ul>}
        </div>
        <div className="counter-purchase-grid counter-purchase-new-grid"><table aria-label="New purchase items">
          <thead><tr>{['Sr No.','Item Name','Item Code','Batch No','Exp','Qty','P. Rate','GST %','GST Amt','Net Amt','Delete Row'].map(label=><th scope="col" key={label}>{label}</th>)}</tr></thead>
          <tbody>{items.map((row,index)=><tr key={String(row.product_id)+':'+index}>
            <td>{index+1}</td><td>{row.item_name}</td><td>{row.barcode||'—'}</td>
            <td>{lineInput(row,index,'batch_number','Batch No')}</td><td>{lineInput(row,index,'expiry_date','Expiry','date')}</td>
            <td>{lineInput(row,index,'quantity','Qty','number','0.001')}</td><td>{lineInput(row,index,'rate','Purchase rate','number','0.01')}</td>
            <td>{lineInput(row,index,'gst_percent','GST %','number','0.01')}</td><td>{row.gst_amount.toFixed(2)}</td><td>{row.total.toFixed(2)}</td>
            <td><button type="button" aria-label={'Delete row '+(index+1)} onClick={()=>removeItem(index)}>Delete</button></td>
          </tr>)}</tbody></table>
        </div>
        <div className="counter-purchase-bottom">
          <label>Remarks <textarea value={formData.notes} onChange={e=>set('notes',e.target.value)}/></label>
          <label>Amount Paid <input type="number" step="0.01" value={formData.paid_amount} onChange={e=>set('paid_amount',e.target.value)}/></label>
          <dl><div><dt>Subtotal</dt><dd>₹{totals.subtotal.toFixed(2)}</dd></div>
            <div><dt>GST</dt><dd>₹{totals.totalGst.toFixed(2)}</dd></div>
            <div><dt>Final Amount</dt><dd>₹{total.toFixed(2)}</dd></div>
            <div><dt>Balance</dt><dd>₹{totals.balance.toFixed(2)}</dd></div></dl>
        </div>
      </fieldset>
      {inventoryError&&<p role="alert">{inventoryError} Your draft is kept. <button type="button" disabled={loading}
        onClick={()=>fetchInitialData(true,false,{fullRefresh:true})}>Retry inventory</button></p>}
      {saveError&&<p role="alert">{saveError}</p>}{saveNotice&&<p role="status">{saveNotice}</p>}
      <footer className="counter-purchase-actions">
        <button type="submit" disabled={isSubmitting||loading||Boolean(inventoryError)||!items.length}>{isSubmitting?'Saving…':'Save'}</button>
        <button type="button" disabled={isSubmitting} onClick={onClose}>Close</button>
      </footer>
    </form>;
  }

  return (
    <div className="lg:h-[calc(100vh-12rem)] flex flex-col space-y-6">
      <div className="flex items-center justify-between bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex-shrink-0">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-emerald-600 rounded-lg text-white shadow-md">
            <ShoppingBag size={20} />
          </div>
          <div>
            <h2 className="text-base font-black text-slate-800 uppercase tracking-widest">Purchase Entry</h2>
            <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Record Stock Inward from Suppliers</p>
          </div>
        </div>
      </div>

      {inventoryError && (
        <div role="alert" className="rounded-xl bg-amber-50 p-3 text-amber-950">
          {inventoryError} Your draft is kept.
          <button className="ml-2 underline" disabled={loading}
            onClick={() => fetchInitialData(true, false, {fullRefresh: true})}>Retry inventory</button>
        </div>
      )}
      <fieldset disabled={isSubmitting || Boolean(inventoryError) || loading} className="min-w-0 flex-1 grid grid-cols-1 lg:grid-cols-3 gap-6 min-h-0 lg:overflow-y-auto">
        {/* Left: Invoice Details */}
        <div className="lg:col-span-1 space-y-6 flex flex-col min-h-0">
          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4 flex-shrink-0">
            <h3 className="text-[10px] font-black text-slate-400 uppercase tracking-widest border-b border-slate-50 pb-2">Invoice Details</h3>
            
            <div className="space-y-3">
              <div className="space-y-1.5">
                <label className="text-[10px] font-black text-slate-800 uppercase tracking-widest ml-1">Supplier *</label>
                <select 
                  required
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-xs font-bold outline-none focus:ring-2 focus:ring-emerald-500/20"
                  aria-label="Supplier"
                value={formData.supplier_id}
                  onChange={e => setFormData({...formData, supplier_id: e.target.value})}
                >
                  <option value="">Select Supplier</option>
                  {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-slate-800 uppercase tracking-widest ml-1">Invoice No</label>
                  <input 
                    type="text" 
                    placeholder="INV-001"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-xs font-bold outline-none"
                    aria-label="Supplier invoice number" maxLength={50}
                    value={formData.invoice_number}
                    onChange={e => setFormData({...formData, invoice_number: e.target.value})}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-slate-800 uppercase tracking-widest ml-1">Date</label>
                  <input 
                    type="date" 
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-xs font-bold outline-none"
                    aria-label="Supplier invoice date"
                    value={formData.invoice_date}
                    onChange={e => setFormData({...formData, invoice_date: e.target.value})}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] font-black text-slate-800 uppercase tracking-widest ml-1">Notes</label>
                <textarea 
                  placeholder="Extra notes..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-xs font-bold outline-none h-20 resize-none"
                  value={formData.notes}
                  onChange={e => setFormData({...formData, notes: e.target.value})}
                />
              </div>
            </div>
          </div>

          <div className="bg-emerald-600 p-6 rounded-2xl text-white shadow-xl shadow-emerald-100 space-y-4 flex-1">
            <h3 className="text-[10px] font-black uppercase tracking-widest opacity-70">Payment Summary</h3>
            <p className="text-xs">Subtotal ₹{totals.subtotal.toFixed(2)} + GST ₹{totals.totalGst.toFixed(2)}</p>
            <p className="text-xs">Enter rates before GST, in the product’s stock unit.</p>
            {saveError && <p role="alert" className="rounded bg-white p-2 text-sm font-semibold text-red-800">{saveError}</p>}
            {saveNotice && <p role="status" className="rounded bg-white p-2 text-sm font-semibold text-emerald-900">{saveNotice}</p>}
            <div className="space-y-2">
              <div className="flex justify-between items-center">
                <span className="text-xs font-bold opacity-80">Total Amount:</span>
                <span className="text-xl font-black">₹{total.toFixed(2)}</span>
              </div>
              <div className="space-y-1.5 pt-2">
                <label className="text-[9px] font-black uppercase tracking-widest opacity-80">Amount Paid Now</label>
                <div className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-white/50 font-bold">₹</span>
                  <input 
                    type="number" step="any"
                    className="w-full bg-white/10 border border-white/20 rounded-xl pl-8 pr-4 py-3 text-sm font-black outline-none focus:bg-white/20 transition-all"
                    value={formData.paid_amount}
                    onChange={e => setFormData({...formData, paid_amount: e.target.value})}
                  />
                </div>
              </div>
              <div className="flex justify-between items-center pt-2 border-t border-white/10">
                <span className="text-xs font-bold opacity-80">Balance Dues:</span>
                <span className="text-lg font-black text-red-100">₹{totals.balance.toFixed(2)}</span>
              </div>
            </div>
            
            <button 
              onClick={handleSubmit}
              disabled={isSubmitting || loading || Boolean(inventoryError) || items.length === 0}
              className="w-full bg-white text-emerald-700 font-black py-4 rounded-xl uppercase tracking-widest text-xs shadow-lg hover:bg-emerald-50 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {isSubmitting ? <RefreshCw className="animate-spin" size={16} /> : <Save size={16} />}
              Complete Purchase Entry
            </button>
          </div>
        </div>

        {/* Right: Items List */}
        <div className="lg:col-span-2 space-y-4 flex flex-col min-h-0">
          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm relative flex-shrink-0">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                <input 
                  type="text"
                  placeholder="Scan Barcode or Search Product to add..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-10 pr-4 py-2.5 text-[10px] font-black uppercase outline-none focus:ring-2 focus:ring-emerald-500/20"
                  value={searchTerm} onKeyDown={scan}
                  onChange={(e) => {
                    setSearchTerm(e.target.value);
                    setShowProductSearch(true);
                  }}
                  onFocus={() => setShowProductSearch(true)}
                />
              </div>
            </div>

            {/* Product Search Results Dropdown */}
            <AnimatePresence>
              {showProductSearch && searchTerm && (
                <motion.div 
                  initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 5 }}
                  className="absolute left-4 right-4 mt-2 bg-white rounded-xl shadow-2xl border border-slate-100 z-[100] max-h-64 overflow-y-auto"
                >
                  {filteredProducts.length > 0 ? filteredProducts.map(p => (
                    <button 
                      key={p.id}
                      onClick={() => addItem(p)}
                      className="w-full p-3 flex items-center justify-between hover:bg-slate-50 border-b border-slate-50 last:border-0"
                    >
                      <div className="flex items-center gap-3">
                        <img src={p.image_url} alt="" className="w-8 h-8 object-contain bg-slate-50 rounded" />
                        <div className="text-left">
                          <p className="text-[10px] font-black text-slate-800 uppercase tracking-tight">{p.itname || p.name}</p>
                          <p className="text-[8px] font-bold text-slate-400 uppercase tracking-widest">Barcode: {p.barcode || 'N/A'}</p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="text-[10px] font-black text-emerald-600">₹{p.purcrate || p.purchase_rate || 0}</p>
                        <p className="text-[8px] font-bold text-slate-400 uppercase">Stock: {p.stock ?? p.opstock ?? '—'}</p>
                      </div>
                    </button>
                  )) : (
                    <div className="p-8 text-center text-[10px] font-black text-slate-400 uppercase">No products found</div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <div className="flex-1 bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm flex flex-col min-h-0">
            <div className="flex-1 overflow-auto">
              <table className="w-full min-w-[860px] text-left border-collapse">
                <thead className="sticky top-0 z-10 bg-slate-50">
                  <tr className="border-b border-slate-200">
                    <th className="px-4 py-3 text-[9px] font-black text-slate-800 uppercase tracking-widest">Product</th>
                    <th className="px-4 py-3 text-[9px] font-black text-slate-800 uppercase tracking-widest w-20 text-center">Batch</th>
                    <th className="px-4 py-3 text-[9px] font-black text-slate-800 uppercase tracking-widest">Expiry</th>
                    <th className="px-4 py-3 text-[9px] font-black text-slate-800 uppercase tracking-widest w-20 text-center">Qty</th>
                    <th className="px-4 py-3 text-[9px] font-black text-slate-800 uppercase tracking-widest w-24 text-right">Rate</th>
                    <th className="px-4 py-3 text-[9px] font-black text-slate-800 uppercase tracking-widest w-16 text-center">GST %</th>
                    <th className="px-4 py-3 text-[9px] font-black text-slate-800 uppercase tracking-widest w-24 text-right">GST Amt</th>
                    <th className="px-4 py-3 text-[9px] font-black text-slate-800 uppercase tracking-widest w-24 text-right">Total</th>
                    <th className="px-4 py-3 text-[9px] font-black text-slate-800 uppercase tracking-widest text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {items.length > 0 ? items.map((item, idx) => (
                    <tr key={idx} className="hover:bg-slate-50/50 transition-colors">
                      <td className="px-4 py-3">
                        <p className="text-[10px] font-black text-slate-800 uppercase tracking-tight">{item.item_name}</p>
                        <p className="text-[8px] font-bold text-slate-400 uppercase tracking-widest">{item.barcode}</p>
                      </td>
                      <td className="px-4 py-3">
                        <input type="text" aria-label={`Batch, line ${idx + 1}`} maxLength={60} placeholder="Optional"
                          className="w-24 rounded border border-slate-300 px-2 py-1.5 text-xs"
                          value={item.batch_number} onChange={e => updateItem(idx, 'batch_number', e.target.value)} />
                      </td>
                      <td className="px-4 py-3">
                        <input type="date" aria-label={`Expiry, line ${idx + 1}`}
                          className="rounded border border-slate-300 px-2 py-1.5 text-xs"
                          value={item.expiry_date} onChange={e => updateItem(idx, 'expiry_date', e.target.value)} />
                      </td>
                      <td className="px-4 py-3">
                        <input
                          type="number" step="0.001" aria-label={`Quantity, line ${idx + 1}`}
                          className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1.5 text-[10px] font-black outline-none focus:ring-1 focus:ring-emerald-500 text-center"
                          value={item.quantity}
                          onChange={e => updateItem(idx, 'quantity', e.target.value)}
                        />
                      </td>
                      <td className="px-4 py-3">
                        <input
                          type="number" step="0.01" aria-label={`Purchase rate, line ${idx + 1}`}
                          className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1.5 text-[10px] font-black outline-none focus:ring-1 focus:ring-emerald-500 text-right"
                          value={item.rate}
                          onChange={e => updateItem(idx, 'rate', e.target.value)}
                        />
                      </td>
                      <td className="px-4 py-3 text-center">
                        <input type="number" step="any" aria-label="GST percent" className="w-16 text-xs" value={item.gst_percent}
                          onChange={e => updateItem(idx, 'gst_percent', e.target.value)} />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <p className="text-[10px] font-black text-slate-600">₹{item.gst_amount.toFixed(2)}</p>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <p className="text-[10px] font-black text-slate-800">₹{parseFloat(item.total).toFixed(2)}</p>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button type="button" aria-label={`Remove line ${idx + 1}`} onClick={() => removeItem(idx)} className="p-1.5 text-red-600 hover:bg-red-50 rounded-md">
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  )) : (
                    <tr>
                      <td colSpan="9" className="px-4 py-20 text-center">
                        <div className="flex flex-col items-center gap-2 text-slate-200">
                          <Package size={64} strokeWidth={1} />
                          <p className="text-[10px] font-black uppercase tracking-widest">Add products to start purchase entry</p>
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </fieldset>
    </div>
  );
}
