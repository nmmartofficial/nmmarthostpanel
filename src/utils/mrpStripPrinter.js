import {appDiscount,appPrice} from '../pages/Inventory/validSaleRate.js';

export const PRINT_TAGS_PER_PAGE = 12;
export const DESIGN_POSITION_NUDGE_MM = 0.1;
export const PRINT_PAGE_MARGIN_MM = 5;
export const CUSTOM_GRID_MIN_TAG_MM = 5;
export const MAX_PRINT_ELEMENT_SIZE = 1000;
export const PRINT_LAYOUTS = {
  legacy12: { id: 'legacy12', label: '12 tags · 2 × 6 · A4 landscape', columns: 2, rows: 6, tagsPerPage: 12, orientation: 'landscape', pageWidthMm: 297, pageHeightMm: 210, printableWidthMm: 287, printableHeightMm: 200, tagWidthMm: 143.5, tagHeightMm: 33.333333, horizontalGapMm: 0, verticalGapMm: 0 },
  compact24: { id: 'compact24', label: '24 tags · 3 × 8 · A4 portrait', columns: 3, rows: 8, tagsPerPage: 24, orientation: 'portrait', pageWidthMm: 210, pageHeightMm: 297, printableWidthMm: 200, printableHeightMm: 287, tagWidthMm: 66, tagHeightMm: 35, horizontalGapMm: 1, verticalGapMm: 1 },
  compact30: { id: 'compact30', label: '30 tags · 3 × 10 · A4 portrait', columns: 3, rows: 10, tagsPerPage: 30, orientation: 'portrait', pageWidthMm: 210, pageHeightMm: 297, printableWidthMm: 200, printableHeightMm: 287, tagWidthMm: 66, tagHeightMm: 27.8, horizontalGapMm: 1, verticalGapMm: 1 },
  custom: { id: 'custom', label: 'Custom table / grid', columns: 1, rows: 2, tagsPerPage: 2, orientation: 'portrait', pageWidthMm: 210, pageHeightMm: 297, printableWidthMm: 200, printableHeightMm: 287, tagWidthMm: 60, tagHeightMm: 30, horizontalGapMm: 2, verticalGapMm: 2 }
};
export const DEFAULT_PRINT_LAYOUT = 'legacy12';
export const DEFAULT_DESIGN_ID = 'classic-default';
export const NM_MART_DESIGN_ID = 'nm-mart-price';
export const DESIGN_COLLECTION_VERSION = 2;
export const DESIGN_FONT_FAMILIES = [
  'Arial',
  'Arial Black',
  'Bookman Old Style',
  'Courier New',
  'Georgia',
  'Tahoma',
  'Times New Roman',
  'Verdana'
];
export const DESIGN_FONT_WEIGHTS = [400, 500, 600, 700, 800, 900];
export const DESIGN_ALIGNMENTS = ['left', 'center', 'right'];

export const createDefaultDesignSettings = () => ({
  elementSchemaVersion: 1,
  templateId: 'classic',
  customLines: [],
  customTexts: [],
  layers: {
    salePrice: 10,
    productName: 10,
    packSize: 10,
    barcode: 10,
    qr: 10,
    mrp: 10,
    saving: 10,
    discount: 10,
    brand: 10,
    label: 10,
    disclaimer: 10
  },
  customGrid: {
    pageSize: 'a4Portrait',
    pageWidthMm: 210,
    pageHeightMm: 297,
    tableOffsetXmm: 0,
    tableOffsetYmm: 0,
    rows: 1,
    columns: 2,
    rowHeightMm: 30,
    columnWidthMm: 60,
    horizontalGapMm: 2,
    verticalGapMm: 2,
    alignment: 'center',
    cellDesigns: {}
  },
  salePrice: {
    fontSize: 72,
    fontFamily: 'Bookman Old Style',
    fontWeight: 900,
    color: '#E51B23',
    xMm: 0,
    yMm: 0,
    align: 'left',
    letterSpacingPx: -2,
    rotationDeg: 0,
    flipX: false,
    flipY: false
  },
  discount: {
    fontSize: 7,
    fontFamily: 'Arial',
    fontWeight: 800,
    color: '#B91C1C',
    align: 'center',
    xMm: 0,
    yMm: 0,
    rotationDeg: 0,
    flipX: false,
    flipY: false
  },
  productName: {
    fontSize: 11,
    fontFamily: 'Arial',
    fontWeight: 900,
    color: '#111827',
    align: 'center',
    xMm: 0,
    yMm: 0,
    lineHeight: 1.08,
    rotationDeg: 0,
    flipX: false,
    flipY: false
  },
  mrp: {
    fontSize: 9,
    fontFamily: 'Arial',
    color: '#166534',
    fontWeight: 800,
    strikethrough: true,
    xMm: 0,
    yMm: 0,
    align: 'center',
    labelText: 'MRP',
    rotationDeg: 0,
    flipX: false,
    flipY: false
  },
  label: {
    backgroundColor: '#FACC15',
    color: '#111827',
    fontSize: 7.5,
    fontFamily: 'Arial',
    fontWeight: 700,
    widthPercent: 58,
    heightMm: 5.5,
    xMm: 0,
    yMm: 0,
    text: 'EVERYDAY LOW PRICE',
    rotationDeg: 0,
    flipX: false,
    flipY: false
  },
  disclaimer: {
    fontSize: 7.5,
    fontFamily: 'Arial',
    fontWeight: 400,
    color: '#374151',
    xMm: 0,
    yMm: 0,
    align: 'left',
    text: '(Final Price On The Product)',
    rotationDeg: 0,
    flipX: false,
    flipY: false
  },
  tag: {
    borderColor: '#111111',
    borderWidthMm: 0.2,
    paddingMm: 1,
    spacingMm: 0,
    leftPercent: 50,
    backgroundColor: '#FFFFFF',
    widthMm: 0,
    heightMm: 0
  },
  nmMart: {
    backgroundColor: '#FFFFFF',
    textColor: '#111111',
    dividerColor: '#111111',
    dividerWidthMm: 0.45,
    headerDividerVisible: true,
    footerDividerVisible: true,
    headerDividerLengthMm: 100,
    headerDividerRotationDeg: 0,
    headerDividerXmm: 0,
    headerDividerYmm: 0,
    footerDividerLengthMm: 100,
    footerDividerRotationDeg: 0,
    footerDividerXmm: 0,
    footerDividerYmm: 0,
    brandText: 'NM MART PRICE',
    brandColor: '#111111',
    brandFontSize: 9,
    brandFontWeight: 900,
    brandFontFamily: 'Arial',
    brandRotationDeg: 0,
    brandFlipX: false,
    brandFlipY: false,
    brandXmm: 0,
    brandYmm: 0,
    barcodeColor: '#111111',
    barcodeFontSize: 7,
    barcodeFontWeight: 900,
    barcodeFontFamily: 'Arial',
    barcodeRotationDeg: 0,
    barcodeFlipX: false,
    barcodeFlipY: false,
    barcodeXmm: 0,
    barcodeYmm: 0,
    qrSizeMm: 8,
    qrRotationDeg: 0,
    qrFlipX: false,
    qrFlipY: false,
    qrXmm: 0,
    qrYmm: 0,
    packColor: '#111111',
    packFontSize: 7,
    packFontWeight: 700,
    packFontFamily: 'Arial',
    packRotationDeg: 0,
    packFlipX: false,
    packFlipY: false,
    packXmm: 0,
    packYmm: 0,
    savingLabel: 'Save',
    savingColor: '#111111',
    savingFontSize: 8,
    savingFontWeight: 800,
    savingFontFamily: 'Arial',
    savingRotationDeg: 0,
    savingFlipX: false,
    savingFlipY: false,
    savingXmm: 0,
    savingYmm: 0
  },
  visibility: {
    salePrice: true,
    productName: true,
    packSize: false,
    barcode: false,
    qr: false,
    mrp: true,
    saving: false,
    discount: false,
    brand: false,
    label: true,
    disclaimer: true
  }
});

