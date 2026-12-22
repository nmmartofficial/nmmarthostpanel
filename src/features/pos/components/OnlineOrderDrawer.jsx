import React from 'react';
import CounterDialog from './CounterDialog';

const formatMoney = amount => amount == null || !Number.isFinite(Number(amount)) ? '—'
  : Number(amount).toLocaleString('en-IN', { style: 'currency', currency: 'INR' });

export default function OnlineOrderDrawer({ orders = [], onClose, ordersHref, loading = false, error }) {
  return <CounterDialog wide title="Online Orders · existing orders" onClose={onClose}>
    <div className="space-y-3 p-4">
      <p className="text-sm text-slate-600">These orders already exist. Manage fulfillment in Orders; this list never creates a new sale or takes payment.</p>
      {error && <p role="alert" className="text-sm font-semibold text-red-800">{error}</p>}
      {loading && <p role="status" className="text-sm">Loading orders…</p>}
      {!error && !loading && orders.length === 0 && <p className="rounded-lg bg-slate-50 p-3 text-sm">No open online orders found.</p>}
      {orders.length > 0 && <div className="max-h-[55vh] overflow-auto rounded-lg border">
        <table className="w-full text-left text-sm">
          <thead className="sticky top-0 bg-blue-50"><tr><th className="p-2">Order</th><th className="p-2">Status</th><th className="p-2">Payment</th><th className="p-2">Total</th></tr></thead>
          <tbody>{orders.map(order => <tr key={order.id} className="border-t">
            <td className="p-2 font-bold">{order.order_number || order.order_no || order.id}</td>
            <td className="p-2">{String(order.order_status ?? order.status).replaceAll('_',' ')}</td>
            <td className="p-2">{order.payment_status || 'Not recorded'}</td>
            <td className="p-2 whitespace-nowrap">{formatMoney(order.total_amount ?? order.total)}</td>
          </tr>)}</tbody>
        </table>
      </div>}
      {ordersHref && <a href={ordersHref} target="_blank" rel="noopener noreferrer"
        className="inline-flex min-h-11 items-center rounded-lg bg-blue-800 px-4 text-sm font-bold text-white">Open Orders for fulfillment ↗</a>}
    </div>
  </CounterDialog>;
}
