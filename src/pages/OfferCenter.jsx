import { useEffect, useState } from 'react';
import { supabase } from '../supabase';
import OfferCartPreview from './OfferCartPreview';

const states = [
  ['in_window', 'In date window'], ['scheduled', 'Scheduled'], ['inactive', 'Inactive'],
  ['ended', 'Ended'], ['exhausted', 'Usage limit reached'], ['invalid', 'Invalid dates']
];

function isSummary(value) {
  return ['coupons', 'combos', 'offers'].every(kind =>
    states.every(([key]) => Number.isSafeInteger(value?.[kind]?.[key]) && value[kind][key] >= 0));
}

export default function OfferCenter({ tenant, company, openCoupons, openFlash }) {
  const [request, setRequest] = useState(0);
  const [result, setResult] = useState(null);
  useEffect(() => {
    let cancelled = false;
    setResult(null);
    async function refresh() {
      try {
        if (!tenant || !company) throw new Error('Missing store');
        const { data, error } = await supabase.rpc('admin_offer_center_summary', {
          p_tenant: tenant, p_company: company
        });
        if (error || !isSummary(data)) throw error || new Error('Unexpected response');
        if (!cancelled) setResult({ data });
      } catch {
        if (!cancelled) setResult({ error: true });
      }
    }
    void refresh();
    return () => { cancelled = true; };
  }, [tenant, company, request]);

  const links = [
    ['coupons', 'Coupons', 'Manage codes, order minimums and usage limits.', openCoupons,
      'Open Coupon Master'],
    ['combos', 'Combo Offers', 'Manage fixed-price product bundles in the existing combo editor.',
      () => document.getElementById('offer-center-combos')?.scrollIntoView({ block: 'start' }), 'Go to Combo Offers'],
    ['offers', 'Offer Master', 'Manage existing offer rules, including Buy X Get Y and discounts.',
      () => document.getElementById('offer-center-rules')?.scrollIntoView({ block: 'start' }), 'Go to Offer Master'],
    ['flash', 'Flash Sale', 'Open the App Studio tool to schedule the app’s flash sale display.',
      openFlash, 'Open Flash Sale'],
  ];

  return <>
  <section aria-labelledby="offer-center-heading" className="mb-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 id="offer-center-heading" className="text-xl font-bold text-slate-950">Offer Center</h1>
        <p className="mt-1 text-sm text-slate-600">Manage offers from one place for {company}.</p>
      </div>
      <button type="button" className="rounded-lg border px-3 py-2 text-sm font-semibold text-slate-800"
        disabled={!result} onClick={() => setRequest(n => n + 1)}>Refresh offer counts</button>
    </div>
    {!result && <p role="status" className="mt-3 text-sm text-slate-600">Loading live offer counts…</p>}
    {result?.error && <p role="alert" className="mt-3 text-sm text-amber-900">
      Live offer counts are unavailable. Your existing editors are still available where permitted.
    </p>}
    <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {links.map(([kind, title, description, open, action]) => <article key={kind}
        className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-slate-50 p-4">
        <h2 className="font-semibold text-slate-950">{title}</h2>
        <p className="text-sm text-slate-600">{description}</p>
        {result?.data?.[kind] && <dl className="grid grid-cols-2 gap-1 text-sm">
          {states.filter(([key], index) => index < 4 || result.data[kind][key] > 0).map(([key, label]) =>
            <div key={key}><dt className="text-xs text-slate-600">{label}</dt><dd className="font-bold">{result.data[kind][key]}</dd></div>)}
        </dl>}
        {open && <button type="button" onClick={open}
          className="mt-auto self-start rounded-lg bg-blue-700 px-3 py-2 text-left text-sm font-semibold text-white">{action}</button>}
      </article>)}
    </div>
    <p className="mt-3 text-xs text-slate-600">Counts show saved rules and schedules, not checkout eligibility. Existing app, website and POS rules are unchanged.</p>
  </section>
  <OfferCartPreview tenant={tenant} company={company} />
  </>;
}
