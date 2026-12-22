import React, { memo } from 'react';
import { cn } from '../utils/helpers';
import { usePOS } from '../context';

const BarcodeInput = memo(({
  placeholder = "Scan Barcode..."
}) => {
  const {
    barcodeInputRef: inputRef,
    handleBarcodeScan: onKeyDown,
    scanStatus,
    isTouchMode
  } = usePOS();

  return (
    <div className="relative group min-w-0 w-full">
      <input
        ref={inputRef}
        type="text"
        aria-label="Scan barcode"
        placeholder={placeholder}
        className={cn(
          "border rounded font-black text-black shadow-sm outline-none transition-all",
          scanStatus.type === 'success' ? "bg-emerald-50 border-emerald-500" :
          scanStatus.type === 'error' ? "bg-red-50 border-red-500" :
          "bg-white border-neutral-200",
          isTouchMode ? "w-full px-3 py-3 text-sm" : "h-10 w-full px-3 text-xs"
        )}
        onKeyDown={onKeyDown}
        autoFocus
      />
      {scanStatus.message && (
        <div className={cn(
          "absolute z-10 right-1 bottom-0.5 left-1 pointer-events-none truncate bg-white/95 px-1 text-right font-bold",
          isTouchMode ? "text-[10px]" : "text-[8px]",
          scanStatus.type === 'success' ? "text-emerald-600" : "text-red-600"
        )}>
          {scanStatus.message}
        </div>
      )}
    </div>
  );
});

export default BarcodeInput;