export const createNmMartDesignSettings = () => ({
  ...createDefaultDesignSettings(),
  templateId: 'nmMart',
  visibility: {
    salePrice: true,
    productName: true,
    packSize: true,
    barcode: true,
    qr: true,
    mrp: true,
    saving: true,
    discount: false,
    brand: true,
    label: false,
    disclaimer: false
  },
  salePrice: {
    ...createDefaultDesignSettings().salePrice,
    fontSize: 32,
    fontFamily: 'Arial Black',
    fontWeight: 900,
    color: '#111111',
    align: 'center',
    letterSpacingPx: 0
  },
  productName: {
    ...createDefaultDesignSettings().productName,
    fontSize: 8,
    fontWeight: 800
  },
  mrp: {
    ...createDefaultDesignSettings().mrp,
    fontSize: 7.5,
    color: '#111111'
  },
  tag: {
    ...createDefaultDesignSettings().tag,
    borderWidthMm: 0.45,
    paddingMm: 1
  }
});

export const createBlankDesignSettings = () => ({
  ...createNmMartDesignSettings(),
  visibility: {
    salePrice: false,
    productName: false,
    packSize: false,
    barcode: false,
    qr: false,
    mrp: false,
    saving: false,
    discount: false,
    brand: false,
    label: false,
    disclaimer: false
  }
});

export const createDefaultDesignCollection = () => ({
  schemaVersion: DESIGN_COLLECTION_VERSION,
  activeDesignId: DEFAULT_DESIGN_ID,
  defaultDesignId: DEFAULT_DESIGN_ID,
  designs: [
    { id: DEFAULT_DESIGN_ID, name: 'Original 12-tag design', builtIn: true, layoutId: DEFAULT_PRINT_LAYOUT, settings: createDefaultDesignSettings() },
    { id: NM_MART_DESIGN_ID, name: 'NM MART PRICE', builtIn: true, layoutId: DEFAULT_PRINT_LAYOUT, settings: createNmMartDesignSettings() }
  ]
});

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isValidColor = (value) => typeof value === 'string' && /^#[\da-f]{6}$/i.test(value);

const validateNumber = (value, label, min, max) => {
  const number = Number(value);
  if (!Number.isFinite(number) || number < min || number > max) {
    throw new RangeError(`${label} must be between ${min} and ${max}.`);
  }
  return number;
};

const validateColor = (value, label) => {
  if (!isValidColor(value)) throw new TypeError(`${label} must be a six-digit hex color.`);
  return value.toUpperCase();
};

const validateText = (value, label, maxLength) => {
  if (typeof value !== 'string' || value.length > maxLength) {
    throw new TypeError(`${label} must be text with at most ${maxLength} characters.`);
  }
  return value.trim();
};

const validateAlignment = (value, label) => {
  if (!DESIGN_ALIGNMENTS.includes(value)) throw new TypeError(`${label} has an unsupported alignment.`);
  return value;
};

const validateFontFamily = (value, label) => {
  if (!DESIGN_FONT_FAMILIES.includes(value)) throw new TypeError(`${label} has an unsupported font family.`);
  return value;
};

const validateFontWeight = (value, label) => {
  const weight = Number(value);
  if (!DESIGN_FONT_WEIGHTS.includes(weight)) throw new TypeError(`${label} has an unsupported font weight.`);
  return weight;
};

const validateBoolean = (value, label) => {
  if (typeof value !== 'boolean') throw new TypeError(`${label} must be on or off.`);
  return value;
};

export const getDividerPositionLimits = (tagWidthMm, tagHeightMm) => {
  if (![tagWidthMm, tagHeightMm].every(Number.isFinite) || tagWidthMm < 0 || tagHeightMm < 0) {
    throw new TypeError('Divider movement bounds require non-negative tag dimensions.');
  }
  return {
    x: Math.ceil(tagWidthMm * 5) / 10,
    y: Math.ceil(tagHeightMm * 5) / 10
  };
};

