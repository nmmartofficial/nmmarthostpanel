import React, { useEffect, useRef, useState } from 'react';
import { isItemScannerBurst, SCAN_PAUSE_MS, waitForItemSearchEnter } from './itemMasterBarcodeSearch.js';

export default function CounterItemSearch({searchTerm, setSearchTerm, knownBarcodes}) {
  const [draft, setDraft] = useState(searchTerm);
  const keys = useRef([]);
  const timer = useRef(null);
  const input = useRef(null);
  const cancelTimer = () => window.clearTimeout(timer.current);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const pending = draft.trim() !== searchTerm.trim() && waitForItemSearchEnter(draft, knownBarcodes);

  const commit = value => {
    cancelTimer();
    keys.current = [];
    setSearchTerm(value.trim());
    input.current?.select();
  };
  return <label>Search
    <input ref={input} autoFocus autoComplete="off" aria-describedby="counter-item-search-hint"
      placeholder="Name, item code or HSN" value={draft}
      onBlur={()=>{cancelTimer();keys.current=[];}}
      onPaste={()=>{cancelTimer();keys.current=[];}}
      onKeyDown={event=>{
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Enter' || event.key === 'Tab' && isItemScannerBurst(draft,keys.current,knownBarcodes)) {
          event.preventDefault();
          event.stopPropagation();
          commit(draft);
          return;
        }
        if (event.key === 'Escape' && pending) {
          event.preventDefault();
          cancelTimer();
          keys.current=[];
          setDraft(searchTerm);
          return;
        }
        if (!/^[a-z0-9-]$/i.test(event.key) || event.ctrlKey || event.altKey || event.metaKey || event.repeat) {
          if (event.key !== 'Shift') keys.current=[];
          return;
        }
        const node=event.currentTarget;
        if (node.selectionEnd !== node.value.length ||
            node.selectionStart !== node.value.length && node.selectionStart !== 0) keys.current=[];
        if (node.selectionStart === 0 || keys.current.length >= 64) keys.current=[];
        keys.current.push({key:event.key,time:event.timeStamp});
      }}
      onChange={event=>{
        const value=event.target.value;
        cancelTimer();
        setDraft(value);
        if (!waitForItemSearchEnter(value,knownBarcodes)) setSearchTerm(value);
        if (isItemScannerBurst(value,keys.current,knownBarcodes)) {
          timer.current=window.setTimeout(()=>{
            if (input.current?.value === value) commit(value);
          },SCAN_PAUSE_MS);
        }
      }} />
    <small id="counter-item-search-hint" className="counter-item-search-hint" aria-live="polite">
      {pending ? 'Press Enter to search this code' : 'Type code + Enter, or scan'}
    </small>
  </label>;
}
