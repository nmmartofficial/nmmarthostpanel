import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createPrintPages,
  createDefaultDesignCollection,
  createDefaultDesignSettings,
  createNmMartDesignSettings,
  DESIGN_POSITION_NUDGE_MM,
  DEFAULT_DESIGN_ID,
  MAX_PRINT_ELEMENT_SIZE,
  getDividerPositionLimits,
  normalizeDesignSettings,
  normalizeDesignCollection,
  updateDesignAndCellDesigns,
  moveDesignPositionByPixels,
  nudgeDesignPosition,
  fitSalePriceFontPt,
  calculateDiscountPercent,
  getPrintTagDimensions,
  getPrintLayoutInfo,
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

test('compact layouts paginate at 24 and 30 tags without adding blank tag products', () => {
  const queue = queueWithTags(31);
  for (const [layout, tagsPerPage] of [['compact24', 24], ['compact30', 30]]) {
    const pages = createPrintPages(queue, layout);
    assert.equal(pages.length, 2);
    assert.deepEqual(pages.map((page) => page.length), [tagsPerPage, 31 - tagsPerPage]);
    assert.equal(pages.flat().filter(Boolean).length, 31);
    assert.equal(pages.flat().filter((tag) => tag === null).length, 0);
    assert.equal(getPrintPageCount(queue, layout), 2);
  }
});

test('custom grids fit their selected A4 page and preserve each complete table page', () => {
  const examples = [
    { rows: 1, columns: 2, width: 60, height: 30 },
    { rows: 2, columns: 2, width: 60, height: 30 },
    { rows: 2, columns: 3, width: 60, height: 30 },
    { rows: 3, columns: 4, width: 48, height: 50 },
    { rows: 4, columns: 6, width: 32, height: 35 },
    { rows: 5, columns: 6, width: 32, height: 25 }
  ];
  examples.forEach(({ rows, columns, width, height }) => {
    const grid = {
      ...createDefaultDesignSettings().customGrid,
      rows,
      columns,
      columnWidthMm: width,
      rowHeightMm: height,
      horizontalGapMm: 1,
      verticalGapMm: 1
    };
    const layout = getPrintLayoutInfo('custom', grid);
    assert.equal(layout.tagsPerPage, rows * columns);
    assert.equal(layout.fits, true);
    assert.deepEqual(getPrintTagDimensions('custom', {}, grid), {
      widthMm: width,
      heightMm: height
    });
    const tablePages = createPrintPages(queueWithTags(rows * columns + 1), 'custom', grid);
    assert.deepEqual(tablePages.map((page) => page.length), [rows * columns, 1]);
  });

  const queue = queueWithTags(31);
  const grid = { ...createDefaultDesignSettings().customGrid, rows: 2, columns: 3 };
  const pages = createPrintPages(queue, 'custom', grid);
  assert.deepEqual(pages.map((page) => page.length), [6, 6, 6, 6, 6, 1]);
  assert.equal(getPrintPageCount(queue, 'custom', grid), 6);
  assert.equal(pages.flat().length, 31);
});

test('custom grid fit warnings report printable-area overflow for portrait and landscape pages', () => {
  const portrait = getPrintLayoutInfo('custom', {
    ...createDefaultDesignSettings().customGrid,
    rows: 5,
    columns: 6,
    columnWidthMm: 40,
    rowHeightMm: 60,
    horizontalGapMm: 2,
    verticalGapMm: 2
  });
  assert.equal(portrait.orientation, 'portrait');
  assert.equal(portrait.fits, false);
  assert.ok(portrait.overflowWidthMm > 0);
  assert.ok(portrait.overflowHeightMm > 0);

  const landscape = getPrintLayoutInfo('custom', {
    ...createDefaultDesignSettings().customGrid,
    pageSize: 'a4Landscape',
    rows: 2,
    columns: 4,
    columnWidthMm: 60,
    rowHeightMm: 70
  });
  assert.equal(landscape.orientation, 'landscape');
  assert.equal(landscape.fits, true);
});

test('custom table offsets persist and report overflow when moved beyond printable bounds', () => {
  const grid = {
    ...createDefaultDesignSettings().customGrid,
    rows: 2,
    columns: 2,
    columnWidthMm: 60,
    rowHeightMm: 30,
    horizontalGapMm: 2,
    verticalGapMm: 2,
    tableOffsetXmm: 100,
    tableOffsetYmm: 230
  };
  const normalized = normalizeDesignSettings({
    ...createDefaultDesignSettings(),
    customGrid: grid
  });
  const layout = getPrintLayoutInfo('custom', normalized.customGrid);

  assert.equal(normalized.customGrid.tableOffsetXmm, 100);
  assert.equal(normalized.customGrid.tableOffsetYmm, 230);
  assert.equal(layout.fits, false);
  assert.ok(layout.overflowWidthMm > 0);
  assert.ok(layout.overflowHeightMm > 0);
});

