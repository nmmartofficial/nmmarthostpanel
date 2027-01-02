import { useEffect } from 'react';

// USB keyboard-wedge scanners usually send a rapid burst with an Enter suffix.
// On an unfocused form, accept only a barcode already present in the catalog.
// Ordinary keys and Enter remain untouched unless that complete burst matches.
export function useUnfocusedScanner({ blocked, barcodeMap, submitBarcode }) {
  useEffect(() => {
    if (blocked) return;
    let buffer = '', last = 0;
    const onKey = event => {
      const target = event.target;
      if (event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey || event.metaKey ||
          event.isComposing || target?.closest?.('input, textarea, select, [contenteditable]:not([contenteditable="false"])') ||
          document.querySelector('dialog[open], [aria-modal="true"], [data-pos-settings-overlay], [data-pos-sale-view]')) {
        buffer = ''; return;
      }
      const now = performance.now();
      if (now-last>100) buffer='';
      last=now;
      if (event.key === 'Enter') {
        const match = buffer.length>=4 && barcodeMap.has(buffer);
        const code = buffer;
        buffer='';
        if (!match) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        submitBarcode(code);
      } else if (/^[a-zA-Z0-9_-]$/.test(event.key)) {
        buffer = (buffer + event.key).slice(-64);
      } else if (event.key !== 'Shift') {
        buffer='';
      }
    };
    window.addEventListener('keydown',onKey,true);
    return () => window.removeEventListener('keydown',onKey,true);
  },[blocked,barcodeMap,submitBarcode]);
}