const normalizeDesignSettingsBase = (value) => {
  if (!isPlainObject(value)) throw new TypeError('Print design settings must be an object.');
  const defaults = createDefaultDesignSettings();
  const section = (name) => {
    if (value[name] !== undefined && !isPlainObject(value[name])) {
      throw new TypeError(`${name} design settings must be an object.`);
    }
    return { ...defaults[name], ...(value[name] || {}) };
  };

  const salePrice = section('salePrice');
  const discount = section('discount');
  const productName = section('productName');
  const mrp = section('mrp');
  const label = section('label');
  const disclaimer = section('disclaimer');
  const tag = section('tag');
  const tagWidthMm = validateNumber(tag.widthMm, 'Tag width', 0, MAX_PRINT_ELEMENT_SIZE);
  const tagHeightMm = validateNumber(tag.heightMm, 'Tag height', 0, MAX_PRINT_ELEMENT_SIZE);
  const maximumDividerPositionLimits = getDividerPositionLimits(MAX_PRINT_ELEMENT_SIZE, MAX_PRINT_ELEMENT_SIZE);
  const nmMart = section('nmMart');
  const templateId = value.templateId ?? defaults.templateId;
  const layers = section('layers');
  if (value.visibility !== undefined && !isPlainObject(value.visibility)) {
    throw new TypeError('visibility design settings must be an object.');
  }
  const templateVisibilityDefaults = templateId === 'nmMart'
    ? createNmMartDesignSettings().visibility
    : defaults.visibility;
  const visibility = { ...templateVisibilityDefaults, ...(value.visibility || {}) };
  if (value.elementSchemaVersion !== 1) {
    const unsupportedLegacyElements = templateId === 'nmMart'
      ? ['label', 'disclaimer']
      : ['packSize', 'barcode', 'qr', 'saving', 'brand'];
    unsupportedLegacyElements.forEach((field) => { visibility[field] = false; });
  }
  const customLines = Array.isArray(value.customLines)
    ? value.customLines.slice(0, 20).map((line, index) => {
        if (!isPlainObject(line)) throw new TypeError('Custom divider lines must be objects.');
        return {
          id: typeof line.id === 'string' && line.id.trim() ? line.id : `line-${index + 1}`,
          color: validateColor(line.color ?? '#111111', 'Divider line color'),
          widthMm: validateNumber(line.widthMm ?? 0.45, 'Divider line thickness', 0.1, MAX_PRINT_ELEMENT_SIZE),
          lengthMm: validateNumber(line.lengthMm ?? 30, 'Divider line length', 1, MAX_PRINT_ELEMENT_SIZE),
          xMm: validateNumber(line.xMm ?? 0, 'Divider line X position', -maximumDividerPositionLimits.x, maximumDividerPositionLimits.x),
          yMm: validateNumber(line.yMm ?? 0, 'Divider line Y position', -maximumDividerPositionLimits.y, maximumDividerPositionLimits.y),
          rotationDeg: validateNumber(line.rotationDeg ?? 0, 'Divider line rotation', -180, 180)
        };
      })
    : [];
  const customTexts = Array.isArray(value.customTexts)
    ? value.customTexts.map((item, index) => {
        if (!isPlainObject(item)) throw new TypeError('Custom text elements must be objects.');
        return {
          id: typeof item.id === 'string' && item.id.trim() ? item.id : `text-${index + 1}`,
          text: validateText(item.text ?? 'Text', 'Custom text', 100),
          fontSize: validateNumber(item.fontSize ?? 8, 'Custom text font size', 1, MAX_PRINT_ELEMENT_SIZE),
          fontFamily: validateFontFamily(item.fontFamily ?? 'Arial', 'Custom text'),
          fontWeight: validateFontWeight(item.fontWeight ?? 700, 'Custom text'),
          color: validateColor(item.color ?? '#111111', 'Custom text color'),
          align: validateAlignment(item.align ?? 'center', 'Custom text'),
          xMm: validateNumber(item.xMm ?? 0, 'Custom text X position', -MAX_PRINT_ELEMENT_SIZE / 2, MAX_PRINT_ELEMENT_SIZE / 2),
          yMm: validateNumber(item.yMm ?? 0, 'Custom text Y position', -MAX_PRINT_ELEMENT_SIZE / 2, MAX_PRINT_ELEMENT_SIZE / 2),
          rotationDeg: validateNumber(item.rotationDeg ?? 0, 'Custom text rotation', -180, 180),
          flipX: validateBoolean(item.flipX ?? false, 'Custom text horizontal flip'),
          flipY: validateBoolean(item.flipY ?? false, 'Custom text vertical flip'),
          visible: validateBoolean(item.visible ?? true, 'Custom text visibility')
        };
      })
    : [];

  if (!['classic', 'nmMart'].includes(value.templateId ?? defaults.templateId)) {
    throw new TypeError('The selected price tag template is unsupported.');
  }
  if (typeof mrp.strikethrough !== 'boolean') {
    throw new TypeError('MRP strikethrough must be on or off.');
  }
  for (const field of Object.keys(defaults.visibility)) {
    if (typeof visibility[field] !== 'boolean') {
      throw new TypeError(`${field} visibility must be on or off.`);
    }
  }

  return {
    elementSchemaVersion: 1,
    templateId,
    customLines,
    customTexts,
    layers: Object.fromEntries(
      Object.keys(defaults.layers).map((field) => [
        field,
        validateNumber(layers[field], `${field} layer order`, 0, 100)
      ])
    ),
    salePrice: {
      fontSize: validateNumber(salePrice.fontSize, 'Sale price font size', 1, MAX_PRINT_ELEMENT_SIZE),
      fontFamily: validateFontFamily(salePrice.fontFamily, 'Sale price'),
      fontWeight: validateFontWeight(salePrice.fontWeight, 'Sale price'),
      color: validateColor(salePrice.color, 'Sale price color'),
      xMm: validateNumber(salePrice.xMm, 'Sale price X position', -MAX_PRINT_ELEMENT_SIZE / 2, MAX_PRINT_ELEMENT_SIZE / 2),
      yMm: validateNumber(salePrice.yMm, 'Sale price Y position', -MAX_PRINT_ELEMENT_SIZE / 2, MAX_PRINT_ELEMENT_SIZE / 2),
      align: validateAlignment(salePrice.align, 'Sale price'),
      letterSpacingPx: validateNumber(salePrice.letterSpacingPx, 'Sale price letter spacing', -10, 20),
      rotationDeg: validateNumber(salePrice.rotationDeg, 'Sale price rotation', -180, 180),
      flipX: validateBoolean(salePrice.flipX, 'Sale price horizontal flip'),
      flipY: validateBoolean(salePrice.flipY, 'Sale price vertical flip')
    },
    discount: {
      fontSize: validateNumber(discount.fontSize, 'Discount font size', 1, MAX_PRINT_ELEMENT_SIZE),
      fontFamily: validateFontFamily(discount.fontFamily, 'Discount'),
      fontWeight: validateFontWeight(discount.fontWeight, 'Discount'),
      color: validateColor(discount.color, 'Discount color'),
      align: validateAlignment(discount.align, 'Discount'),
      xMm: validateNumber(discount.xMm, 'Discount X position', -MAX_PRINT_ELEMENT_SIZE / 2, MAX_PRINT_ELEMENT_SIZE / 2),
      yMm: validateNumber(discount.yMm, 'Discount Y position', -MAX_PRINT_ELEMENT_SIZE / 2, MAX_PRINT_ELEMENT_SIZE / 2),
      rotationDeg: validateNumber(discount.rotationDeg, 'Discount rotation', -180, 180),
      flipX: validateBoolean(discount.flipX, 'Discount horizontal flip'),
      flipY: validateBoolean(discount.flipY, 'Discount vertical flip')
    },
    productName: {
      fontSize: validateNumber(productName.fontSize, 'Product name font size', 1, MAX_PRINT_ELEMENT_SIZE),
      fontFamily: validateFontFamily(productName.fontFamily, 'Product name'),
      fontWeight: validateFontWeight(productName.fontWeight, 'Product name'),
      color: validateColor(productName.color, 'Product name color'),
      align: validateAlignment(productName.align, 'Product name'),
      xMm: validateNumber(productName.xMm, 'Product name X position', -MAX_PRINT_ELEMENT_SIZE / 2, MAX_PRINT_ELEMENT_SIZE / 2),
      yMm: validateNumber(productName.yMm, 'Product name Y position', -MAX_PRINT_ELEMENT_SIZE / 2, MAX_PRINT_ELEMENT_SIZE / 2),
      lineHeight: validateNumber(productName.lineHeight, 'Product name line spacing', 0.7, 2.5),
      rotationDeg: validateNumber(productName.rotationDeg, 'Product name rotation', -180, 180),
      flipX: validateBoolean(productName.flipX, 'Product name horizontal flip'),
      flipY: validateBoolean(productName.flipY, 'Product name vertical flip')
    },
    mrp: {
      fontSize: validateNumber(mrp.fontSize, 'MRP font size', 1, MAX_PRINT_ELEMENT_SIZE),
      fontFamily: validateFontFamily(mrp.fontFamily, 'MRP'),
      color: validateColor(mrp.color, 'MRP color'),
      fontWeight: validateFontWeight(mrp.fontWeight, 'MRP'),
      strikethrough: mrp.strikethrough,
      xMm: validateNumber(mrp.xMm, 'MRP X position', -MAX_PRINT_ELEMENT_SIZE / 2, MAX_PRINT_ELEMENT_SIZE / 2),
      yMm: validateNumber(mrp.yMm, 'MRP Y position', -MAX_PRINT_ELEMENT_SIZE / 2, MAX_PRINT_ELEMENT_SIZE / 2),
      align: validateAlignment(mrp.align, 'MRP'),
      labelText: validateText(mrp.labelText, 'MRP label', 20),
      rotationDeg: validateNumber(mrp.rotationDeg, 'MRP rotation', -180, 180),
      flipX: validateBoolean(mrp.flipX, 'MRP horizontal flip'),
      flipY: validateBoolean(mrp.flipY, 'MRP vertical flip')
    },
    label: {
      backgroundColor: validateColor(label.backgroundColor, 'Label background color'),
      color: validateColor(label.color, 'Label text color'),
      fontSize: validateNumber(label.fontSize, 'Label font size', 1, MAX_PRINT_ELEMENT_SIZE),
      fontFamily: validateFontFamily(label.fontFamily, 'Label'),
      fontWeight: validateFontWeight(label.fontWeight, 'Label'),
      widthPercent: validateNumber(label.widthPercent, 'Label width', 10, 100),
      heightMm: validateNumber(label.heightMm, 'Label height', 0.1, MAX_PRINT_ELEMENT_SIZE),
      xMm: validateNumber(label.xMm, 'Label X position', -MAX_PRINT_ELEMENT_SIZE / 2, MAX_PRINT_ELEMENT_SIZE / 2),
      yMm: validateNumber(label.yMm, 'Label Y position', -MAX_PRINT_ELEMENT_SIZE / 2, MAX_PRINT_ELEMENT_SIZE / 2),
      text: validateText(label.text, 'Label text', 100),
      rotationDeg: validateNumber(label.rotationDeg, 'Label rotation', -180, 180),
      flipX: validateBoolean(label.flipX, 'Label horizontal flip'),
      flipY: validateBoolean(label.flipY, 'Label vertical flip')
    },
    disclaimer: {
      fontSize: validateNumber(disclaimer.fontSize, 'Disclaimer font size', 1, MAX_PRINT_ELEMENT_SIZE),
      fontFamily: validateFontFamily(disclaimer.fontFamily, 'Disclaimer'),
      fontWeight: validateFontWeight(disclaimer.fontWeight, 'Disclaimer'),
      color: validateColor(disclaimer.color, 'Disclaimer color'),
      xMm: validateNumber(disclaimer.xMm, 'Disclaimer X position', -MAX_PRINT_ELEMENT_SIZE / 2, MAX_PRINT_ELEMENT_SIZE / 2),
      yMm: validateNumber(disclaimer.yMm, 'Disclaimer Y position', -MAX_PRINT_ELEMENT_SIZE / 2, MAX_PRINT_ELEMENT_SIZE / 2),
      align: validateAlignment(disclaimer.align, 'Disclaimer'),
      text: validateText(disclaimer.text, 'Disclaimer text', 100),
      rotationDeg: validateNumber(disclaimer.rotationDeg, 'Disclaimer rotation', -180, 180),
      flipX: validateBoolean(disclaimer.flipX, 'Disclaimer horizontal flip'),
      flipY: validateBoolean(disclaimer.flipY, 'Disclaimer vertical flip')
    },
    tag: {
      borderColor: validateColor(tag.borderColor, 'Tag border color'),
      borderWidthMm: validateNumber(tag.borderWidthMm, 'Tag border thickness', 0.1, MAX_PRINT_ELEMENT_SIZE),
      paddingMm: validateNumber(tag.paddingMm, 'Tag internal padding', 0, MAX_PRINT_ELEMENT_SIZE),
      spacingMm: validateNumber(tag.spacingMm, 'Tag element spacing', 0, MAX_PRINT_ELEMENT_SIZE),
      leftPercent: validateNumber(tag.leftPercent, 'Left section proportion', 20, 80),
      backgroundColor: '#FFFFFF',
      widthMm: tagWidthMm,
      heightMm: tagHeightMm
    },
    nmMart: {
      backgroundColor: '#FFFFFF',
      textColor: validateColor(nmMart.textColor, 'NM MART text color'),
      dividerColor: validateColor(nmMart.dividerColor, 'NM MART divider color'),
      dividerWidthMm: validateNumber(nmMart.dividerWidthMm, 'Divider thickness', 0.1, MAX_PRINT_ELEMENT_SIZE),
      headerDividerVisible: validateBoolean(nmMart.headerDividerVisible, 'Top divider visibility'),
      footerDividerVisible: validateBoolean(nmMart.footerDividerVisible, 'Bottom divider visibility'),
      headerDividerLengthMm: validateNumber(nmMart.headerDividerLengthMm, 'Top divider length', 1, MAX_PRINT_ELEMENT_SIZE),
      headerDividerRotationDeg: validateNumber(nmMart.headerDividerRotationDeg, 'Top divider rotation', -180, 180),
      headerDividerXmm: validateNumber(nmMart.headerDividerXmm, 'Top divider X position', -maximumDividerPositionLimits.x, maximumDividerPositionLimits.x),
      headerDividerYmm: validateNumber(nmMart.headerDividerYmm, 'Top divider Y position', -maximumDividerPositionLimits.y, maximumDividerPositionLimits.y),
      footerDividerLengthMm: validateNumber(nmMart.footerDividerLengthMm, 'Bottom divider length', 1, MAX_PRINT_ELEMENT_SIZE),
      footerDividerRotationDeg: validateNumber(nmMart.footerDividerRotationDeg, 'Bottom divider rotation', -180, 180),
      footerDividerXmm: validateNumber(nmMart.footerDividerXmm, 'Bottom divider X position', -maximumDividerPositionLimits.x, maximumDividerPositionLimits.x),
      footerDividerYmm: validateNumber(nmMart.footerDividerYmm, 'Bottom divider Y position', -maximumDividerPositionLimits.y, maximumDividerPositionLimits.y),
      brandText: validateText(nmMart.brandText, 'Brand heading', 60),
      brandColor: validateColor(nmMart.brandColor, 'Brand heading color'),
      brandFontSize: validateNumber(nmMart.brandFontSize, 'Brand heading font size', 1, MAX_PRINT_ELEMENT_SIZE),
      brandFontWeight: validateFontWeight(nmMart.brandFontWeight, 'Brand heading'),
      brandFontFamily: validateFontFamily(nmMart.brandFontFamily, 'Brand heading'),
      brandRotationDeg: validateNumber(nmMart.brandRotationDeg, 'Brand heading rotation', -180, 180),
      brandFlipX: validateBoolean(nmMart.brandFlipX, 'Brand heading horizontal flip'),
      brandFlipY: validateBoolean(nmMart.brandFlipY, 'Brand heading vertical flip'),
      brandXmm: validateNumber(nmMart.brandXmm, 'Brand heading X position', -MAX_PRINT_ELEMENT_SIZE / 2, MAX_PRINT_ELEMENT_SIZE / 2),
      brandYmm: validateNumber(nmMart.brandYmm, 'Brand heading Y position', -MAX_PRINT_ELEMENT_SIZE / 2, MAX_PRINT_ELEMENT_SIZE / 2),
      barcodeColor: validateColor(nmMart.barcodeColor, 'Barcode text color'),
      barcodeFontSize: validateNumber(nmMart.barcodeFontSize, 'Barcode text font size', 1, MAX_PRINT_ELEMENT_SIZE),
      barcodeFontWeight: validateFontWeight(nmMart.barcodeFontWeight, 'Barcode text'),
      barcodeFontFamily: validateFontFamily(nmMart.barcodeFontFamily, 'Barcode text'),
      barcodeRotationDeg: validateNumber(nmMart.barcodeRotationDeg, 'Barcode rotation', -180, 180),
      barcodeFlipX: validateBoolean(nmMart.barcodeFlipX, 'Barcode horizontal flip'),
      barcodeFlipY: validateBoolean(nmMart.barcodeFlipY, 'Barcode vertical flip'),
      barcodeXmm: validateNumber(nmMart.barcodeXmm, 'Barcode X position', -MAX_PRINT_ELEMENT_SIZE / 2, MAX_PRINT_ELEMENT_SIZE / 2),
      barcodeYmm: validateNumber(nmMart.barcodeYmm, 'Barcode Y position', -MAX_PRINT_ELEMENT_SIZE / 2, MAX_PRINT_ELEMENT_SIZE / 2),
      qrSizeMm: validateNumber(nmMart.qrSizeMm, 'QR code size', 1, MAX_PRINT_ELEMENT_SIZE),
      qrRotationDeg: validateNumber(nmMart.qrRotationDeg, 'QR code rotation', -180, 180),
      qrFlipX: validateBoolean(nmMart.qrFlipX, 'QR code horizontal flip'),
      qrFlipY: validateBoolean(nmMart.qrFlipY, 'QR code vertical flip'),
      qrXmm: validateNumber(nmMart.qrXmm, 'QR X position', -MAX_PRINT_ELEMENT_SIZE / 2, MAX_PRINT_ELEMENT_SIZE / 2),
      qrYmm: validateNumber(nmMart.qrYmm, 'QR Y position', -MAX_PRINT_ELEMENT_SIZE / 2, MAX_PRINT_ELEMENT_SIZE / 2),
      packColor: validateColor(nmMart.packColor, 'Pack size color'),
      packFontSize: validateNumber(nmMart.packFontSize, 'Pack size font size', 1, MAX_PRINT_ELEMENT_SIZE),
      packFontWeight: validateFontWeight(nmMart.packFontWeight, 'Pack size'),
      packFontFamily: validateFontFamily(nmMart.packFontFamily, 'Pack size'),
      packRotationDeg: validateNumber(nmMart.packRotationDeg, 'Pack size rotation', -180, 180),
      packFlipX: validateBoolean(nmMart.packFlipX, 'Pack size horizontal flip'),
      packFlipY: validateBoolean(nmMart.packFlipY, 'Pack size vertical flip'),
      packXmm: validateNumber(nmMart.packXmm, 'Pack size X position', -MAX_PRINT_ELEMENT_SIZE / 2, MAX_PRINT_ELEMENT_SIZE / 2),
      packYmm: validateNumber(nmMart.packYmm, 'Pack size Y position', -MAX_PRINT_ELEMENT_SIZE / 2, MAX_PRINT_ELEMENT_SIZE / 2),
      savingLabel: validateText(nmMart.savingLabel, 'Saving label', 20),
      savingColor: validateColor(nmMart.savingColor, 'Saving amount color'),
      savingFontSize: validateNumber(nmMart.savingFontSize, 'Saving amount font size', 1, MAX_PRINT_ELEMENT_SIZE),
      savingFontWeight: validateFontWeight(nmMart.savingFontWeight, 'Saving amount'),
      savingFontFamily: validateFontFamily(nmMart.savingFontFamily, 'Saving amount'),
      savingRotationDeg: validateNumber(nmMart.savingRotationDeg, 'Saving amount rotation', -180, 180),
      savingFlipX: validateBoolean(nmMart.savingFlipX, 'Saving amount horizontal flip'),
      savingFlipY: validateBoolean(nmMart.savingFlipY, 'Saving amount vertical flip'),
      savingXmm: validateNumber(nmMart.savingXmm, 'Saving X position', -MAX_PRINT_ELEMENT_SIZE / 2, MAX_PRINT_ELEMENT_SIZE / 2),
      savingYmm: validateNumber(nmMart.savingYmm, 'Saving Y position', -MAX_PRINT_ELEMENT_SIZE / 2, MAX_PRINT_ELEMENT_SIZE / 2)
    },
    visibility: Object.fromEntries(
      Object.keys(defaults.visibility).map((field) => [field, visibility[field]])
    )
  };
};

