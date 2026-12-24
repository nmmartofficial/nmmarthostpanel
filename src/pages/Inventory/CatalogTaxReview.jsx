import React, { useMemo } from 'react';
import { catalogTaxReview } from '../../utils/catalogTaxReview';
import { downloadAdminReportCsv } from '../../utils/adminReportCsv';

const headings = ['Product ID', 'Item', 'Barcode', 'HSN', 'Legacy HSN', 'GST %', 'Legacy GST %', 'CESS %', 'Legacy CESS %', 'Review'];
const toRow = ({ id, name, barcode, hsn, legacyHsn, gst, legacyGst, cess, legacyCess, reasons }) =>
  [id, name, barcode, hsn, legacyHsn, gst, legacyGst, cess, legacyCess, reasons.join('; ')];

export default function CatalogTaxReview({ products, currentUser, dataReady, loading, inventoryError }) {
  const rows = useMemo(() => catalogTaxReview(products, currentUser), [products, currentUser]);
  const ready = dataReady && !loading && !inventoryError && currentUser?.tenant_id != null && currentUser?.company_code;
  const exportReview = () => downloadAdminReportCsv('catalog-tax-review.csv', [
    ...headings, 'Supplier invoice reference', 'Confirmed HSN', 'Confirmed GST %', 'Confirmed CESS %'
  ], rows.map(item => [...toRow(item), '', '', '', '']));
  return (
    <details className="m-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-slate-800">
      <summary className="cursor-pointer font-semibold">GST / CESS review {ready ? `(${rows.length})` : ''}</summary>
      <p className="my-2">Stored catalog values only. Compare against a supplier invoice or CA-confirmed values before changing rates. This review does not change the catalog or unlock billing.</p>
      {!ready ? <p role={inventoryError ? 'alert' : 'status'}>{inventoryError || 'Waiting for the current store catalog.'}</p>
        : !rows.length ? <p>No configured CESS or missing/conflicting HSN values found in the loaded active catalog. This is not a tax clearance.</p>
        : <>
          <button type="button" onClick={exportReview} className="my-2 rounded border border-amber-300 bg-white px-3 py-2 font-semibold">Download tax review CSV</button>
          <div className="max-h-64 overflow-auto rounded border border-amber-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-100"><tr>{headings.map(label => <th scope="col" key={label} className="p-2">{label}</th>)}</tr></thead>
              <tbody>{rows.map(item => <tr key={item.id} className="border-t">{toRow(item).map((value, i) => <td key={headings[i]} className="p-2">{value === '' || value == null ? '—' : value}</td>)}</tr>)}</tbody>
            </table>
          </div>
        </>}
    </details>
  );
}
