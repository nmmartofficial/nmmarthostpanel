import React, { useEffect, useId, useRef, useState } from 'react';
import { FilePlus2, FolderSearch, LogOut, Pencil, Trash2 } from 'lucide-react';
import { counterUnitActive } from './counterUnitMaster.js';
import './counterNameMaster.css';

export default function CounterNameMaster({title,column,secondColumn,recordLabel="Unit",printerMetadata=false,print=false,hideDelete=false,rows=[],canManage=false,onClose,onSave,onDelete,unavailable}) {
  const dialog=useRef(null), search=useRef(null), nameInput=useRef(null), locked=useRef(false);
  const titleId=useId();
  const [query,setQuery]=useState(''), [chosen,setChosen]=useState(null), [editor,setEditor]=useState(null);
  const [value,setValue]=useState(''), [busy,setBusy]=useState(false), [error,setError]=useState('');
  const [feedback,setFeedback]=useState('');
  const [printerLabel,setPrinterLabel]=useState('');
  const shown=rows.filter(row=>counterUnitActive(row) && String(row.name||'').toLowerCase().includes(query.trim().toLowerCase()));
  const selected=shown.find(row=>String(row.id)===String(chosen)) ?? shown[0];
  useEffect(()=>{
    const node=dialog.current;
    node.showModal();
    return ()=>{if(node.open) node.close();};
  },[]);
  useEffect(()=>{if(editor) nameInput.current?.focus(); else search.current?.focus();},[editor]);
  const close=()=>{
    if (locked.current) return;
    if (editor) {setEditor(null);setError('');return;}
    onClose();
  };
  const start=(kind,row=null)=>{
    if (!canManage || locked.current || kind!=='new' && !row) return;
    setError('');setFeedback('');setValue(row?.name || '');setPrinterLabel(row?.printer_to || '');setEditor({kind,row});
  };
  const run=async event=>{
    event.preventDefault();
    if (!canManage || !editor || locked.current) return;
    locked.current=true;setBusy(true);setError('');
    try {
      const row=editor.kind==='delete' ? await onDelete(editor.row) : await onSave(value,editor.row,printerLabel);
      if (editor.kind!=='delete') {setQuery('');setChosen(row.id);}
      setFeedback(editor.kind==='delete'?recordLabel+' deactivated.':recordLabel+' saved.');setEditor(null);
    } catch(failure) {setError(failure?.message || 'Could not save. Check the list before retrying.');}
    finally {locked.current=false;setBusy(false);}
  };
  return <dialog ref={dialog} data-pos-overlay aria-labelledby={titleId} className="counter-name-master"
    onCancel={event=>{event.preventDefault();close();}}
    onKeyDown={event=>{
      if (editor || event.repeat || event.ctrlKey || event.metaKey) return;
      const key=event.key.toLowerCase();
      const action=key==='f2' || event.altKey&&key==='n' ? ()=>start('new')
        : key==='f3' || event.altKey&&key==='e' ? ()=>start('edit',selected)
        : !hideDelete&&event.altKey&&key==='d' ? ()=>start('delete',selected)
        : event.altKey&&key==='c' ? close : null;
      if (action) {event.preventDefault();event.stopPropagation();action();}
    }}>
    <header><h2 id={titleId}>{title}</h2><button type="button" aria-label={'Close '+title} onClick={close} disabled={busy}>×</button></header>
    <div className="counter-name-content">
      <label className="counter-name-search">Search: <input ref={search} value={query} onChange={e=>setQuery(e.target.value)} disabled={Boolean(editor)||Boolean(unavailable)} /></label>
      {unavailable && <p className="counter-name-notice" role="status">{unavailable}</p>}
      <div className="counter-name-grid" hidden={Boolean(editor)}>
        <table aria-label={title+' list'}><thead><tr><th scope="col">{column}</th>{secondColumn && <th scope="col">{secondColumn}</th>}</tr></thead>
          <tbody>{shown.map(row=><tr key={row.id}>
            <td><button type="button" aria-pressed={String(selected?.id)===String(row.id)} onClick={()=>setChosen(row.id)}
              onDoubleClick={()=>start('edit',row)}>{row.name}</button></td>{secondColumn && <td>{row.printer_to || ""}</td>}
          </tr>)}</tbody>
        </table>
        {!shown.length && !unavailable && <p role="status">{query ? 'No matching units.' : 'No records to show.'}</p>}
      </div>
      {editor && <form className="counter-name-editor" onSubmit={run}>
        <h3>{(editor.kind==='new'?'New ':editor.kind==='edit'?'Edit ':'Deactivate ')+recordLabel}</h3>
        {editor.kind==='delete' ? <p>Deactivate {editor.row.name}? Existing bills will not be changed.</p>
          : <label>{column}<input ref={nameInput} value={value} onChange={e=>setValue(e.target.value)} required maxLength={40} disabled={busy} /></label>}
        {printerMetadata && editor.kind!=='delete' && <label>Printer To (label only)
          <input value={printerLabel} onChange={event=>setPrinterLabel(event.target.value)} maxLength={120} disabled={busy} />
          <small>This does not select a Windows printer or send print jobs.</small>
        </label>}
        {error && <p role="alert">{error}</p>}
        <div><button disabled={busy} type="submit">{busy?'Saving…':editor.kind==='delete'?'Deactivate':'Save'}</button>
          <button disabled={busy} type="button" onClick={close}>Cancel</button></div>
      </form>}
      <aside className="counter-name-actions" aria-label="Master actions">
        <button type="button" disabled={!canManage||Boolean(editor)} onClick={()=>start('new')}><FilePlus2 size={15}/>New</button>
        <button type="button" disabled={!canManage||!selected||Boolean(editor)} onClick={()=>start('edit',selected)}><Pencil size={15}/>Edit</button>
        {!hideDelete && <button type="button" title="Deactivate without deleting records" disabled={!canManage||!selected||Boolean(editor)} onClick={()=>start('delete',selected)}><Trash2 size={15}/>Delete</button>}
        <button type="button" disabled={Boolean(editor)||Boolean(unavailable)} onClick={()=>{search.current?.focus();search.current?.select();}}><FolderSearch size={15}/>Find</button>
        {print && <button type="button" disabled>Print</button>}
        <button type="button" disabled={busy} onClick={close}><LogOut size={15}/>Close</button>
      </aside>
    </div>
    <footer><span>{canManage?'F2 Add · F3 Edit · Alt+D Delete · Esc Close':'Esc Close'}</span>
      {feedback && <span role="status">{feedback}</span>}</footer>
  </dialog>;
}