test('design elements accept sizes and positions above the former editor caps', () => {
  const defaults = createDefaultDesignSettings();
  const normalized = normalizeDesignSettings({
    ...defaults,
    salePrice: { ...defaults.salePrice, fontSize: 160, xMm: 40 },
    tag: { ...defaults.tag, borderWidthMm: 3, widthMm: 300 },
    customLines: [{ id: 'long-divider', lengthMm: 300, widthMm: 3 }],
    customTexts: [{ id: 'large-text', text: 'Large', fontSize: 120, xMm: 40 }]
  });

  assert.equal(normalized.salePrice.fontSize, 160);
  assert.equal(normalized.salePrice.xMm, 40);
  assert.equal(normalized.tag.borderWidthMm, 3);
  assert.equal(normalized.tag.widthMm, 300);
  assert.equal(normalized.customLines[0].lengthMm, 300);
  assert.equal(normalized.customTexts[0].fontSize, 120);
  assert.equal(normalized.customTexts[0].xMm, 40);
});

test('global design edits update overridden custom-grid cells while preserving unrelated cell styles', () => {
  const design = createNmMartDesignSettings();
  const firstCell = normalizeDesignSettings({
    ...design,
    nmMart: { ...design.nmMart, brandFontSize: 9, brandColor: '#123456' }
  });
  const secondCell = normalizeDesignSettings({
    ...design,
    nmMart: { ...design.nmMart, brandFontSize: 12, brandColor: '#654321' }
  });
  const withCells = normalizeDesignSettings({
    ...design,
    customGrid: {
      ...design.customGrid,
      rows: 1,
      columns: 2,
      cellDesigns: { 0: firstCell, 1: secondCell }
    }
  });
  const updated = updateDesignAndCellDesigns(withCells, (current) => normalizeDesignSettings({
    ...current,
    nmMart: { ...current.nmMart, brandFontSize: 100 }
  }));

  assert.equal(updated.nmMart.brandFontSize, 100);
  assert.equal(updated.customGrid.cellDesigns[0].nmMart.brandFontSize, 100);
  assert.equal(updated.customGrid.cellDesigns[1].nmMart.brandFontSize, 100);
  assert.equal(updated.customGrid.cellDesigns[0].nmMart.brandColor, '#123456');
  assert.equal(updated.customGrid.cellDesigns[1].nmMart.brandColor, '#654321');
});

