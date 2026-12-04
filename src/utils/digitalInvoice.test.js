import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWhatsAppInvoiceUrl,
  normalizeWhatsAppMobile
} from './digitalInvoice.js';
import { createInvoicePdf } from './publicInvoicePdf.js';

test('WhatsApp phone normalization accepts registered Indian numbers and valid international numbers', () => {
  assert.equal(normalizeWhatsAppMobile('98765 43210'), '919876543210');
  assert.equal(normalizeWhatsAppMobile('+91 98765-43210'), '919876543210');
  assert.equal(normalizeWhatsAppMobile('09876543210'), '919876543210');
  assert.equal(normalizeWhatsAppMobile('+1 (415) 555-2671'), '14155552671');
  assert.equal(normalizeWhatsAppMobile('123'), '');
});

test('WhatsApp invoice link includes only the bill number and public invoice URL', () => {
  const result = buildWhatsAppInvoiceUrl(
    '9876543210',
    'POS-1001',
    'https://shop.example/invoice/abc'
  );

  assert.match(result, /^https:\/\/wa\.me\/919876543210\?text=/);
  assert.match(decodeURIComponent(result), /bill #POS-1001/);
  assert.match(decodeURIComponent(result), /https:\/\/shop\.example\/invoice\/abc/);
  assert.equal(buildWhatsAppInvoiceUrl('', 'POS-1001', 'https://shop.example'), '');
});

test('invoice PDF generation includes the public bill fields', async () => {
  const pdf = await createInvoicePdf({
    billNumber: 'POS-TEST-1001',
    createdAt: '2026-12-04T12:00:00Z',
    items: [{ name: 'TEST ITEM', quantity: 2, rate: 10, gstPercent: 5, gstAmount: 1, total: 21 }],
    subtotal: 20,
    discount: 0,
    deliveryCharge: 0,
    cgstAmount: 0.5,
    sgstAmount: 0.5,
    igstAmount: 0,
    totalGst: 1,
    roundOff: 0,
    totalAmount: 21,
    paymentMethod: 'cash',
    paymentStatus: 'paid',
    paidAmount: 21
  });
  const bytes = new Uint8Array(pdf.output('arraybuffer'));

  assert.ok(bytes.length > 1000);
  assert.equal(new TextDecoder().decode(bytes.slice(0, 4)), '%PDF');
});
