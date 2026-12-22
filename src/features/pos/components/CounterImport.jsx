import React, { useState, useRef } from 'react';
import CounterDialog from './CounterDialog';
import { parseCounterSheet, mergeCounterImport } from '../counterImport';
import { usePOS } from '../../../context';

export default function CounterImport({ onClose }) {
  const { products, cart, setCart, setSelectedCartId, inventoryLoading, inventoryError, allowNegativeStock, exitLocked } = usePOS();
  const [rows,setRows] = useState([]);
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const stamp = useRef(0);
  const addable = rows.filter(row=>!row.error);
  const load = async file => {
    const id = ++stamp.current;
    setRows([]);
    setError('');
    if (!file) return;
    if (!/\.(xlsx|csv)$/i.test(file.name) || file.size > 1024*1024) {
      setError('Choose an Excel (.xlsx) or CSV file under 1 MB.');
      return;
    }
    setBusy(true);
    try {
      const XLSX = await import('xlsx');
      const workbook = XLSX.read(await file.arrayBuffer(), {type:'array',sheetRows:502,raw:true});
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const parsed = parseCounterSheet(XLSX.utils.sheet_to_json(sheet,{header:1,raw:false,defval:''}),products);
      if (stamp.current === id) setRows(parsed);
    } catch(e) {
      if (stamp.current === id) setError(e.message || 'Import could not be read.');
    } finally {
      if (stamp.current === id) setBusy(false);
    }
  };
  const apply = () => {
    if (inventoryLoading || inventoryError || exitLocked || !addable.length) return;
    try {
      const next = mergeCounterImport(cart,addable,products,allowNegativeStock);
      setCart(next);
      setSelectedCartId(addable.at(-1).productId);
      onClose();
    } catch(e) {setError(e.message);}
  };
  return <CounterDialog title="Import Excel / CSV" onClose={onClose} wide>
    <div className="space-y-3 p-4">
      <p className="text-sm text-slate-600">First row: Barcode and Qty. Keep barcode cells as text if they start with zero. Import only adds items to this bill; it does not save a sale.</p>
      <input type="file" accept=".xlsx,.csv" disabled={busy} aria-label="Choose bill spreadsheet" onChange={e=>void load(e.target.files?.[0])} className="block w-full rounded-lg border bg-slate-50 p-3 text-sm" />
      {busy && <p role="status">Validating against the current catalog…</p>}
      {(error || inventoryError) && <p role="alert" className="text-sm font-semibold text-red-800">{error || inventoryError}</p>}
      {!!rows.length && <>
        <p className="text-sm font-bold">{addable.length} valid · {rows.length-addable.length} not added</p>
        <div className="max-h-80 overflow-auto rounded-lg border"><table className="w-full text-sm"><thead><tr className="bg-blue-50 text-left"><th className="p-2">Row</th><th className="p-2">Barcode</th><th className="p-2">Qty</th><th className="p-2">Result</th></tr></thead><tbody>
          {rows.map(row=><tr key={row.line} className="border-t"><td className="p-2">{row.line}</td><td className="p-2">{row.code || '—'}</td><td className="p-2">{row.qty ?? '—'}</td><td className={row.error ? 'p-2 text-red-800' : 'p-2'}>{row.error || row.name}</td></tr>)}
        </tbody></table></div>
        <button type="button" disabled={!addable.length || !!inventoryError || inventoryLoading || exitLocked}
          onClick={apply} className="min-h-11 rounded-lg bg-blue-800 px-4 font-bold text-white disabled:opacity-50">Add {addable.length} valid rows to bill</button>
      </>}
    </div>
  </CounterDialog>;
}
