import React from 'react';
import { fitSalePriceFontPt, formatPrintPrice } from '../../utils/mrpStripPrinter';

const alignmentToFlex = {
  left: 'flex-start',
  center: 'center',
  right: 'flex-end'
};

const fontFamilyStack = (family) => `"${family}", Arial, sans-serif`;

const getSalePriceFontPt = (formattedPrice, design) => {
  const context = document.createElement('canvas').getContext('2d');
  if (!context) throw new Error('The browser could not measure the sale price for printing.');
  const price = design.salePrice;
  context.font = `${price.fontWeight} ${price.fontSize}pt "${price.fontFamily}", Arial, sans-serif`;
  const measuredWidthPx = context.measureText(formattedPrice).width;
  const tag = design.tag;
  const availableWidthMm = (
    143.5 - (2 * (tag.borderWidthMm + tag.paddingMm))
  ) * tag.leftPercent / 100 * 0.92;
  const availableWidthPx = availableWidthMm * 96 / 25.4;
  return fitSalePriceFontPt(measuredWidthPx, availableWidthPx, price.fontSize);
};

export default function MRPStripPrintTag({ product, design }) {
  const style = {
    '--sale-price-font-size': `${design.salePrice.fontSize}pt`,
    '--sale-price-font-family': fontFamilyStack(design.salePrice.fontFamily),
    '--sale-price-font-weight': design.salePrice.fontWeight,
    '--sale-price-color': design.salePrice.color,
    '--sale-price-letter-spacing': `${design.salePrice.letterSpacingPx}px`,
    '--sale-price-justify': alignmentToFlex[design.salePrice.align],
    '--sale-price-x': `${design.salePrice.xMm}mm`,
    '--sale-price-y': `${design.salePrice.yMm}mm`,
    '--mrp-name-font-size': `${design.productName.fontSize}pt`,
    '--mrp-name-font-family': fontFamilyStack(design.productName.fontFamily),
    '--mrp-name-font-weight': design.productName.fontWeight,
    '--mrp-name-color': design.productName.color,
    '--mrp-name-align': design.productName.align,
    '--mrp-name-x': `${design.productName.xMm}mm`,
    '--mrp-name-y': `${design.productName.yMm}mm`,
    '--mrp-name-line-height': design.productName.lineHeight,
    '--mrp-font-size': `${design.mrp.fontSize}pt`,
    '--mrp-font-weight': design.mrp.fontWeight,
    '--mrp-color': design.mrp.color,
    '--mrp-align': design.mrp.align,
    '--mrp-x': `${design.mrp.xMm}mm`,
    '--mrp-y': `${design.mrp.yMm}mm`,
    '--label-background': design.label.backgroundColor,
    '--label-color': design.label.color,
    '--label-font-size': `${design.label.fontSize}pt`,
    '--label-width': `${design.label.widthPercent}%`,
    '--label-height': `${design.label.heightMm}mm`,
    '--label-x': `${design.label.xMm}mm`,
    '--label-y': `${design.label.yMm}mm`,
    '--disclaimer-font-size': `${design.disclaimer.fontSize}pt`,
    '--disclaimer-color': design.disclaimer.color,
    '--disclaimer-align': design.disclaimer.align,
    '--disclaimer-x': `${design.disclaimer.xMm}mm`,
    '--disclaimer-y': `${design.disclaimer.yMm}mm`,
    '--tag-border-color': design.tag.borderColor,
    '--tag-border-width': `${design.tag.borderWidthMm}mm`,
    '--tag-padding': `${design.tag.paddingMm}mm`,
    '--tag-spacing': `${design.tag.spacingMm}mm`,
    '--tag-left-percent': `${design.tag.leftPercent}%`,
    '--tag-right-percent': `${100 - design.tag.leftPercent}%`
  };

  if (!product) return <article className="mrp-tag mrp-tag--blank" style={style} aria-label="Blank tag position" />;

  const salePriceText = `₹${formatPrintPrice(product.salePrice)}`;
  const salePriceFontPt = getSalePriceFontPt(salePriceText, design);
  style['--sale-price-font-size'] = `${salePriceFontPt}pt`;

  return (
    <article className="mrp-tag" style={style}>
      <div className="mrp-tag-content">
        <div className="mrp-tag-left">
          <div className="mrp-tag-sale sale-price">{salePriceText}</div>
          <div className="mrp-tag-note">(Final Price On The Product)</div>
        </div>
        <div className="mrp-tag-right">
          <div className="mrp-tag-name">{String(product.name || '').toUpperCase()}</div>
          <div className="mrp-tag-mrp">
            MRP: {design.mrp.strikethrough
              ? <s>₹{formatPrintPrice(product.mrp)}/-</s>
              : <span>₹{formatPrintPrice(product.mrp)}/-</span>}
          </div>
          <div className="mrp-tag-label">EVERYDAY LOW PRICE</div>
        </div>
      </div>
    </article>
  );
}