test('A4 layout cells keep exact printable dimensions and cap custom sizes to the selected cell', () => {
  assert.deepEqual(getPrintTagDimensions('legacy12'), { widthMm: 143.5, heightMm: 33.333333 });
  assert.deepEqual(getPrintTagDimensions('compact24'), { widthMm: 66, heightMm: 35 });
  assert.deepEqual(getPrintTagDimensions('compact30'), { widthMm: 66, heightMm: 27.8 });
  assert.deepEqual(getPrintTagDimensions('compact30', { widthMm: 70, heightMm: 29 }), {
    widthMm: 66,
    heightMm: 27.8
  });
  assert.deepEqual(getPrintTagDimensions('compact24', { widthMm: 60, heightMm: 28 }), {
    widthMm: 60,
    heightMm: 28
  });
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

test('divider movement reaches the design bounds and stops without wrapping', () => {
  const limits = getDividerPositionLimits(66, 29);
  assert.deepEqual(limits, { x: 33, y: 14.5 });
  assert.equal(getDividerPositionLimits(65.3, 29).x, 32.7);
  assert.equal(nudgeDesignPosition(32.9, 1, limits.x), 33);
  assert.equal(nudgeDesignPosition(33, 1, limits.x), 33);
  assert.equal(nudgeDesignPosition(-33, -1, limits.x), -33);
  assert.equal(nudgeDesignPosition(40, -1, limits.x), 39.9);
  assert.equal(nudgeDesignPosition(40, 1, limits.x), 40);
  assert.deepEqual(
    moveDesignPositionByPixels(32, 0, 100, 0, 1, limits.x, limits.y),
    { x: 33, y: 0 }
  );
  assert.deepEqual(
    moveDesignPositionByPixels(40, 0, -10, 0, 1, limits.x, limits.y),
    { x: 37.4, y: 0 }
  );
});

test('divider positions can reach the full tag dimensions and remain preserved when resizing', () => {
  const design = createNmMartDesignSettings();
  const wideDesign = normalizeDesignSettings({
    ...design,
    tag: { ...design.tag, widthMm: 66 },
    nmMart: { ...design.nmMart, headerDividerXmm: 33 }
  });
  assert.equal(wideDesign.nmMart.headerDividerXmm, 33);

  const resizedDesign = normalizeDesignSettings({
    ...wideDesign,
    tag: { ...wideDesign.tag, widthMm: 50 }
  });
  assert.equal(resizedDesign.nmMart.headerDividerXmm, 33);
});

test('preview placement converts pointer movement to millimeters and clamps at tag bounds', () => {
  assert.deepEqual(moveDesignPositionByPixels(0, 0, 10, -10, 1), { x: 2.6, y: -2.6 });
  assert.deepEqual(moveDesignPositionByPixels(0, 0, 10, -10, 0.5), { x: 5.3, y: -5.3 });
  assert.deepEqual(moveDesignPositionByPixels(29, -29, 100, -100, 1), { x: 30, y: -30 });
  assert.throws(
    () => moveDesignPositionByPixels(0, 0, 10, 10, 0),
    /positive scale/
  );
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
    tag: { ...defaults.tag, leftPercent: 60, widthMm: 65, heightMm: 28 }
  });
  assert.equal(customized.salePrice.fontSize, 84);
  assert.equal(customized.salePrice.color, '#123456');
  assert.equal(customized.salePrice.xMm, 2);
  assert.equal(customized.productName.lineHeight, 1.4);
  assert.equal(customized.mrp.strikethrough, false);
  assert.equal(customized.label.widthPercent, 72);
  assert.equal(customized.label.heightMm, 6);
  assert.equal(customized.tag.leftPercent, 60);
  assert.equal(customized.tag.widthMm, 65);
  assert.equal(customized.tag.heightMm, 28);
  assert.equal(createNmMartDesignSettings().templateId, 'nmMart');
  assert.equal(createNmMartDesignSettings().nmMart.backgroundColor, '#FFFFFF');
  assert.equal(createNmMartDesignSettings().nmMart.brandText, 'NM MART PRICE');
});

test('legacy designs retain their supported elements and hide formerly unsupported defaults', () => {
  const legacyClassic = createDefaultDesignSettings();
  delete legacyClassic.elementSchemaVersion;
  legacyClassic.visibility = Object.fromEntries(
    Object.keys(legacyClassic.visibility).map((field) => [field, true])
  );
  delete legacyClassic.visibility.discount;
  const normalizedClassic = normalizeDesignSettings(legacyClassic);
  assert.equal(normalizedClassic.elementSchemaVersion, 1);
  assert.equal(normalizedClassic.visibility.salePrice, true);
  assert.equal(normalizedClassic.visibility.label, true);
  assert.equal(normalizedClassic.visibility.barcode, false);
  assert.equal(normalizedClassic.visibility.brand, false);
  assert.equal(normalizedClassic.visibility.discount, false);

  const legacyNmMart = createNmMartDesignSettings();
  delete legacyNmMart.elementSchemaVersion;
  legacyNmMart.visibility = Object.fromEntries(
    Object.keys(legacyNmMart.visibility).map((field) => [field, true])
  );
  delete legacyNmMart.visibility.discount;
  const normalizedNmMart = normalizeDesignSettings(legacyNmMart);
  assert.equal(normalizedNmMart.visibility.barcode, true);
  assert.equal(normalizedNmMart.visibility.saving, true);
  assert.equal(normalizedNmMart.visibility.label, false);
  assert.equal(normalizedNmMart.visibility.disclaimer, false);
});

test('discount percentage uses MRP and sale price then rounds to the nearest whole percent', () => {
  assert.equal(calculateDiscountPercent(100, 85), 15);
  assert.equal(calculateDiscountPercent(100, 89.25), 11);
  assert.equal(calculateDiscountPercent(100, 89.51), 10);
  assert.equal(calculateDiscountPercent(100, 100), null);
  assert.equal(calculateDiscountPercent(100, 105), null);
  assert.equal(calculateDiscountPercent(0, 0), null);
  assert.equal(calculateDiscountPercent('invalid', 85), null);
});

