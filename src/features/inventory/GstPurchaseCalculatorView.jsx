import React, { useEffect, useMemo, useState } from 'react';
import { Calculator, Check, Clipboard, History, Printer, RotateCcw, Save, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  buildGstCalculationSummary,
  calculateGstPurchase,
  formatGstCurrency,
  GST_AMOUNT_TYPES,
  GST_CALCULATION_TYPES
} from '../../utils/gstPurchaseCalculator';

const HISTORY_STORAGE_KEY = 'nm-gst-purchase-calculator-history';
const MAX_HISTORY_ITEMS = 50;
const DEFAULT_INPUTS = Object.freeze({
  purchaseAmount: '',
  totalQuantity: '',
  mrpPerPiece: '',
  gstRateOption: '18',
  customGstRate: '',
  amountType: GST_AMOUNT_TYPES.EXTRA,
  gstType: GST_CALCULATION_TYPES.SPLIT
});

const getRate = (inputs) =>
  inputs.gstRateOption === 'custom' ? inputs.customGstRate : inputs.gstRateOption;

const getErrorMessage = (error) =>
  error instanceof Error ? error.message : 'Browser storage is unavailable.';

export default function GstPurchaseCalculatorView({ setActiveTab }) {
  const [inputs, setInputs] = useState({ ...DEFAULT_INPUTS });
  const [history, setHistory] = useState([]);
  const [historyError, setHistoryError] = useState('');
  const [historyStatus, setHistoryStatus] = useState('');
  const rate = getRate(inputs);
  const calculation = useMemo(() => calculateGstPurchase({
    purchaseAmount: inputs.purchaseAmount,
    totalQuantity: inputs.totalQuantity,
    gstPercentage: rate,
    amountType: inputs.amountType,
    gstType: inputs.gstType,
    mrpPerPiece: inputs.mrpPerPiece
  }), [inputs, rate]);
  const summary = buildGstCalculationSummary(calculation);
  const canCalculate = !calculation.error;

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(HISTORY_STORAGE_KEY);
      if (!saved) return;
      const parsed = JSON.parse(saved);
      if (!Array.isArray(parsed)) throw new Error('Saved calculation history has an invalid format.');
      const validEntries = parsed.filter((entry) =>
        entry?.id
        && entry?.inputs
        && Number.isFinite(Number(entry?.calculation?.finalAmount))
        && Number.isFinite(Number(entry?.calculation?.perUnitPurchaseRate))
      );
      setHistory(validEntries.slice(0, MAX_HISTORY_ITEMS));
      if (validEntries.length !== parsed.length) {
        setHistoryError('Some invalid saved history entries were skipped.');
      }
    } catch (error) {
      console.error('[GST Calculator] Could not load local calculation history:', error);
      setHistoryError(`Saved history could not be loaded: ${getErrorMessage(error)}`);
    }
  }, []);

  const updateInput = (key, value) => {
    setInputs((previous) => ({ ...previous, [key]: value }));
    setHistoryStatus('');
  };

  const writeHistory = (nextHistory) => {
    try {
      window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(nextHistory));
      setHistory(nextHistory);
      setHistoryError('');
      setHistoryStatus('History saved on this browser only.');
      return true;
    } catch (error) {
      console.error('[GST Calculator] Could not save local calculation history:', error);
      setHistoryError(`History was not saved: ${getErrorMessage(error)}`);
      setHistoryStatus('');
      return false;
    }
  };

  const saveCalculation = () => {
    if (!canCalculate) return;
    const entry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      savedAt: new Date().toISOString(),
      inputs: { ...inputs },
      calculation
    };
    writeHistory([entry, ...history].slice(0, MAX_HISTORY_ITEMS));
  };

  const loadCalculation = (entry) => {
    setInputs({ ...DEFAULT_INPUTS, ...entry.inputs });
    setHistoryStatus('Saved calculation loaded.');
  };

  const removeHistoryEntry = (entryId) => {
    writeHistory(history.filter((entry) => entry.id !== entryId));
  };

  const clearHistory = () => {
    if (!history.length || !window.confirm('Clear saved GST calculator history from this browser?')) return;
    writeHistory([]);
  };

  const copySummary = async () => {
    if (!canCalculate) return;
    try {
      await navigator.clipboard.writeText(summary);
      toast.success('Calculation summary copied.');
    } catch (error) {
      console.error('[GST Calculator] Could not copy calculation summary:', error);
      toast.error('Could not copy the summary. Check clipboard permission and try again.');
    }
  };

  const resetInputs = () => {
    setInputs({ ...DEFAULT_INPUTS });
    setHistoryStatus('');
  };

  const applyPrintEntry = (entry) => {
    setInputs({ ...DEFAULT_INPUTS, ...entry.inputs });
    window.setTimeout(() => window.print(), 0);
  };

  const onPrint = () => {
    if (canCalculate) window.print();
  };

  const amountTypeLabel = inputs.amountType === GST_AMOUNT_TYPES.INCLUDED
    ? 'GST Included'
    : inputs.amountType === GST_AMOUNT_TYPES.MINUS ? 'GST Minus' : 'GST Extra';

  return (
    <section className="gst-calculator-page">
      <header className="gst-calculator-header">
        <div className="gst-calculator-title">
          <div className="gst-calculator-icon"><Calculator size={22} /></div>
          <div>
            <h1>GST Purchase Calculator</h1>
            <p>Estimate tax and per-unit purchase cost. This does not create purchase or accounting entries.</p>
          </div>
        </div>
        {setActiveTab && (
          <button type="button" className="gst-secondary-button" onClick={() => setActiveTab('MRPStripPrinter')}>
            Back to MRP Strip
          </button>
        )}
      </header>

      <div className="gst-calculator-layout">
        <section className="gst-calculator-card gst-purchase-card">
          <div className="gst-card-heading">
            <div>
              <h2>Purchase details</h2>
              <p>Results update automatically as you edit the inputs.</p>
            </div>
            <label className="gst-mrp-field">
              <span>MRP per PCS <small>(optional)</small></span>
              <input
                type="number"
                min="0.01"
                step="0.01"
                inputMode="decimal"
                value={inputs.mrpPerPiece}
                onChange={(event) => updateInput('mrpPerPiece', event.target.value)}
                placeholder="Enter MRP"
              />
            </label>
          </div>

          <div className="gst-input-grid">
            <label className="gst-field gst-field-wide">
              <span>Bill Total Amount (₹)</span>
              <input
                type="number"
                min="0.01"
                step="0.01"
                inputMode="decimal"
                value={inputs.purchaseAmount}
                onChange={(event) => updateInput('purchaseAmount', event.target.value)}
                placeholder="Enter bill total amount"
              />
            </label>

            <label className="gst-field">
              <span>Total Quantity (PCS)</span>
              <input
                type="number"
                min="0.000001"
                step="any"
                inputMode="decimal"
                value={inputs.totalQuantity}
                onChange={(event) => updateInput('totalQuantity', event.target.value)}
                placeholder="Enter quantity"
              />
            </label>

            <label className="gst-field">
              <span>GST Percentage</span>
              <select
                value={inputs.gstRateOption}
                onChange={(event) => updateInput('gstRateOption', event.target.value)}
              >
                <option value="0">0%</option>
                <option value="5">5%</option>
                <option value="12">12%</option>
                <option value="18">18%</option>
                <option value="28">28%</option>
                <option value="custom">Custom</option>
              </select>
            </label>

            {inputs.gstRateOption === 'custom' && (
              <label className="gst-field">
                <span>Custom GST Percentage</span>
                <div className="gst-suffix-input">
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.01"
                    inputMode="decimal"
                    value={inputs.customGstRate}
                    onChange={(event) => updateInput('customGstRate', event.target.value)}
                    placeholder="0–100"
                  />
                  <span>%</span>
                </div>
              </label>
            )}

            <fieldset className="gst-fieldset">
              <legend>Amount Type</legend>
              <label>
                <input
                  type="radio"
                  name="gst-amount-type"
                  checked={inputs.amountType === GST_AMOUNT_TYPES.INCLUDED}
                  onChange={() => updateInput('amountType', GST_AMOUNT_TYPES.INCLUDED)}
                />
                GST Included
              </label>
              <label>
                <input
                  type="radio"
                  name="gst-amount-type"
                  checked={inputs.amountType === GST_AMOUNT_TYPES.EXTRA}
                  onChange={() => updateInput('amountType', GST_AMOUNT_TYPES.EXTRA)}
                />
                GST Extra
              </label>
              <label>
                <input
                  type="radio"
                  name="gst-amount-type"
                  checked={inputs.amountType === GST_AMOUNT_TYPES.MINUS}
                  onChange={() => updateInput('amountType', GST_AMOUNT_TYPES.MINUS)}
                />
                GST Minus
              </label>
            </fieldset>

            <fieldset className="gst-fieldset">
              <legend>GST Type</legend>
              <label>
                <input
                  type="radio"
                  name="gst-calculation-type"
                  checked={inputs.gstType === GST_CALCULATION_TYPES.SPLIT}
                  onChange={() => updateInput('gstType', GST_CALCULATION_TYPES.SPLIT)}
                />
                CGST + SGST
              </label>
              <label>
                <input
                  type="radio"
                  name="gst-calculation-type"
                  checked={inputs.gstType === GST_CALCULATION_TYPES.IGST}
                  onChange={() => updateInput('gstType', GST_CALCULATION_TYPES.IGST)}
                />
                IGST
              </label>
            </fieldset>
          </div>

          {calculation.error && (
            <p className="gst-validation-message" role="alert">{calculation.error}</p>
          )}

          <div className="gst-actions">
            <button type="button" className="gst-secondary-button" onClick={resetInputs}>
              <RotateCcw size={15} /> Reset
            </button>
            <button type="button" className="gst-secondary-button" onClick={() => {
              setInputs({ ...DEFAULT_INPUTS, gstRateOption: inputs.gstRateOption, gstType: inputs.gstType, amountType: inputs.amountType });
              setHistoryStatus('');
            }}>
              <Trash2 size={15} /> Clear
            </button>
          </div>
        </section>

        <section className="gst-calculator-card gst-results-card" aria-live="polite">
          <div className="gst-card-heading">
            <div>
              <h2>Calculation result</h2>
              <p>{canCalculate ? `${rate}% · ${amountTypeLabel} · ${inputs.gstType === GST_CALCULATION_TYPES.IGST ? 'IGST' : 'CGST + SGST'}` : 'Enter valid amount and quantity to calculate.'}</p>
            </div>
            <span className="gst-live-badge"><span /> Live</span>
          </div>

          {canCalculate ? (
            <>
              <div className="gst-result-grid">
                <div className="gst-result-item">
                  <span>Basic Amount</span>
                  <strong>{formatGstCurrency(calculation.taxableAmount)}</strong>
                </div>
                {inputs.gstType === GST_CALCULATION_TYPES.SPLIT ? (
                  <>
                    <div className="gst-result-item">
                      <span>CGST</span>
                      <strong>{formatGstCurrency(calculation.cgst)}</strong>
                    </div>
                    <div className="gst-result-item">
                      <span>SGST</span>
                      <strong>{formatGstCurrency(calculation.sgst)}</strong>
                    </div>
                  </>
                ) : (
                  <div className="gst-result-item">
                    <span>IGST</span>
                    <strong>{formatGstCurrency(calculation.igst)}</strong>
                  </div>
                )}
                <div className="gst-result-item">
                  <span>Total GST</span>
                  <strong>{formatGstCurrency(calculation.totalGst)}</strong>
                </div>
                <div className="gst-result-item">
                  <span>GST Per Piece</span>
                  <strong>{formatGstCurrency(calculation.gstPerPiece)}</strong>
                </div>
                <div className="gst-result-item gst-result-total">
                  <span>Final Bill Amount</span>
                  <strong>{formatGstCurrency(calculation.finalAmount)}</strong>
                </div>
                <div className="gst-result-item gst-result-unit gst-result-purchase-rate">
                  <span>FINAL PURCHASE RATE PER PCS</span>
                  <strong>{formatGstCurrency(calculation.perUnitPurchaseRate)}</strong>
                </div>
              </div>
              {Number.isFinite(calculation.marginPercentage) && (
                <div className={`gst-margin-summary${calculation.marginAmountPerPiece < 0 ? ' gst-margin-loss' : ''}`}>
                  <span>
                    Margin vs MRP
                    <small>Based on entered purchase amount ÷ quantity; GST ignored</small>
                  </span>
                  <strong>{formatGstCurrency(calculation.marginAmountPerPiece)} / PCS</strong>
                  <strong>{calculation.marginPercentage.toFixed(2)}%</strong>
                </div>
              )}
              <div className="gst-actions gst-result-actions">
                <button type="button" className="gst-secondary-button" onClick={() => void copySummary()}>
                  <Clipboard size={15} /> Copy Summary
                </button>
                <button type="button" className="gst-secondary-button" onClick={saveCalculation}>
                  <Save size={15} /> Save Calculation
                </button>
                <button type="button" className="gst-primary-button" onClick={onPrint}>
                  <Printer size={15} /> Print Summary
                </button>
              </div>
            </>
          ) : (
            <div className="gst-empty-result">Calculation values will appear here once the inputs are valid.</div>
          )}
        </section>

        <aside className="gst-calculator-card gst-history-card">
          <div className="gst-card-heading">
            <div>
              <h2><History size={17} /> Saved history</h2>
              <p>Stored in this browser only; not sent to ERP records.</p>
            </div>
            <button type="button" className="gst-text-button" onClick={clearHistory} disabled={!history.length}>
              Clear
            </button>
          </div>

          {historyError && <p className="gst-history-error" role="alert">{historyError}</p>}
          {historyStatus && !historyError && <p className="gst-history-status" role="status"><Check size={13} /> {historyStatus}</p>}

          {history.length ? (
            <ul className="gst-history-list">
              {history.map((entry) => (
                <li key={entry.id} className="gst-history-entry">
                  <button type="button" className="gst-history-load" onClick={() => loadCalculation(entry)}>
                    <span>{formatGstCurrency(entry.calculation.finalAmount)} · {entry.calculation.totalQuantity} units</span>
                    <small>{new Date(entry.savedAt).toLocaleString()}</small>
                  </button>
                  <div className="gst-history-actions">
                    <button type="button" aria-label="Load saved calculation" onClick={() => loadCalculation(entry)}>Load</button>
                    <button type="button" aria-label="Print saved calculation" onClick={() => applyPrintEntry(entry)}><Printer size={13} /></button>
                    <button type="button" aria-label="Remove saved calculation" onClick={() => removeHistoryEntry(entry.id)}><Trash2 size={13} /></button>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="gst-history-empty">No saved calculations yet.</p>
          )}
        </aside>
      </div>

      {canCalculate && (
        <article className="gst-calculator-print">
          <header>
            <h1>GST Purchase Calculation</h1>
            <p>Estimate only — this is not a purchase or accounting record.</p>
          </header>
          <dl>
            <div><dt>Bill Total Amount</dt><dd>{formatGstCurrency(calculation.enteredAmount)}</dd></div>
            <div><dt>Amount Type</dt><dd>{amountTypeLabel}</dd></div>
            <div><dt>GST Rate</dt><dd>{calculation.gstPercentage}%</dd></div>
            <div><dt>Basic Amount</dt><dd>{formatGstCurrency(calculation.taxableAmount)}</dd></div>
            {inputs.gstType === GST_CALCULATION_TYPES.SPLIT ? (
              <>
                <div><dt>CGST</dt><dd>{formatGstCurrency(calculation.cgst)}</dd></div>
                <div><dt>SGST</dt><dd>{formatGstCurrency(calculation.sgst)}</dd></div>
              </>
            ) : <div><dt>IGST</dt><dd>{formatGstCurrency(calculation.igst)}</dd></div>}
            <div><dt>Total GST</dt><dd>{formatGstCurrency(calculation.totalGst)}</dd></div>
            <div><dt>GST Per Piece</dt><dd>{formatGstCurrency(calculation.gstPerPiece)}</dd></div>
            <div><dt>Final Bill Amount</dt><dd>{formatGstCurrency(calculation.finalAmount)}</dd></div>
            <div><dt>Total Quantity (PCS)</dt><dd>{calculation.totalQuantity}</dd></div>
            <div><dt>FINAL PURCHASE RATE PER PCS</dt><dd>{formatGstCurrency(calculation.perUnitPurchaseRate)}</dd></div>
            {Number.isFinite(calculation.marginPercentage) && (
              <>
                <div><dt>MRP per PCS</dt><dd>{formatGstCurrency(calculation.mrpPerPiece)}</dd></div>
                <div><dt>Purchase Rate Used For Margin (GST ignored)</dt><dd>{formatGstCurrency(calculation.purchaseRateForMarginPerPiece)}</dd></div>
                <div><dt>Margin per PCS</dt><dd>{formatGstCurrency(calculation.marginAmountPerPiece)}</dd></div>
                <div><dt>Margin (percentage of MRP)</dt><dd>{calculation.marginPercentage.toFixed(2)}%</dd></div>
              </>
            )}
          </dl>
          <footer>Calculation only. No inventory, purchase, or accounting records were created.</footer>
        </article>
      )}
    </section>
  );
}