const normalizeCustomGridSettings = (value, defaults = createDefaultDesignSettings().customGrid) => {
  if (!isPlainObject(value)) throw new TypeError('Custom table settings must be an object.');
  const pageSize = value.pageSize ?? defaults.pageSize;
  if (!['a4Portrait', 'a4Landscape', 'custom'].includes(pageSize)) {
    throw new TypeError('Select A4 portrait, A4 landscape, or a custom page size.');
  }
  const pageWidthMm = pageSize === 'a4Portrait'
    ? 210
    : pageSize === 'a4Landscape'
      ? 297
      : validateNumber(value.pageWidthMm ?? defaults.pageWidthMm, 'Custom page width', 50, MAX_PRINT_ELEMENT_SIZE);
  const pageHeightMm = pageSize === 'a4Portrait'
    ? 297
    : pageSize === 'a4Landscape'
      ? 210
      : validateNumber(value.pageHeightMm ?? defaults.pageHeightMm, 'Custom page height', 50, MAX_PRINT_ELEMENT_SIZE);
  const printableWidthMm = pageWidthMm - PRINT_PAGE_MARGIN_MM * 2;
  const printableHeightMm = pageHeightMm - PRINT_PAGE_MARGIN_MM * 2;
  const rows = validateNumber(value.rows ?? defaults.rows, 'Grid rows', 1, Math.floor(printableHeightMm / CUSTOM_GRID_MIN_TAG_MM));
  const columns = validateNumber(value.columns ?? defaults.columns, 'Grid columns', 1, Math.floor(printableWidthMm / CUSTOM_GRID_MIN_TAG_MM));
  if (!Number.isInteger(rows) || !Number.isInteger(columns)) {
    throw new TypeError('Grid row and column counts must be whole numbers.');
  }
  const cellDesigns = value.cellDesigns ?? defaults.cellDesigns;
  if (!isPlainObject(cellDesigns)) throw new TypeError('Per-cell designs must be an object.');
  const normalizedCellDesigns = {};
  const maximumCellCount = Math.floor((1000 - PRINT_PAGE_MARGIN_MM * 2) / CUSTOM_GRID_MIN_TAG_MM) ** 2;
  Object.entries(cellDesigns).forEach(([cellId, cellDesign]) => {
    const index = Number(cellId);
    if (!Number.isInteger(index) || index < 0 || index >= maximumCellCount) {
      throw new RangeError(`Per-cell design index ${cellId} is outside the printable page capacity.`);
    }
    normalizedCellDesigns[index] = normalizeDesignSettingsBase(cellDesign);
  });
  const alignment = value.alignment ?? defaults.alignment;
  if (!['left', 'center', 'right'].includes(alignment)) {
    throw new TypeError('Table alignment must be left, center, or right.');
  }
  const tableOffsetXmm = validateNumber(
    value.tableOffsetXmm ?? defaults.tableOffsetXmm,
    'Table horizontal position',
    -pageWidthMm,
    pageWidthMm
  );
  const tableOffsetYmm = validateNumber(
    value.tableOffsetYmm ?? defaults.tableOffsetYmm,
    'Table vertical position',
    -pageHeightMm,
    pageHeightMm
  );
  return {
    pageSize,
    pageWidthMm,
    pageHeightMm,
    tableOffsetXmm,
    tableOffsetYmm,
    rows,
    columns,
    rowHeightMm: validateNumber(value.rowHeightMm ?? defaults.rowHeightMm, 'Tag height', 1, MAX_PRINT_ELEMENT_SIZE),
    columnWidthMm: validateNumber(value.columnWidthMm ?? defaults.columnWidthMm, 'Tag width', 1, MAX_PRINT_ELEMENT_SIZE),
    horizontalGapMm: validateNumber(value.horizontalGapMm ?? defaults.horizontalGapMm, 'Horizontal tag gap', 0, MAX_PRINT_ELEMENT_SIZE),
    verticalGapMm: validateNumber(value.verticalGapMm ?? defaults.verticalGapMm, 'Vertical tag gap', 0, MAX_PRINT_ELEMENT_SIZE),
    alignment,
    cellDesigns: normalizedCellDesigns
  };
};