test('NM MART text styles and transform settings normalize independently', () => {
  const defaults = createNmMartDesignSettings();
  const customized = normalizeDesignSettings({
    ...defaults,
    tag: { ...defaults.tag, backgroundColor: '#123456' },
    nmMart: {
      ...defaults.nmMart,
      backgroundColor: '#123456',
      brandColor: '#123456',
      barcodeFontSize: 9,
      barcodeRotationDeg: 90,
      barcodeFlipX: true,
      qrSizeMm: 10,
      packColor: '#654321',
      savingLabel: 'You save',
      savingFontWeight: 700
    }
  });

  assert.equal(customized.nmMart.brandColor, '#123456');
  assert.equal(customized.nmMart.backgroundColor, '#FFFFFF');
  assert.equal(customized.tag.backgroundColor, '#FFFFFF');
  assert.equal(customized.nmMart.barcodeFontSize, 9);
  assert.equal(customized.nmMart.barcodeRotationDeg, 90);
  assert.equal(customized.nmMart.barcodeFlipX, true);
  assert.equal(customized.nmMart.qrSizeMm, 10);
  assert.equal(customized.nmMart.packColor, '#654321');
  assert.equal(customized.nmMart.savingLabel, 'You save');
  assert.equal(customized.nmMart.savingFontWeight, 700);
  assert.deepEqual(normalizeDesignSettings(customized), customized);

  assert.throws(() => normalizeDesignSettings({
    ...defaults,
    nmMart: { ...defaults.nmMart, brandRotationDeg: 181 }
  }), /between -180 and 180/);
  assert.throws(() => normalizeDesignSettings({
    ...defaults,
    nmMart: { ...defaults.nmMart, barcodeFlipX: 'true' }
  }), /on or off/);
});

test('saved design collections retain the original design and normalize custom designs independently', () => {
  const original = createDefaultDesignCollection();
  const customSettings = {
    ...createNmMartDesignSettings(),
    customTexts: [{ id: 'offer', text: 'SPECIAL OFFER' }],
    nmMart: { ...createNmMartDesignSettings().nmMart, backgroundColor: '#123456' }
  };
  const normalized = normalizeDesignCollection({
    ...original,
    activeDesignId: 'custom-a',
    defaultDesignId: DEFAULT_DESIGN_ID,
    designs: [
      ...original.designs,
      { id: 'custom-a', name: 'Yellow custom', layoutId: 'compact30', settings: customSettings },
      { id: 'legacy-custom', name: 'Legacy custom', settings: createDefaultDesignSettings() }
    ]
  });

  assert.equal(normalized.designs.find((design) => design.id === DEFAULT_DESIGN_ID).settings.templateId, 'classic');
  assert.equal(normalized.designs.find((design) => design.id === 'custom-a').settings.nmMart.backgroundColor, '#FFFFFF');
  assert.deepEqual(normalized.designs.find((design) => design.id === 'custom-a').settings.customTexts.map((item) => item.text), ['SPECIAL OFFER']);
  assert.deepEqual(normalized.designs.find((design) => design.id === DEFAULT_DESIGN_ID).settings.customTexts, []);
  assert.equal(normalized.designs.find((design) => design.id === 'custom-a').layoutId, 'compact30');
  assert.equal(normalized.designs.find((design) => design.id === 'legacy-custom').layoutId, 'legacy12');
  assert.equal(normalizeDesignCollection(normalized).designs.length, 4);
  assert.throws(() => normalizeDesignCollection({
    ...original,
    designs: [...original.designs, {
      id: 'invalid-layout',
      name: 'Invalid layout',
      layoutId: 'unknown-layout',
      settings: createDefaultDesignSettings()
    }]
  }), /supported print layout/);
});

test('existing NM MART divider rows can be removed independently', () => {
  const normalized = normalizeDesignSettings({
    ...createNmMartDesignSettings(),
    nmMart: {
      ...createNmMartDesignSettings().nmMart,
      headerDividerVisible: false,
      footerDividerVisible: true,
      headerDividerLengthMm: 200,
      footerDividerLengthMm: 200
    }
  });
  assert.equal(normalized.nmMart.headerDividerVisible, false);
  assert.equal(normalized.nmMart.footerDividerVisible, true);
  assert.equal(normalized.nmMart.headerDividerLengthMm, 200);
  assert.equal(normalized.nmMart.footerDividerLengthMm, 200);
  assert.throws(() => normalizeDesignSettings({
    ...createNmMartDesignSettings(),
    nmMart: { ...createNmMartDesignSettings().nmMart, footerDividerLengthMm: MAX_PRINT_ELEMENT_SIZE + 0.1 }
  }), /Bottom divider length must be between 1 and 1000\./);
});

