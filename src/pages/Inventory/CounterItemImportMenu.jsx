import React, { useEffect, useRef, useState } from 'react';
import { ITEM_MASTER_IMPORT_MODES, validateItemBarcodeImport } from './itemMasterImportModes.js';

export default function CounterItemImportMenu({readRows, importByBarcode, prepareMetadata, applyMetadata, disabled = false}) {
  const [open,setOpen] = useState(false);
  const [file,setFile] = useState(null);
  const [count,setCount] = useState(null);
  const [error,setError] = useState('');
  const [reading,setReading] = useState(false);
  const [saving,setSaving] = useState(false);
  const [rows,setRows] = useState([]);
  const [plan,setPlan] = useState(null);
  const browse = useRef(null), trigger = useRef(null), dialog = useRef(null);
  const revision = useRef(0), savingRef = useRef(false);
  useEffect(()=>{
    const node=dialog.current;
    if (!open || !node) return undefined;
    node.showModal();
    return ()=>{ if (node.open) node.close(); };
  },[open]);
  const close=()=>{
    if (savingRef.current) return;
    revision.current++;
    setFile(null);setCount(null);setRows([]);setPlan(null);setError('');setReading(false);setOpen(false);
    queueMicrotask(()=>trigger.current?.focus());
  };
  const choose=async event=>{
    const selected=event.target.files?.[0];
    if (!selected) return;
    const token=++revision.current;
    setFile(selected);setCount(null);setRows([]);setPlan(null);setError('');setReading(true);
    try {
      if (!/\.(csv|xls|xlsx)$/i.test(selected.name)) throw new Error('Choose an Excel or CSV file.');
      const rows=await readRows(selected);
      if (!Array.isArray(rows) || !rows.length) throw new Error('No item rows were found.');
      if (token===revision.current) { setRows(rows);setCount(rows.length); }
    } catch (failure) {
      if (token===revision.current) setError(failure?.message || 'Could not read this file.');
    } finally {
      if (token===revision.current) setReading(false);
    }
  };
  const saveBarcode=async()=>{
    if (!file || !count || savingRef.current) return;
    try { validateItemBarcodeImport(rows); } catch (failure) { setError(failure.message);return; }
    if (!window.confirm(`Import ${count} item(s) by barcode? Matching items may be updated, including rates and stock. Use a complete product file: missing values may become blank or zero.`)) return;
    savingRef.current=true;setSaving(true);setError('');
    let completed=false;
    try {
      await importByBarcode(file);
      completed=true;
    } catch (failure) {
      setError(failure?.message || 'Import failed. Check items before retrying.');
    } finally {
      savingRef.current=false;setSaving(false);
    }
    if (completed) close();
  };
  const prepare = mode => {
    setPlan(null);setError('');
    if (mode === 'Import By Barcode') { void saveBarcode();return; }
    try { setPlan({mode, updates:prepareMetadata(mode,rows)}); }
    catch (failure) { setError(failure.message); }
  };
  const apply = async () => {
    if (!plan?.updates.length || savingRef.current) return;
    savingRef.current=true;setSaving(true);setError('');
    try {
      await applyMetadata(plan.updates);
      closeAfterSave();
    } catch (failure) {
      setError(failure?.message || 'Update not confirmed. Refresh before retrying.');
      setRows([]);setCount(null);setPlan(null);
    } finally {
      savingRef.current=false;setSaving(false);
    }
  };
  const closeAfterSave=()=>{savingRef.current=false;close();};
  return <>
    <button type="button" ref={trigger} disabled={disabled} aria-haspopup="dialog" aria-expanded={open} onClick={()=>setOpen(true)}>Import</button>
    {open && <dialog ref={dialog} className="counter-item-import-menu" aria-labelledby="counter-item-import-heading"
      onCancel={event=>{event.preventDefault();close();}} onKeyDown={event=>event.stopPropagation()}>
      <h2 id="counter-item-import-heading">Item Master Import</h2>
      <div className="counter-item-import-file">
        <label htmlFor="counter-item-import-file-name">File Name:</label>
        <input id="counter-item-import-file-name" value={file?.name || ''} readOnly placeholder="Choose Excel or CSV" />
        <input ref={browse} type="file" accept=".csv,.xls,.xlsx" hidden onChange={event=>void choose(event)} />
        <button type="button" autoFocus aria-label="Browse import file" onClick={()=>browse.current?.click()} disabled={saving}>…</button>
      </div>
      <p className="counter-item-import-note">Keep barcodes as Text in Excel. Barcode import needs a full item sheet. Brand update needs barcode + brand name or ID.</p>
      {reading && <p role="status">Reading file…</p>}
      {count && !error && <p role="status">{count} item row(s) found. Nothing has been imported yet.</p>}
      {error && <p role="alert">{error}</p>}
      {plan && <div className="counter-item-import-preview" aria-label="Import preview">
        <p role="status">{plan.mode}: {plan.updates.length} existing item(s) will change. Rates, tax and stock will stay the same.</p>
        <button type="button" disabled={!plan.updates.length || saving} onClick={()=>void apply()}>Confirm {plan.mode}</button>
      </div>}
      <div className="counter-item-import-modes">
        {ITEM_MASTER_IMPORT_MODES.map(([label,pending])=>{
          const locked=!pending && label!=='Import By Barcode' && !prepareMetadata;
          return <button key={label} type="button" title={pending || (locked ? 'Admin or manager access required.' : undefined)}
            disabled={Boolean(pending) || locked || saving || reading || !count} onClick={()=>prepare(label)}>
            {label}{pending && <small>Not connected</small>}{locked && <small>Admin only</small>}
          </button>;
        })}
        <button type="button" disabled={saving} onClick={close}>Cancel</button>
      </div>
    </dialog>}
  </>;
}
