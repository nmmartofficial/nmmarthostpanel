import { useState } from 'react';
import { supabase } from '../supabase';

const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const rupees = paise => money.format(paise / 100);
const control = 'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm';
const button = 'rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-50';

function parseHundredths(raw) {
  if (!/^\d{1,7}(?:\.\d{1,2})?$/.test(raw)) throw new Error('Use a number with up to 2 decimal places.');
  const [whole, decimals = ''] = raw.split('.');
  return Number(whole) * 100 + Number(decimals.padEnd(2, '0'));
}

export default function OfferCartPreview({ tenant, company }) {
  const [items, setItems] = useState([{ barcode: '', quantity: '1' }]);
  const [offer, setOffer] = useState({ kind: 'percentage', value: '', minimum: '', cap: '' });
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  function change(action) {
    setPreview(null);
    setError('');
    action();
  }
  const updateItem = (i, key, value) => change(() =>
    setItems(rows => rows.map((row, n) => n === i ? { ...row, [key]: value } : row)));
  const updateOffer = (key, value) => change(() => setOffer(o => ({ ...o, [key]: value })));

  async function calculate(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setPreview(null);
    try {
      const { data, error: failure } = await supabase.rpc('admin_offer_cart_preview', {
        p_tenant: tenant, p_company: company,
        p_items: items.map(row => ({ barcode: row.barcode.trim(), quantity: Number(row.quantity) })),
        p_kind: offer.kind, p_value: parseHundredths(offer.value),
        p_min_paise: parseHundredths(offer.minimum || '0'),
        p_cap_paise: offer.cap ? parseHundredths(offer.cap) : null,
      });
      if (failure) throw new Error(failure.code === '22023' ? failure.message
        : 'Preview unavailable. Check administrator access or try again.');
      if (!data || !Array.isArray(data.items) ||
          !['subtotal_paise', 'discount_paise', 'total_paise'].every(key => Number.isSafeInteger(data[key]) && data[key] >= 0)) {
        throw new Error('Could not verify the preview. Try again.');
      }
      setPreview(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not preview the offer.');
    } finally {
      setBusy(false);
    }
  }

  return <details className="mb-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
    <summary className="cursor-pointer font-bold text-slate-950">Sample Cart Preview</summary>
    <p className="my-3 text-sm text-slate-600">
      Try a draft % or ₹ discount using current product prices. This does not save or publish an offer.
      It excludes delivery, wallet credits and other discounts or combos.
    </p>
    <form onSubmit={calculate}>
      <fieldset disabled={busy} className="space-y-3">
        {items.map((row, i) => <div key={i} className="grid grid-cols-1 items-end gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto]">
          <label>Barcode {i + 1}<input required maxLength={64} className={control} value={row.barcode}
            onChange={e => updateItem(i, 'barcode', e.target.value)} /></label>
          <label>Quantity {i + 1}<input type="number" min={1} max={99} step={1} required className={control} value={row.quantity}
            onChange={e => updateItem(i, 'quantity', e.target.value)} /></label>
          {items.length > 1 && <button type="button" className={button} aria-label={'Remove item ' + (i + 1)}
            onClick={() => change(() => setItems(rows => rows.filter((_, n) => n !== i)))}>Remove</button>}
        </div>)}
        <button type="button" className={button} disabled={items.length >= 12}
          onClick={() => change(() => setItems(rows => [...rows, { barcode: '', quantity: '1' }]))}>Add item</button>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          <label>Offer type<select className={control} value={offer.kind} onChange={e => updateOffer('kind', e.target.value)}>
            <option value="percentage">Percentage (%)</option><option value="fixed">Flat amount (₹)</option>
          </select></label>
          <label>{offer.kind === 'percentage' ? 'Discount (%)' : 'Discount (₹)'}
            <input type="number" min="0.01" max={offer.kind === 'percentage' ? 100 : 1000000} step="0.01" required
              className={control} value={offer.value} onChange={e => updateOffer('value', e.target.value)} /></label>
          <label>Minimum cart (₹)<input type="number" min="0" max="1000000" step="0.01"
            className={control} placeholder="0" value={offer.minimum} onChange={e => updateOffer('minimum', e.target.value)} /></label>
          <label>Maximum discount (₹)<input type="number" min="0.01" max="1000000" step="0.01"
            className={control} placeholder="Optional" value={offer.cap} onChange={e => updateOffer('cap', e.target.value)} /></label>
        </div>
        <button type="submit" className="rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">
          {busy ? 'Calculating…' : 'Calculate preview'}
        </button>
      </fieldset>
    </form>
    {error && <p role="alert" className="mt-3 text-sm text-red-800">{error}</p>}
    {preview && <section aria-live="polite" className="mt-4 space-y-2 rounded-xl border bg-slate-50 p-4">
      <ul className="space-y-1 text-sm">{preview.items.map(line => <li key={line.barcode} className="flex flex-wrap justify-between gap-2">
        <span>{line.name} × {line.quantity}</span><span>{rupees(line.line_paise)}</span>
      </li>)}</ul>
      <dl className="grid gap-2 border-t pt-2 text-sm sm:grid-cols-3">
        <div><dt>Items subtotal</dt><dd>{rupees(preview.subtotal_paise)}</dd></div>
        <div><dt>Draft discount</dt><dd>{rupees(preview.discount_paise)}</dd></div>
        <div className="font-bold"><dt>Preview total before delivery</dt><dd>{rupees(preview.total_paise)}</dd></div>
      </dl>
      {!preview.minimum_met && <p className="text-sm text-amber-900">Minimum cart amount not met. No draft discount applied.</p>}
    </section>}
  </details>;
}