export const normalizeDesignSettings = (value) => {
  const settings = normalizeDesignSettingsBase(value);
  return {
    ...settings,
    customGrid: normalizeCustomGridSettings(value.customGrid ?? createDefaultDesignSettings().customGrid)
  };
};

export const updateDesignAndCellDesigns = (value, updateDesign) => {
  const settings = normalizeDesignSettings(value);
  const updatedBase = normalizeDesignSettings(updateDesign(settings));
  const cellDesigns = Object.fromEntries(
    Object.entries(settings.customGrid.cellDesigns).map(([cellId, cellDesign]) => {
      const currentCell = normalizeDesignSettings({
        ...settings,
        ...cellDesign,
        customGrid: settings.customGrid
      });
      return [cellId, normalizeDesignSettings(updateDesign(currentCell))];
    })
  );
  return normalizeDesignSettings({
    ...updatedBase,
    customGrid: { ...updatedBase.customGrid, cellDesigns }
  });
};

export const normalizeDesignCollection = (value) => {
  const builtIns = createDefaultDesignCollection();
  if (!isPlainObject(value) || value.schemaVersion !== DESIGN_COLLECTION_VERSION || !Array.isArray(value.designs)) {
    throw new TypeError('Saved price tag designs have an unsupported format.');
  }

  const designsById = new Map(builtIns.designs.map((design) => [design.id, design]));
  value.designs.forEach((design) => {
    if (!isPlainObject(design) || typeof design.id !== 'string' || !design.id.trim()) {
      throw new TypeError('Every saved price tag design must have an ID.');
    }
    if ([DEFAULT_DESIGN_ID, NM_MART_DESIGN_ID].includes(design.id)) return;
    const name = String(design.name || '').trim();
    if (!name || name.length > 60) throw new TypeError('Saved design names must be 1 to 60 characters.');
    const layoutId = design.layoutId ?? DEFAULT_PRINT_LAYOUT;
    if (typeof layoutId !== 'string' || !Object.prototype.hasOwnProperty.call(PRINT_LAYOUTS, layoutId)) {
      throw new TypeError('Saved designs must use a supported print layout.');
    }
    designsById.set(design.id, {
      id: design.id,
      name,
      builtIn: false,
      layoutId,
      settings: normalizeDesignSettings(design.settings)
    });
  });

  const designs = [...designsById.values()];
  const validIds = new Set(designs.map((design) => design.id));
  const activeDesignId = validIds.has(value.activeDesignId) ? value.activeDesignId : DEFAULT_DESIGN_ID;
  const defaultDesignId = validIds.has(value.defaultDesignId) ? value.defaultDesignId : DEFAULT_DESIGN_ID;
  return {
    schemaVersion: DESIGN_COLLECTION_VERSION,
    activeDesignId,
    defaultDesignId,
    designs
  };
};

