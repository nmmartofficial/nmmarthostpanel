// Chrome uses 96 CSS px per inch. Round up to avoid a blank second page when
// the final pixel lands on a fractional millimetre. The driver, not the web
// page, owns the cutter and the final feed.
export const THERMAL_WIDTH_MM = 80;
export function thermalHeightMm(renderedPx) {
  const height = Number(renderedPx);
  if (!Number.isFinite(height) || height <= 0) throw new Error('Receipt size could not be measured.');
  return Math.ceil(height * 25.4 / 96) + 1;
}

const settleWithin = (work, ms = 1200) => new Promise(resolve => {
  const timeout = setTimeout(resolve, ms);
  Promise.resolve(work).catch(() => {}).finally(() => { clearTimeout(timeout); resolve(); });
});

export async function printMeasuredThermalPage(printWindow, selector) {
  if (!printWindow || printWindow.closed || typeof printWindow.print !== 'function') {
    throw new Error('Thermal print is unavailable in this window.');
  }
  const doc = printWindow.document;
  const receipt = doc.querySelector(selector);
  if (!receipt) throw new Error('Receipt content could not be found.');
  // Use the same 80mm content layout for measuring and printing, regardless of
  // the popup viewport size or Windows desktop DPI.
  doc.documentElement.style.width = THERMAL_WIDTH_MM + 'mm';
  doc.body.style.width = THERMAL_WIDTH_MM + 'mm';
  doc.body.style.margin = '0';
  const readiness = [
    doc.fonts?.ready,
    ...[...receipt.querySelectorAll('img')].map(img => typeof img.decode === 'function' ? img.decode() : undefined)
  ];
  await settleWithin(Promise.allSettled(readiness));
  if (printWindow.closed) throw new Error('The print window was closed before printing.');
  const style = doc.createElement('style');
  doc.head.append(style);
  const measure = () => {
    const pixels = Math.max(receipt.scrollHeight, receipt.getBoundingClientRect().height);
    const heightMm = thermalHeightMm(pixels);
    style.textContent = `@page { size: ${THERMAL_WIDTH_MM}mm ${heightMm}mm; margin: 0; }`;
  };
  measure();
  printWindow.addEventListener('beforeprint', measure, { once: true });
  printWindow.addEventListener('afterprint', () => printWindow.close(), { once: true });
  printWindow.focus();
  printWindow.print();
}
