import React from 'react';
import { receiptNumber, receiptTimestamp, savedDiscountPercent, thermalTenderRows } from '../utils/pos/thermalReceiptValues';

const fmt = (value, min = 2, max = 2) => receiptNumber(value)?.toLocaleString('en-IN', {
  minimumFractionDigits: min, maximumFractionDigits: max
}) ?? '—';
const rule = 'my-1.5 border-t border-dashed border-black';
const row = 'nm-thermal-lines grid grid-cols-[0.65fr_1fr_1fr_0.8fr_1.2fr] gap-1 text-right tabular-nums';
const money = v => receiptNumber(v) === null ? '—' : '₹' + fmt(v);

export default function ThermalReceipt({ orderData, appConfig, printable = true }) {
  if (!orderData) return null;
  const items = Array.isArray(orderData.items) ? orderData.items : [];
  const qty = items.reduce((total, item) => total + (receiptNumber(item.quantity ?? item.qty) ?? 0), 0);
  const stamp = receiptTimestamp(orderData.created_at);
  const name = appConfig?.shop_name || appConfig?.store_name || 'NM Mart';
  const address = appConfig?.pos_receipt_address;
  const phone = appConfig?.pos_receipt_phone;
  const taxLabel = orderData.gst_pricing_mode === 'inclusive' ? ' (incl.)' : '';
  const tenders = thermalTenderRows(orderData);
  return (
    <div className={`mx-auto w-full max-w-[76mm] bg-white p-2 font-mono text-[10px] leading-tight text-black ${printable ? 'print-receipt' : ''}`}>
      <div className="break-words text-center">
        <h2 className="mb-1 text-lg font-black uppercase leading-none">{name}</h2>
        {address && <p>{address}</p>}
        {phone && <p>Mob: {phone}</p>}
        {orderData.pos_seller_gstin && <p>GSTIN: {orderData.pos_seller_gstin}</p>}
        {orderData.pos_supply_state && <p>Place of supply: {orderData.pos_supply_state === '09' ? 'Uttar Pradesh (09)' : orderData.pos_supply_state}</p>}
      </div>
      <div className={rule} />
      <div className="break-words">
        <Summary label="BILL NO" value={orderData.order_number || orderData.order_no || '—'} />
        <Summary label="DATE / TIME" value={stamp ? stamp.date + ' ' + stamp.time : '—'} />
        {orderData.customer_name && <p>Customer: {orderData.customer_name}</p>}
      </div>
      <div className={rule} />
      <div className={row+' border-b border-black pb-1 font-black'}>
        <span>QTY</span><span>MRP</span><span>RATE</span><span>DIS%</span><span>AMT</span>
      </div>
      {items.map((item,i) => <div key={item.id ?? i} className="break-inside-avoid border-b border-dotted border-black py-1">
        <p className="break-words font-bold uppercase">{item.name || item.product_name || 'Item'}</p>
        {item.pos_barcode && <p className="break-all text-[9px]">{item.pos_barcode}</p>}
        <div className={row+' break-words'}>
          <span>{fmt(item.quantity ?? item.qty, 0, 3)}</span><span>{fmt(item.pos_mrp)}</span>
          <span>{fmt(item.rate ?? item.price)}</span><span>{fmt(savedDiscountPercent(item), 0, 2)}</span>
          <span>{fmt(item.total)}</span>
        </div>
      </div>)}
      <div className="mt-1 space-y-0.5">
        <Summary label={`ITEMS: ${items.length}`} value={`QTY: ${fmt(qty,0,3)}`} />
        <Summary label="Subtotal" value={money(orderData.subtotal)} />
        {receiptNumber(orderData.discount) > 0 && <Summary label="Discount" value={'−'+money(orderData.discount)} />}
        {(receiptNumber(orderData.delivery_charge) ?? 0) !== 0 && <Summary label="Delivery" value={money(orderData.delivery_charge)} />}
        {[['CGST',orderData.cgst_amount],['SGST',orderData.sgst_amount],['IGST',orderData.igst_amount],['CESS',orderData.cess_amount]].map(([label,value]) =>
          receiptNumber(value) == null ? null : <Summary key={label} label={label+taxLabel} value={money(value)} />)}
        {receiptNumber(orderData.total_gst) != null && <Summary label={'Total GST'+taxLabel} value={money(orderData.total_gst)} />}
        {(receiptNumber(orderData.round_off) ?? 0) !== 0 && <Summary label="Round off" value={money(orderData.round_off)} />}
        <div className="my-1 border-y border-black py-1 text-xs"><Summary label="NET PAYABLE" value={money(orderData.total_amount)} /></div>
        {tenders.map(([label, amount]) => <Summary key={label} label={label} value={money(amount)} />)}
        {orderData.payment_method && <Summary label="Pay mode" value={String(orderData.payment_method).toUpperCase()} />}
        {orderData.payment_status && <Summary label="Payment status" value={String(orderData.payment_status).toUpperCase()} />}
      </div>
      <p className="mt-2 border-t border-dashed border-black pt-1 text-center font-black">THANK YOU! VISIT AGAIN</p>
      {printable && <div className="print-footer-cut" />}
    </div>
  );
}
function Summary({ label, value }) {
  return <div className="nm-thermal-summary flex justify-between gap-2"><span>{label}</span><strong className="text-right tabular-nums">{value}</strong></div>;
}
