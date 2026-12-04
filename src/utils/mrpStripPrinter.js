export const PRINT_TAGS_PER_PAGE = 12;
export const DESIGN_POSITION_NUDGE_MM = 0.1;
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
  salePrice: {
    fontSize: 72,
    fontFamily: 'Bookman Old Style',
    fontWeight: 900,
    color: '#E51B23',
    xMm: 0,
    yMm: 0,
    align: 'left',
    letterSpacingPx: -2
  },
  productName: {
    fontSize: 11,
    fontFamily: 'Arial',
    fontWeight: 900,
    color: '#111827',
    align: 'center',
    xMm: 0,
    yMm: 0,
    lineHeight: 1.08
  },
  mrp: {
    fontSize: 9,
    color: '#166534',
    fontWeight: 800,
    strikethrough: true,
    xMm: 0,
    yMm: 0,
    align: 'center'
  },
  label: {
    backgroundColor: '#FACC15',
    color: '#111827',
    fontSize: 7.5,
    widthPercent: 58,
    heightMm: 5.5,
    xMm: 0,
    yMm: 0
  },
  disclaimer: {
    fontSize: 7.5,
    color: '#374151',
    xMm: 0,
    yMm: 0,
    align: 'left'
  },
  tag: {
    borderColor: '#111111',
    borderWidthMm: 0.2,
    paddingMm: 1,
    spacingMm: 0,
    leftPercent: 50
  }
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

export const normalizeDesignSettings = (value) => {
  if (!isPlainObject(value)) throw new TypeError('Print design settings must be an object.');
  const defaults = createDefaultDesignSettings();
  const section = (name) => {
    if (value[name] !== undefined && !isPlainObject(value[name])) {
      throw new TypeError(`${name} design settings must be an object.`);
    }
    return { ...defaults[name], ...(value[name] || {}) };
  };

  const salePrice = section('salePrice');
  const productName = section('productName');
  const mrp = section('mrp');
  const label = section('label');
  const disclaimer = section('disclaimer');
  const tag = section('tag');

  if (typeof mrp.strikethrough !== 'boolean') {
    throw new TypeError('MRP strikethrough must be on or off.');
  }

  return {
    salePrice: {
      fontSize: validateNumber(salePrice.fontSize, 'Sale price font size', 20, 144),
      fontFamily: validateFontFamily(salePrice.fontFamily, 'Sale price'),
      fontWeight: validateFontWeight(salePrice.fontWeight, 'Sale price'),
      color: validateColor(salePrice.color, 'Sale price color'),
      xMm: validateNumber(salePrice.xMm, 'Sale price X position', -30, 30),
      yMm: validateNumber(salePrice.yMm, 'Sale price Y position', -30, 30),
      align: validateAlignment(salePrice.align, 'Sale price'),
      letterSpacingPx: validateNumber(salePrice.letterSpacingPx, 'Sale price letter spacing', -10, 20)
    },
    productName: {
      fontSize: validateNumber(productName.fontSize, 'Product name font size', 4, 30),
      fontFamily: validateFontFamily(productName.fontFamily, 'Product name'),
      fontWeight: validateFontWeight(productName.fontWeight, 'Product name'),
      color: validateColor(productName.color, 'Product name color'),
      align: validateAlignment(productName.align, 'Product name'),
      xMm: validateNumber(productName.xMm, 'Product name X position', -30, 30),
      yMm: validateNumber(productName.yMm, 'Product name Y position', -30, 30),
      lineHeight: validateNumber(productName.lineHeight, 'Product name line spacing', 0.7, 2.5)
    },
    mrp: {
      fontSize: validateNumber(mrp.fontSize, 'MRP font size', 4, 24),
      color: validateColor(mrp.color, 'MRP color'),
      fontWeight: validateFontWeight(mrp.fontWeight, 'MRP'),
      strikethrough: mrp.strikethrough,
      xMm: validateNumber(mrp.xMm, 'MRP X position', -30, 30),
      yMm: validateNumber(mrp.yMm, 'MRP Y position', -30, 30),
      align: validateAlignment(mrp.align, 'MRP')
    },
    label: {
      backgroundColor: validateColor(label.backgroundColor, 'Label background color'),
      color: validateColor(label.color, 'Label text color'),
      fontSize: validateNumber(label.fontSize, 'Label font size', 4, 18),
      widthPercent: validateNumber(label.widthPercent, 'Label width', 10, 100),
      heightMm: validateNumber(label.heightMm, 'Label height', 1, 15),
      xMm: validateNumber(label.xMm, 'Label X position', -30, 30),
      yMm: validateNumber(label.yMm, 'Label Y position', -30, 30)
    },
    disclaimer: {
      fontSize: validateNumber(disclaimer.fontSize, 'Disclaimer font size', 4, 14),
      color: validateColor(disclaimer.color, 'Disclaimer color'),
      xMm: validateNumber(disclaimer.xMm, 'Disclaimer X position', -30, 30),
      yMm: validateNumber(disclaimer.yMm, 'Disclaimer Y position', -30, 30),
      align: validateAlignment(disclaimer.align, 'Disclaimer')
    },
    tag: {
      borderColor: validateColor(tag.borderColor, 'Tag border color'),
      borderWidthMm: validateNumber(tag.borderWidthMm, 'Tag border thickness', 0.1, 2),
      paddingMm: validateNumber(tag.paddingMm, 'Tag internal padding', 0, 10),
      spacingMm: validateNumber(tag.spacingMm, 'Tag element spacing', 0, 8),
      leftPercent: validateNumber(tag.leftPercent, 'Left section proportion', 20, 80)
    }
  };
};

export const nudgeDesignPosition = (position, direction) => {
  if (!Number.isFinite(position) || ![-1, 1].includes(direction)) {
    throw new TypeError('Position nudges require a finite position and direction of -1 or 1.');
  }
  const nextPosition = position + direction * DESIGN_POSITION_NUDGE_MM;
  return Number(Math.max(-30, Math.min(30, nextPosition)).toFixed(1));
};

export const getProductSalePrice = (product = {}) => {
  for (const field of ['sale_rate', 'onlinerate', 'online_rate', 'Rate', 'restrate']) {
    const value = product[field];
    if (value !== null && value !== undefined && String(value).trim() !== '') return value;
  }
  return '';
};

export const normalizePrintProduct = (product = {}) => ({
  productId: product.id,
  name: String(product.name || product.itname || product.print_name || product.itnameprint || '').trim(),
  barcode: String(product.barcode || '').trim(),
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

export const getPrintPageCount = (queue = []) =>
  Math.ceil(getTotalTagCount(queue) / PRINT_TAGS_PER_PAGE);

export const createPrintPages = (queue = []) => {
  const tags = [];
  queue.forEach((item) => {
    if (!Number.isInteger(item.quantity) || item.quantity < 1) {
      throw new RangeError('Each print queue quantity must be a positive whole number.');
    }
    for (let index = 0; index < item.quantity; index += 1) tags.push(item);
  });

  const pages = [];
  for (let index = 0; index < tags.length; index += PRINT_TAGS_PER_PAGE) {
    const page = tags.slice(index, index + PRINT_TAGS_PER_PAGE);
    while (page.length < PRINT_TAGS_PER_PAGE) page.push(null);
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