export const nudgeDesignPosition = (position, direction, limit = 30) => {
  if (!Number.isFinite(position) || ![-1, 1].includes(direction) || !Number.isFinite(limit) || limit < 0) {
    throw new TypeError('Position nudges require a finite position, direction of -1 or 1, and non-negative limit.');
  }
  const nextPosition = position + direction * DESIGN_POSITION_NUDGE_MM;
  if (position > limit) return direction < 0 ? Number(Math.max(limit, nextPosition).toFixed(1)) : position;
  if (position < -limit) return direction > 0 ? Number(Math.min(-limit, nextPosition).toFixed(1)) : position;
  return Number(Math.max(-limit, Math.min(limit, nextPosition)).toFixed(1));
};

export const moveDesignPositionByPixels = (xMm, yMm, deltaXPx, deltaYPx, previewScale, xLimit = 30, yLimit = xLimit) => {
  if (![xMm, yMm, deltaXPx, deltaYPx, previewScale, xLimit, yLimit].every(Number.isFinite) || previewScale <= 0 || xLimit < 0 || yLimit < 0) {
    throw new TypeError('Preview movement requires finite positions, pointer deltas, positive limits, and a positive scale.');
  }
  const millimetersPerPixel = 25.4 / (96 * previewScale);
  const clamp = (position, delta, limit) => {
    const nextPosition = position + delta;
    if (position > limit) return delta < 0 ? Number(Math.max(limit, nextPosition).toFixed(1)) : position;
    if (position < -limit) return delta > 0 ? Number(Math.min(-limit, nextPosition).toFixed(1)) : position;
    return Number(Math.max(-limit, Math.min(limit, nextPosition)).toFixed(1));
  };
  const deltaX = deltaXPx * millimetersPerPixel;
  const deltaY = deltaYPx * millimetersPerPixel;
  return {
    x: clamp(xMm, deltaX, xLimit),
    y: clamp(yMm, deltaY, yLimit)
  };
};

