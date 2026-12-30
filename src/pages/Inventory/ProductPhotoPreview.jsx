import React, { useEffect, useId, useRef, useState } from 'react';

export function ProductPicture({ imageUrl, name, onPreview }) {
  const [failed, setFailed] = useState(false);
  const tileClass = 'mx-auto grid h-8 w-8 place-items-center overflow-hidden rounded-md border border-slate-200 bg-slate-50 p-0.5';
  if (!imageUrl) return <span className={tileClass} title="No product photo">—</span>;
  return (
    <button type="button" onClick={onPreview} aria-label={`View photo: ${name}`}
      title="View full photo"
      className={`${tileClass} cursor-zoom-in hover:border-blue-500 focus-visible:ring-2 focus-visible:ring-blue-600`}>
      {failed ? '↗' : <img src={imageUrl} alt="" className="h-full w-full object-contain" onError={() => setFailed(true)} />}
    </button>
  );
}

export function ProductPhotoPreview({ photo, onClose }) {
  const dialogRef = useRef(null);
  const titleId = useId();
  const [dimensions, setDimensions] = useState(null);
  const [failed, setFailed] = useState(false);
  const [fullSize, setFullSize] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog ref={dialogRef} aria-labelledby={titleId}
      onClose={onClose} onClick={event => {
        if (event.target === event.currentTarget) dialogRef.current.close();
      }}
      className="fixed inset-0 m-auto max-h-[96dvh] w-[96vw] max-w-none overflow-auto rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/75">
      <section>
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 p-3 sm:px-5">
          <div className="min-w-0">
            <h3 id={titleId} className="break-words text-sm font-bold">{photo.name}</h3>
            <p className="text-xs text-slate-600">
              {photo.barcode && <span>{photo.barcode}{dimensions ? ' · ' : ''}</span>}
              {dimensions && <span>{dimensions.width} × {dimensions.height} px</span>}
            </p>
          </div>
          <div className="flex gap-2">
            <button type="button" disabled={!dimensions || failed} aria-pressed={fullSize}
              onClick={() => setFullSize(value => !value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold disabled:opacity-50">
              {fullSize ? 'Fit to screen' : 'Original size'}
            </button>
            <button type="button" autoFocus onClick={() => dialogRef.current.close()}
              className="rounded-lg bg-blue-700 px-3 py-2 text-xs font-semibold text-white">Close</button>
          </div>
        </header>

        <div className="max-h-[calc(96dvh-6rem)] overflow-auto bg-slate-50 p-2">
          {failed ? (
            <p role="alert" className="p-8 text-center text-sm text-slate-700">Photo could not load.</p>
          ) : (
            <>
              {!dimensions && <p role="status" className="p-4 text-center text-sm text-slate-700">Loading photo…</p>}
              <img src={photo.imageUrl} alt={photo.name} onLoad={event => {
                const { naturalWidth, naturalHeight } = event.currentTarget;
                setDimensions({ width: naturalWidth, height: naturalHeight });
              }} onError={() => setFailed(true)}
              className={fullSize ? 'mx-auto block h-auto w-auto max-w-none' :
                'mx-auto block h-auto max-h-[calc(96dvh-8rem)] w-auto max-w-full object-contain'} />
            </>
          )}
        </div>
      </section>
    </dialog>
  );
}
