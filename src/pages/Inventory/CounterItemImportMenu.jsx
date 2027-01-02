import React, { useEffect, useRef, useState } from 'react';
import { ITEM_MASTER_IMPORT_MODES, validateItemBarcodeImport } from './itemMasterImportModes.js';

export default function CounterItemImportMenu({readRows, importByBarcode, disabled = false}) {
  const [open,setOpen] = useState(false);
  const [file,setFile] = useState(null);
  const [count,setCount] = useState(null);
  const [error,setError] = useState('');
  const [reading,setReading] = useState(false);
  const [saving,setSaving] = useState(false);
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
    setFile(null);setCount(null);setError('');setReading(false);setOpen(false);
    queueMicrotask(()=>trigger.current?.focus());
  };
  const choose=async event=>{
    const selected=event.target.files?.[0];
    if (!selected) return;
    const token=++revision.current;
    setFile(selected);setCount(null);setError('');setReading(true);
    try {
      if (!/\.(csv|xls|xlsx)$/i.test(selected.name)) throw new Error('Choose an Excel or CSV file.');
      const rows=await readRows(selected);
      const total=validateItemBarcodeImport(rows);
      if (token===revision.current) setCount(total);
    } catch (failure) {
      if (token===revision.current) setError(failure?.message || 'Could not read this file.');
    } finally {
      if (token===revision.current) setReading(false);
    }
  };
  const save=async()=>{
    if (!file || !count || savingRef.current) return;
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
      <p className="counter-item-import-note">Keep barcodes as Text in Excel. Use a complete item sheet for barcode import.</p>
      {reading && <p role="status">Reading file…</p>}
      {count && !error && <p role="status">{count} item row(s) found. Nothing has been imported yet.</p>}
      {error && <p role="alert">{error}</p>}
      <div className="counter-item-import-modes">
        {ITEM_MASTER_IMPORT_MODES.map(([label,pending])=><button key={label} type="button" title={pending || undefined}
          disabled={Boolean(pending) || saving || reading || !count} onClick={pending ? undefined : ()=>void save()}>
          {label}{pending && <small>Not connected</small>}
        </button>)}
        <button type="button" disabled={saving} onClick={close}>Cancel</button>
      </div>
    </dialog>}
  </>;
}
