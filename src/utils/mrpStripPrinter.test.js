import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createPrintPages,
  createDefaultDesignSettings,
  DESIGN_POSITION_NUDGE_MM,
  normalizeDesignSettings,
  nudgeDesignPosition,
  fitSalePriceFontPt,
  getPrintPageCount,
  getTotalTagCount,
  normalizePrintProduct,
  validatePrintProduct
} from './mrpStripPrinter.js';

const queueWithTags = (count) => [{ productId: 1, quantity: count }];

test('print pagination allocates twelve positions per page and preserves blanks', () => {
  for (const [tagCount, expectedPages] of [[12, 1], [13, 2], [24, 2], [50, 5]]) {
    const pages = createPrintPages(queueWithTags(tagCount));
    assert.equal(pages.length, expectedPages);
    assert.ok(pages.every((page) => page.length === 12));
    assert.equal(pages.flat().filter(Boolean).length, tagCount);
    assert.equal(pages.flat().filter((tag) => tag === null).length, expectedPages * 12 - tagCount);
    assert.equal(getPrintPageCount(queueWithTags(tagCount)), expectedPages);
  }
});

test('tag totals include quantities across multiple products', () => {
  assert.equal(getTotalTagCount([{ quantity: 2 }, { quantity: 3 }, { quantity: 1 }]), 6);
});

test('sale price stays at 72pt when it fits and shrinks only to fit longer text', () => {
  assert.equal(fitSalePriceFontPt(220, 240), 72);
  assert.equal(fitSalePriceFontPt(300, 240), 57.6);
  assert.throws(() => fitSalePriceFontPt(0, 240), /text width/);
});

test('position arrows nudge by 0.1mm and stop at tag bounds', () => {
  assert.equal(DESIGN_POSITION_NUDGE_MM, 0.1);
  assert.equal(nudgeDesignPosition(0, 1), 0.1);
  assert.equal(nudgeDesignPosition(0, -1), -0.1);
  assert.equal(nudgeDesignPosition(29.9, 1), 30);
  assert.equal(nudgeDesignPosition(-29.9, -1), -30);
  assert.throws(() => nudgeDesignPosition(0, 0), /direction of -1 or 1/);
});

test('default print design is complete and supports validated customization', () => {
  const defaults = createDefaultDesignSettings();
  assert.deepEqual(normalizeDesignSettings(defaults), defaults);

  const customized = normalizeDesignSettings({
    ...defaults,
    salePrice: { ...defaults.salePrice, fontSize: 84, color: '#123456', xMm: 2 },
    productName: { ...defaults.productName, lineHeight: 1.4 },
    mrp: { ...defaults.mrp, strikethrough: false },
    label: { ...defaults.label, widthPercent: 72, heightMm: 6 },
    tag: { ...defaults.tag, leftPercent: 60 }
  });
  assert.equal(customized.salePrice.fontSize, 84);
  assert.equal(customized.salePrice.color, '#123456');
  assert.equal(customized.salePrice.xMm, 2);
  assert.equal(customized.productName.lineHeight, 1.4);
  assert.equal(customized.mrp.strikethrough, false);
  assert.equal(customized.label.widthPercent, 72);
  assert.equal(customized.label.heightMm, 6);
  assert.equal(customized.tag.leftPercent, 60);
});

test('session print designs reject invalid styles instead of applying unsafe values', () => {
  const defaults = createDefaultDesignSettings();
  assert.throws(() => normalizeDesignSettings({
    ...defaults,
    salePrice: { ...defaults.salePrice, fontFamily: 'url(https://example.invalid)' }
  }), /unsupported font family/);
  assert.throws(() => normalizeDesignSettings({
    ...defaults,
    label: { ...defaults.label, backgroundColor: 'red' }
  }), /six-digit hex color/);
  assert.throws(() => normalizeDesignSettings({
    ...defaults,
    tag: { ...defaults.tag, leftPercent: 95 }
  }), /between 20 and 80/);
});

test('product normalization uses existing item and sale-price fields without inventing values', () => {
  assert.deepEqual(normalizePrintProduct({
    id: 'p-1',
    itname: 'Tea',
    barcode: null,
    mrp: null,
    onlinerate: null,
    sale_rate: 14.5
  }), {
    productId: 'p-1',
    name: 'Tea',
    barcode: '',
    mrp: '',
    salePrice: 14.5
  });

  assert.deepEqual(validatePrintProduct({ name: 'Tea', mrp: '', salePrice: null }), {
    name: true,
    mrp: false,
    salePrice: false
  });
  assert.deepEqual(validatePrintProduct({ name: 'Tea', mrp: '20.50', salePrice: '21' }), {
    name: true,
    mrp: true,
    salePrice: true
  });
});

test('sale price prefers the canonical backend field and falls back to known legacy aliases', () => {
  assert.equal(normalizePrintProduct({
    sale_rate: 125,
    onlinerate: 150,
    online_rate: 145
  }).salePrice, 125);
  assert.equal(normalizePrintProduct({ sale_rate: '', onlinerate: 120 }).salePrice, 120);
  assert.equal(normalizePrintProduct({ Rate: 110 }).salePrice, 110);
  assert.equal(normalizePrintProduct({ sale_rate: null, restrate: 100 }).salePrice, 100);
  assert.equal(normalizePrintProduct({ sale_rate: null, onlinerate: '' }).salePrice, '');
});

test('pagination rejects invalid quantities rather than silently printing fewer tags', () => {
  assert.throws(() => createPrintPages([{ quantity: 0 }]), /positive whole number/);
});