export const getProductSalePrice = (product = {}) => {
  let backendRate='';
  for (const field of ['sale_rate', 'onlinerate', 'online_rate', 'Rate', 'restrate']) {
    const value = product[field];
    if (value !== null && value !== undefined && String(value).trim() !== '') {
      backendRate=value; break;
    }
  }
  const mrp=Number(product.mrp), rate=Number(backendRate), discount=appDiscount(product);
  // Follow the Item Master's App Price rule. A backend sale rate already below
  // MRP is authoritative; the percentage must not be applied a second time.
  if (Number.isFinite(mrp) && mrp>0 && discount>0 && discount<100 &&
      (!(rate>0) || rate>=mrp)) {
    const appRate=appPrice({...product,sale_rate:backendRate});
    if(Number.isFinite(appRate) && appRate>0) return appRate;
  }
  return backendRate;
};

export const normalizePrintProduct = (product = {}) => ({
  productId: product.id,
  name: String(product.name || product.itname || product.print_name || product.itnameprint || '').trim(),
  barcode: product.barcode === null || product.barcode === undefined ? '' : String(product.barcode).trim(),
  packSize: String(
    product.pack_size || product.packsize || product.pack || product.variant_name
    || product.variant || product.size || product.weight || ''
  ).trim(),
  mrp: product.mrp ?? '',
  salePrice: getProductSalePrice(product)
});

export const validatePrice = (value) => {
  if (value === null || value === undefined || String(value).trim() === '') return false;
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0;
};

