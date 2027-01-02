import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ThermalReceipt from './ThermalReceipt';
import { printMeasuredThermalPage } from '../utils/pos/thermalPrintPage';

const thermalStyle = `
  @page { margin: 0; }
  * { box-sizing: border-box; }
  body { margin:0; background:white; color:black; }
  .print-receipt { width:76mm; max-width:100%; margin:0; padding:2mm; font:10px/1.3 monospace; overflow-wrap:anywhere; }
  h2,p { margin:0 0 1px; }
  h2 { font-size:17px; }
  .nm-thermal-lines { display:grid; grid-template-columns:.65fr 1fr 1fr .8fr 1.2fr; gap:3px; text-align:right; font-variant-numeric:tabular-nums; }
  .nm-thermal-summary { display:flex; justify-content:space-between; gap:6px; }
  .nm-thermal-summary strong { text-align:right; }
  .text-center { text-align:center; }
  .uppercase { text-transform:uppercase; }
  .font-bold,.font-black { font-weight:bold; }
  .border-t,.border-y { border-top:1px solid black; }
  .border-b,.border-y { border-bottom:1px solid black; }
  .border-dashed { border-style:dashed; }
  .border-dotted { border-style:dotted; }
  .mt-1,.my-1,.mt-2 { margin-top:3px; }
  .my-1\\.5 { margin:4px 0; }
  .pt-1,.py-1 { padding-top:2px; }
  .pb-1,.py-1 { padding-bottom:2px; }
  .break-inside-avoid { break-inside:avoid; }
  .print-footer-cut { display:none; }
`;

export function openThermalPrintWindow() {
  const popup = window.open('', '_blank', 'popup,width=440,height=690');
  if (!popup) throw new Error('Allow popups for the admin panel to open thermal print.');
  popup.opener = null;
  return popup;
}

export async function printSavedThermalInvoice(orderData, appConfig, pendingWindow) {
  if (!orderData?.order_number || !Array.isArray(orderData.items) || !orderData.items.length) {
    throw new Error('Load the saved invoice before printing.');
  }
  const markup = renderToStaticMarkup(<ThermalReceipt orderData={orderData} appConfig={appConfig} />);
  const popup = pendingWindow ?? openThermalPrintWindow();
  if (popup.closed) throw new Error('The print window was closed.');
  try {
    popup.document.open();
    popup.document.write('<!doctype html><html lang="en"><head><meta charset="utf-8"><title>NM Mart receipt</title><style>'+thermalStyle+'</style></head><body>'+markup+'</body></html>');
    popup.document.close();
    await printMeasuredThermalPage(popup,'.print-receipt');
  } catch (error) {
    popup.close();
    throw error;
  }
}

// These are read-only slips from the persisted bill, not new orders or invoices.
export async function printSavedSaleSlip(invoice, kind) {
  if (!['kot','order'].includes(kind) || !invoice?.order_number || !Array.isArray(invoice.items) || !invoice.items.length) {
    throw new Error('Load the saved bill before printing a slip.');
  }
  const kitchen = kind === 'kot';
  const title = kitchen ? 'Kitchen Order Ticket' : 'Order Slip';
  const markup = renderToStaticMarkup(<main className="print-receipt">
    <h2>{title}</h2><p>NM Mart · Bill {invoice.order_number}</p>
    <p>{kitchen ? 'Kitchen copy · no prices' : 'Order copy · not a tax invoice'}</p>
    <hr />
    {invoice.items.map((item,index)=><div className="nm-thermal-summary break-inside-avoid" key={item.id ?? index}>
      <span>{item.name}</span><strong>× {item.quantity}</strong>
    </div>)}
  </main>);
  const popup = openThermalPrintWindow();
  try {
    popup.document.open();
    popup.document.write('<!doctype html><html lang="en"><head><meta charset="utf-8"><title>NM Mart sale slip</title><style>'+thermalStyle+'</style></head><body>'+markup+'</body></html>');
    popup.document.close();
    await printMeasuredThermalPage(popup,'.print-receipt');
  } catch (error) {
    popup.close();
    throw error;
  }
}