test('custom divider lines survive normalization with independent angle and size', () => {
 const normalized = normalizeDesignSettings({
   ...createDefaultDesignSettings(),
   customLines: [{
     id: 'divider-a',
     color: '#123456',
     widthMm: 1,
     lengthMm: 200,
     xMm: 3,
     yMm: -2,
     rotationDeg: 35
   }]
 });
 assert.deepEqual(normalized.customLines, [{
   id: 'divider-a',
   color: '#123456',
   widthMm: 1,
   lengthMm: 200,
   xMm: 3,
   yMm: -2,
   rotationDeg: 35
 }]);
 assert.throws(() => normalizeDesignSettings({
   ...createDefaultDesignSettings(),
   customLines: [{ ...normalized.customLines[0], lengthMm: MAX_PRINT_ELEMENT_SIZE + 0.1 }]
 }), /Divider line length must be between 1 and 1000\./);
});

test('multiple custom text elements retain independent content, styling, visibility, and positions', () => {
  const design = createDefaultDesignSettings();
  const normalized = normalizeDesignSettings({
    ...design,
    customTexts: [
      { id: 'offer', text: 'SPECIAL OFFER', fontSize: 12, color: '#123456', xMm: 4, yMm: -2 },
      { id: 'unit', text: 'Pack of 2', fontWeight: 500, align: 'left', visible: false, xMm: -3, yMm: 5 }
    ]
  });
  assert.equal(normalized.customTexts.length, 2);
  assert.deepEqual(normalized.customTexts[0], {
    id: 'offer',
    text: 'SPECIAL OFFER',
    fontSize: 12,
    fontFamily: 'Arial',
    fontWeight: 700,
    color: '#123456',
    align: 'center',
    xMm: 4,
    yMm: -2,
    rotationDeg: 0,
    flipX: false,
    flipY: false,
    visible: true
  });
  assert.equal(normalized.customTexts[1].visible, false);
  assert.equal(normalized.customTexts[1].text, 'Pack of 2');
  assert.throws(() => normalizeDesignSettings({
    ...design,
    customTexts: [{ id: 'bad-size', text: 'Too large', fontSize: MAX_PRINT_ELEMENT_SIZE + 1 }]
  }), /Custom text font size must be between 1 and 1000\./);
});

test('custom page and individual cell designs survive normalization independently', () => {
  const design = createNmMartDesignSettings();
  const secondCellDesign = {
    ...createDefaultDesignSettings(),
    salePrice: { ...createDefaultDesignSettings().salePrice, color: '#123456' }
  };
  const normalized = normalizeDesignSettings({
    ...design,
    customGrid: {
      ...design.customGrid,
      pageSize: 'custom',
      pageWidthMm: 250,
      pageHeightMm: 320,
      rows: 2,
      columns: 2,
      cellDesigns: { 1: secondCellDesign }
    }
  });
  assert.equal(normalized.customGrid.pageWidthMm, 250);
  assert.equal(normalized.customGrid.pageHeightMm, 320);
  assert.equal(normalized.customGrid.cellDesigns[1].salePrice.color, '#123456');
  assert.equal(normalized.customGrid.cellDesigns[0], undefined);
  assert.equal(getPrintLayoutInfo('custom', normalized.customGrid).fits, true);
  assert.deepEqual(getPrintTagDimensions('custom', { widthMm: 20, heightMm: 20 }, normalized.customGrid), {
    widthMm: normalized.customGrid.columnWidthMm,
    heightMm: normalized.customGrid.rowHeightMm
  });
  assert.deepEqual(normalizeDesignSettings(normalized), normalized);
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
    packSize: '',
    mrp: '',
    salePrice: 14.5
  });

  assert.equal(normalizePrintProduct({ pack_size: '500 g', unit_name: 'Kg' }).packSize, '500 g');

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

test('MRP tags use the configured Item Master sale offer without discounting an already discounted rate twice', () => {
  assert.equal(normalizePrintProduct({ mrp:100, sale_rate:100, discount_percent:30 }).salePrice,70);
  assert.equal(normalizePrintProduct({ mrp:'149', sale_rate:'149', discount_pct:'33' }).salePrice,100);
  assert.equal(normalizePrintProduct({ mrp:100, sale_rate:0, discperc:20 }).salePrice,80);
  assert.equal(normalizePrintProduct({ mrp:100, sale_rate:65, discount_percent:30 }).salePrice,65);
  assert.equal(normalizePrintProduct({ mrp:100, sale_rate:100, discount_percent:0 }).salePrice,100);
  assert.equal(normalizePrintProduct({ mrp:100, sale_rate:100, discount_percent:200 }).salePrice,100);
});