export const fitSalePriceFontPt = (measuredWidthPx, availableWidthPx, maxFontPt = 72) => {
  if (!Number.isFinite(measuredWidthPx) || measuredWidthPx <= 0) {
    throw new RangeError('Sale price text width must be a positive finite number.');
  }
  if (!Number.isFinite(availableWidthPx) || availableWidthPx <= 0) {
    throw new RangeError('Sale price area width must be a positive finite number.');
  }
  if (!Number.isFinite(maxFontPt) || maxFontPt <= 0) {
    throw new RangeError('Maximum sale price font size must be a positive finite number.');
  }
  return Math.min(maxFontPt, maxFontPt * availableWidthPx / measuredWidthPx);
};

export const validatePrintProduct = (product = {}) => ({
  name: Boolean(String(product.name || '').trim()),
  mrp: validatePrice(product.mrp),
  salePrice: validatePrice(product.salePrice)
});

export const getTotalTagCount = (queue = []) =>
  queue.reduce((total, item) => total + (Number.isInteger(item.quantity) && item.quantity > 0 ? item.quantity : 0), 0);

export const getPrintLayoutInfo = (layoutId = DEFAULT_PRINT_LAYOUT, customGrid = createDefaultDesignSettings().customGrid) => {
  const layout = PRINT_LAYOUTS[layoutId];
  if (!layout) throw new TypeError('Select a supported print layout.');
  if (layoutId !== 'custom') return layout;
  const grid = normalizeCustomGridSettings(customGrid);
  const orientation = grid.pageWidthMm >= grid.pageHeightMm ? 'landscape' : 'portrait';
  const printableWidthMm = grid.pageWidthMm - PRINT_PAGE_MARGIN_MM * 2;
  const printableHeightMm = grid.pageHeightMm - PRINT_PAGE_MARGIN_MM * 2;
  const tableWidthMm = grid.columns * grid.columnWidthMm + (grid.columns - 1) * grid.horizontalGapMm;
  const tableHeightMm = grid.rows * grid.rowHeightMm + (grid.rows - 1) * grid.verticalGapMm;
  const alignedTableLeftMm = grid.alignment === 'left'
    ? 0
    : grid.alignment === 'right'
      ? printableWidthMm - tableWidthMm
      : (printableWidthMm - tableWidthMm) / 2;
  const tableLeftMm = alignedTableLeftMm + grid.tableOffsetXmm;
  const tableOffsetYmm = grid.tableOffsetYmm;
  const overflowWidthMm = Math.max(
    0,
    -tableLeftMm,
    tableLeftMm + tableWidthMm - printableWidthMm
  );
  const overflowHeightMm = Math.max(
    0,
    -tableOffsetYmm,
    tableOffsetYmm + tableHeightMm - printableHeightMm
  );
  const pageName = grid.pageSize === 'custom'
    ? `Custom ${grid.pageWidthMm} × ${grid.pageHeightMm} mm`
    : `A4 ${orientation}`;
  return {
    id: 'custom',
    label: `Custom · ${grid.rows} × ${grid.columns} · ${pageName}`,
    columns: grid.columns,
    rows: grid.rows,
    tagsPerPage: grid.rows * grid.columns,
    orientation,
    pageWidthMm: grid.pageWidthMm,
    pageHeightMm: grid.pageHeightMm,
    printableWidthMm,
    printableHeightMm,
    tagWidthMm: grid.columnWidthMm,
    tagHeightMm: grid.rowHeightMm,
    horizontalGapMm: grid.horizontalGapMm,
    verticalGapMm: grid.verticalGapMm,
    tableWidthMm,
    tableHeightMm,
    tableOffsetXmm: grid.tableOffsetXmm,
    tableOffsetYmm,
    fits: overflowWidthMm === 0 && overflowHeightMm === 0,
    overflowWidthMm,
    overflowHeightMm,
    alignment: grid.alignment,
    pageMarginMm: PRINT_PAGE_MARGIN_MM
  };
};

const getLayout = (layoutId = DEFAULT_PRINT_LAYOUT, customGrid) => getPrintLayoutInfo(layoutId, customGrid);

export const getPrintTagDimensions = (layoutId = DEFAULT_PRINT_LAYOUT, tag = {}, customGrid) => {
  const { tagWidthMm, tagHeightMm, id } = getLayout(layoutId, customGrid);
  if (id === 'custom') return { widthMm: tagWidthMm, heightMm: tagHeightMm };
  return {
    widthMm: Number(tag.widthMm) > 0 ? Math.min(Number(tag.widthMm), tagWidthMm) : tagWidthMm,
    heightMm: Number(tag.heightMm) > 0 ? Math.min(Number(tag.heightMm), tagHeightMm) : tagHeightMm
  };
};

export const getPrintPageCount = (queue = [], layoutId = DEFAULT_PRINT_LAYOUT, customGrid) =>
  Math.ceil(getTotalTagCount(queue) / getLayout(layoutId, customGrid).tagsPerPage);

export const createPrintPages = (queue = [], layoutId = DEFAULT_PRINT_LAYOUT, customGrid) => {
  const { tagsPerPage, id } = getLayout(layoutId, customGrid);
  const tags = [];
  queue.forEach((item) => {
    if (!Number.isInteger(item.quantity) || item.quantity < 1) {
      throw new RangeError('Each print queue quantity must be a positive whole number.');
    }
    for (let index = 0; index < item.quantity; index += 1) tags.push(item);
  });

  const pages = [];
  for (let index = 0; index < tags.length; index += tagsPerPage) {
    const page = tags.slice(index, index + tagsPerPage);
    if (id === DEFAULT_PRINT_LAYOUT) {
      while (page.length < tagsPerPage) page.push(null);
    }
    pages.push(page);
  }
  return pages;
};

export const formatPrintPrice = (value) => {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return '';
  return new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2
  }).format(amount);
};

export const calculateDiscountPercent = (mrp, salePrice) => {
  const mrpAmount = Number(mrp);
  const saleAmount = Number(salePrice);
  if (!Number.isFinite(mrpAmount) || !Number.isFinite(saleAmount) || mrpAmount <= 0 || saleAmount >= mrpAmount) {
    return null;
  }
  const percent = Math.round(((mrpAmount - saleAmount) / mrpAmount) * 100);
  return percent > 0 ? percent : null;
};
