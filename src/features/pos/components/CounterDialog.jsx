import React, { useEffect, useRef } from 'react';

export default function CounterDialog({ title, wide = false, fullscreen = false, closeLabel = "Close", onClose, children }) {
  const dialog = useRef(null);
  useEffect(() => {
    const node = dialog.current;
    if (!node.open) node.showModal();
    return () => { if (node.open) node.close(); };
  }, []);

  return (
    <dialog ref={dialog} data-pos-overlay aria-labelledby="pos-overlay-title"
      onCancel={event => { event.preventDefault(); onClose(); }}
      className={`overflow-y-auto bg-white p-0 text-slate-900 backdrop:bg-slate-950/60 ${fullscreen ? 'inset-0 m-0 h-[100dvh] max-h-none w-full max-w-none' : `m-auto max-h-[90dvh] w-[94vw] rounded-2xl border border-slate-200 shadow-2xl ${wide ? 'max-w-6xl' : 'max-w-md'}`}`}>
      <header className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b bg-white px-5 py-3">
        <h2 id="pos-overlay-title" className="font-black text-blue-950">{title}</h2>
        <button type="button" autoFocus onClick={onClose} className="min-h-10 rounded-lg border border-slate-200 px-3 text-sm font-bold hover:bg-blue-50">{closeLabel}</button>
      </header>
      {children}
    </dialog>
  );
}
