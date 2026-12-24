import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import {
  RefreshCw, Search, AlertCircle, CheckCircle2, Download
} from 'lucide-react';
import { cn } from '../../utils/helpers';
import { dbSync } from '../../dbSync';
import { DB_SCHEMA } from '../../dbSchema';
import { reconcileInventory, buildStockCountQueue, stockCountWorkbookRows } from '../../utils/inventoryReconciliation';

export default function InventoryReconciliationView({ products }) {
  const [searchTerm, setSearchTerm] = useState('');
  const [isAnalyzing, setIsProcessing] = useState(false);
  const [reconciliationData, setReconciliationData] = useState([]);

  const [countQueue, setCountQueue] = useState(null);
  const [queueTab, setQueueTab] = useState('negatives');
  const [exportError, setExportError] = useState('');
  const [exporting, setExporting] = useState(false);

  const [analysisError, setAnalysisError] = useState('');
  const latestRequest = useRef(0);

  const analyzeStock = useCallback(async () => {
    const requestId = ++latestRequest.current;
    setIsProcessing(true);
    setAnalysisError('');
    setCountQueue(null);
    setExportError('');
    setReconciliationData([]);
    try {
      // dbSync applies authenticated tenant and company filters and fetches every page.
      // A failed read must not be mistaken for an empty movement history.
      const currentProducts = await dbSync.fetch(DB_SCHEMA.PRODUCTS.table, {
        select: 'id,name,itname,barcode,stock,unit_name,unitcode,is_active,is_deleted',
        order: { column: 'id', ascending: true },
        throwOnError: true,
      });
      const logs = await dbSync.fetch(DB_SCHEMA.INVENTORY_LOGS.table, {
        select: 'id,product_id,old_stock,new_stock,change_type,created_at',
        order: { column: 'created_at', ascending: true },
        throwOnError: true
      });
      const analysis = reconcileInventory(currentProducts, logs);
      if (latestRequest.current === requestId) {
        setReconciliationData(analysis);
        setCountQueue(buildStockCountQueue(currentProducts, logs));
      }
    } catch (err) {
      if (latestRequest.current === requestId) {
        setAnalysisError(err?.message || 'Inventory history could not be loaded.');
      }
    } finally {
      if (latestRequest.current === requestId) setIsProcessing(false);
    }
  }, []);

  useEffect(() => {
    analyzeStock();
    return () => { latestRequest.current += 1; };
  }, [analyzeStock, products]);

  const exportCountSheet = async () => {
    if (!countQueue || exporting) return;
    const requestId = latestRequest.current;
    setExporting(true);
    setExportError('');
    try {
      const XLSX = await import('xlsx');
      if (requestId !== latestRequest.current) return;
      const workbook = XLSX.utils.book_new();
      const sheets = stockCountWorkbookRows(countQueue);
      const ist = new Intl.DateTimeFormat('en-IN', {
        dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata',
      }).format(countQueue.asOf);
      const instructions = [
        ['NM Mart stock count sheet'],
        ['System snapshot (IST)', ist],
        ['Count the physical shelf and back-room balance in the same unit shown.'],
        ['Record time and counter name; recheck if goods moved after the snapshot.'],
        ['Blank physical counts are not zero. This file does not change any stock.'],
        ['For barcode review, loose items may not need a barcode. Do not invent one.'],
        ['Sale movements count recorded stock reductions, not units sold or confirmed net demand.'],
      ];
      for (const [name, rows] of [['Instructions', instructions], ['Count Sheet', sheets.count], ['Barcode Review', sheets.barcode]]) {
        XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), name);
      }
      XLSX.writeFile(workbook, 'nm-mart-stock-count.xlsx');
    } catch (err) {
      setExportError(err?.message || 'Count sheet could not be downloaded.');
    } finally {
      setExporting(false);
    }
  };

  const unknownCount = reconciliationData.filter(row => row.status === 'unknown').length;

  const filteredData = useMemo(() => {
    return reconciliationData.filter(d =>
      (d.name || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      String(d.barcode ?? '').toLowerCase().includes(searchTerm.toLowerCase())
    );
  }, [reconciliationData, searchTerm]);

  return (
    <div className="min-h-[calc(100vh-12rem)] flex flex-col space-y-4">
      <div className="flex flex-col md:flex-row gap-4 justify-between items-center bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex-shrink-0">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-indigo-50 rounded-lg text-indigo-700 border border-indigo-100">
            <RefreshCw size={20} />
          </div>
          <div>
            <h2 className="text-base font-black text-slate-800 uppercase tracking-widest">Inventory Reconciliation</h2>
            <p className="text-[10px] font-bold text-slate-400 uppercase">Compare Current Stock vs Movement History</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
            <input
              type="text"
              placeholder="Search products..."
              className="w-full bg-slate-50 border border-slate-200 rounded-full pl-10 pr-4 py-2 text-xs font-bold focus:ring-2 focus:ring-indigo-500/20 transition-all outline-none"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
          <button
            onClick={analyzeStock}
            disabled={isAnalyzing}
            className="bg-white border-2 border-slate-200 text-slate-600 px-4 py-2 rounded-xl text-xs font-black uppercase hover:bg-slate-50 transition-all flex items-center gap-2"
          >
            <RefreshCw className={cn(isAnalyzing && "animate-spin")} size={14} />
            Re-Analyze
          </button>
        </div>
      </div>

      {analysisError && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          Could not verify inventory: {analysisError} Select Re-Analyze to retry. No stock changes have been made.
        </div>
      )}
      {countQueue && (
        <section aria-labelledby="stock-count-title" className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap justify-between gap-3">
            <div>
              <h3 id="stock-count-title" className="font-bold text-slate-800">Physical Count Checklist</h3>
              <p className="text-xs text-slate-600">Count and record what is actually on the shelf. This checklist never writes stock.</p>
            </div>
            <button type="button" onClick={exportCountSheet} disabled={exporting}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold disabled:opacity-50">
              <Download size={14} /> {exporting ? 'Preparing…' : 'Download count sheet'}
            </button>
          </div>
          {exportError && <p role="alert" className="mt-2 text-sm text-red-700">{exportError}</p>}
          <div className="my-3 flex flex-wrap gap-2">
            {[
              ['negatives', `Negative stock (${countQueue.negatives.length})`],
              ['zero', `Zero stock (${countQueue.zero.length} of ${countQueue.zeroTotal})`],
              ['noBarcode', `Barcode review (${countQueue.noBarcode.length})`],
            ].map(([key, label]) => (
              <button key={key} type="button" aria-pressed={queueTab === key} onClick={() => setQueueTab(key)}
                className={cn('rounded-lg border px-3 py-2 text-xs font-bold', queueTab === key ? 'border-indigo-300 bg-indigo-50 text-indigo-800' : 'border-slate-200 text-slate-700')}>
                {label}
              </button>
            ))}
          </div>
          {queueTab === 'zero' && (
            <p className="mb-2 text-xs text-slate-600">
              {countQueue.zeroWithSales} of {countQueue.zeroTotal} zero-stock items have recorded sale movements in the last 30 days.
              Those come first by frequency; items without a recorded signal are listed alphabetically afterwards.
            </p>
          )}
          {queueTab === 'noBarcode' && <p className="mb-2 text-xs text-slate-600">Confirm whether these need a barcode. Some loose items legitimately have none.</p>}
          <div className="max-h-56 overflow-auto rounded-lg border border-slate-100">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 text-slate-700">
                <tr><th className="p-2">Product</th><th className="p-2">Barcode</th><th className="p-2">System stock</th><th className="p-2">Sale movements · 30d</th></tr>
              </thead>
              <tbody>
                {countQueue[queueTab].length === 0 && <tr><td colSpan={4} className="p-3 text-slate-500">No products in this review.</td></tr>}
                {countQueue[queueTab].map(row => (
                  <tr key={row.id} className="border-t border-slate-100">
                    <td className="p-2">{row.name} <span className="text-slate-500">#{row.id}</span></td>
                    <td className="p-2">{row.barcode || '—'}</td>
                    <td className="p-2">{row.systemStock ?? '—'} {row.unit}</td>
                    <td className="p-2">{row.recordedSales}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {unknownCount > 0 && (
        <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          {unknownCount} product(s) have an unknown opening balance or incomplete history. These are not verified discrepancies; review the stock logs first.
        </div>
      )}
      <p className="text-xs text-slate-500">This compares recorded quantities, not a physical count. If stock moved while loading, re-analyze before investigating a discrepancy.</p>
      <div className="flex-1 bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm flex flex-col min-h-0">
        <div className="max-h-[60vh] flex-1 overflow-auto">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200">
              <tr>
                <th className="px-6 py-4 text-[10px] font-black text-slate-800 uppercase tracking-widest">Product Information</th>
                <th className="px-4 py-4 text-[10px] font-black text-slate-800 uppercase tracking-widest text-center">System Stock</th>
                <th className="px-4 py-4 text-[10px] font-black text-slate-800 uppercase tracking-widest text-center">History Stock</th>
                <th className="px-4 py-4 text-[10px] font-black text-slate-800 uppercase tracking-widest text-center">Discrepancy</th>
                <th className="px-4 py-4 text-[10px] font-black text-slate-800 uppercase tracking-widest text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredData.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-20 text-center text-slate-400">
                    <p className="text-sm font-black uppercase tracking-widest">{isAnalyzing ? 'Loading stock and history…' : analysisError ? 'Analysis unavailable' : 'No reconciliation data'}</p>
                  </td>
                </tr>
              ) : (
                filteredData.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/50 transition-colors group">
                    <td className="px-6 py-4">
                      <p className="text-xs font-black text-slate-800 uppercase tracking-tight">{row.name}</p>
                      <p className="text-[9px] font-bold text-slate-400 uppercase">{row.barcode || 'NO-BARCODE'}</p>
                    </td>
                    <td className="px-4 py-4 text-center">
                      <span className="text-xs font-black text-slate-700">{row.currentStock ?? '—'}</span>
                    </td>
                    <td className="px-4 py-4 text-center">
                      <span className="text-xs font-black text-slate-500">{row.theoreticalStock === null ? '—' : row.theoreticalStock.toFixed(3)}</span>
                    </td>
                    <td className="px-4 py-4 text-center">
                      <span className={cn(
                        "text-xs font-black px-2 py-1 rounded-lg",
                        row.status === 'mismatch' ? "bg-red-50 text-red-600" : "text-slate-400"
                      )}>
                        {row.difference === null ? '—' : row.difference > 0 ? `+${row.difference.toFixed(3)}` : row.difference.toFixed(3)}
                      </span>
                    </td>
                    <td className="px-4 py-4 text-right">
                      {row.status === 'match' ? (
                        <div className="inline-flex items-center gap-1.5 text-emerald-600 bg-emerald-50 px-3 py-1 rounded-full border border-emerald-100">
                          <CheckCircle2 size={12} />
                          <span className="text-[9px] font-black uppercase">Matches history</span>
                        </div>
                      ) : row.status === 'unknown' ? (
                        <div className="inline-flex flex-col items-end gap-1">
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-[9px] font-black uppercase text-amber-700">
                            <AlertCircle size={12} /> Unknown
                          </span>
                          <span className="max-w-[16rem] text-[10px] text-slate-600">{row.reason}</span>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1.5 text-red-600 bg-red-50 px-3 py-1 rounded-full border border-red-100">
                          <AlertCircle size={12} />
                          <span className="text-[9px] font-black uppercase">Mismatch</span>
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
