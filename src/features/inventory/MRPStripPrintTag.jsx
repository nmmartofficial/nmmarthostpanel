import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { fitSalePriceFontPt, formatPrintPrice, getPrintTagDimensions } from '../../utils/mrpStripPrinter';

const alignmentToFlex = {
  left: 'flex-start',
  center: 'center',
  right: 'flex-end'
};
const fontFamilyStack = (family) => `"${family}", Arial, sans-serif`;
const dragAttributes = (section, xField = 'xMm', yField = 'yMm') => ({
  'data-design-drag': 'true',
  'data-design-section': section,
  'data-design-x-field': xField,
  'data-design-y-field': yField
});

const getSalePriceFontPt = (formattedPrice, design, layoutId) => {
  const context = document.createElement('canvas').getContext('2d');
  if (!context) throw new Error('The browser could not measure the sale price for printing.');
  const price = design.salePrice;
  context.font = `${price.fontWeight} ${price.fontSize}pt "${price.fontFamily}", Arial, sans-serif`;
  const measuredWidthPx = context.measureText(formattedPrice).width;
  const tag = design.tag;
  const { widthMm } = getPrintTagDimensions(layoutId, tag, design.customGrid);
  const availableWidthMm = design.templateId === 'nmMart'
    ? widthMm - (2 * (tag.borderWidthMm + tag.paddingMm)) - 12
    : (widthMm - (2 * (tag.borderWidthMm + tag.paddingMm))) * tag.leftPercent / 100 * 0.92;
  const availableWidthPx = availableWidthMm * 96 / 25.4;
  const widthFit = fitSalePriceFontPt(measuredWidthPx, availableWidthPx, price.fontSize);
  if (design.templateId !== 'nmMart') return widthFit;
  const { heightMm } = getPrintTagDimensions(layoutId, tag, design.customGrid);
  const productLineHeightMm = design.visibility.productName || design.visibility.packSize ? 3.2 : 0;
  const availableHeightMm = heightMm
    - (2 * (tag.borderWidthMm + tag.paddingMm))
    - 8
    - 5.5
    - productLineHeightMm
    - 1;
  const heightFit = Math.max(12, availableHeightMm / 0.3528);
  return Math.min(widthFit, heightFit);
};

export default function MRPStripPrintTag({
  product,
  design,
  layoutId = 'legacy12',
  positionXmm = 0,
  positionYmm = 0
}) {
  const [qrResult, setQrResult] = useState({ barcode: '', source: '', error: '' });
  const tagDimensions = getPrintTagDimensions(layoutId, design.tag, design.customGrid);
  const dividerBaseWidthMm = Math.max(
    0,
    tagDimensions.widthMm
      - 2 * design.tag.borderWidthMm
      - 2 * design.tag.paddingMm
      - (design.visibility.barcode ? 10 : 0)
  );
  const dividerOriginXmm = design.visibility.barcode ? 5 : 0;

  useEffect(() => {
    let cancelled = false;
    if (!design.visibility.qr) return () => { cancelled = true; };
    if (product?.barcode && product.qrBarcode === product.barcode && product.qrDataUrl) {
      return () => { cancelled = true; };
    }
    if (!product?.barcode) {
      setQrResult({ barcode: '', source: '', error: '' });
      return () => { cancelled = true; };
    }

    QRCode.toDataURL(product.barcode, { errorCorrectionLevel: 'M', margin: 0, width: 160 })
      .then((source) => {
        if (!cancelled) setQrResult({ barcode: product.barcode, source, error: '' });
      })
      .catch((error) => {
        console.error('[MRP Strip Printer] QR generation failed:', error);
        if (!cancelled) setQrResult({ barcode: product.barcode, source: '', error: 'QR unavailable' });
      });

    return () => { cancelled = true; };
  }, [product?.barcode, product?.qrBarcode, product?.qrDataUrl, design.visibility.qr]);

  const qrSource = product?.qrBarcode === product?.barcode ? product?.qrDataUrl : '';
  const qrError = qrResult.barcode === product?.barcode ? qrResult.error : '';
  const qrFallbackSource = qrSource || (qrResult.barcode === product?.barcode ? qrResult.source : '');

  const style = {
    '--tag-offset-x': `${positionXmm}mm`,
    '--tag-offset-y': `${positionYmm}mm`,
    '--sale-price-font-size': `${design.salePrice.fontSize}pt`,
    '--sale-price-font-family': fontFamilyStack(design.salePrice.fontFamily),
    '--sale-price-font-weight': design.salePrice.fontWeight,
    '--sale-price-color': design.salePrice.color,
    '--sale-price-align': design.salePrice.align,
    '--sale-price-letter-spacing': `${design.salePrice.letterSpacingPx}px`,
    '--sale-price-justify': alignmentToFlex[design.salePrice.align],
    '--layer-sale-price': design.layers.salePrice,
    '--sale-price-x': `${design.salePrice.xMm}mm`,
    '--sale-price-y': `${design.salePrice.yMm}mm`,
    '--sale-price-rotation': `${design.salePrice.rotationDeg}deg`,
    '--sale-price-scale-x': design.salePrice.flipX ? -1 : 1,
    '--sale-price-scale-y': design.salePrice.flipY ? -1 : 1,
    '--mrp-name-font-size': `${design.productName.fontSize}pt`,
    '--mrp-name-font-family': fontFamilyStack(design.productName.fontFamily),
    '--mrp-name-font-weight': design.productName.fontWeight,
    '--mrp-name-color': design.productName.color,
    '--mrp-name-align': design.productName.align,
    '--mrp-name-x': `${design.productName.xMm}mm`,
    '--mrp-name-y': `${design.productName.yMm}mm`,
    '--mrp-name-line-height': design.productName.lineHeight,
    '--mrp-name-rotation': `${design.productName.rotationDeg}deg`,
    '--mrp-name-scale-x': design.productName.flipX ? -1 : 1,
    '--mrp-name-scale-y': design.productName.flipY ? -1 : 1,
    '--layer-product-name': design.layers.productName,
    '--mrp-font-size': `${design.mrp.fontSize}pt`,
    '--mrp-font-family': fontFamilyStack(design.mrp.fontFamily),
    '--mrp-font-weight': design.mrp.fontWeight,
    '--mrp-color': design.mrp.color,
    '--mrp-align': design.mrp.align,
    '--mrp-x': `${design.mrp.xMm}mm`,
    '--mrp-y': `${design.mrp.yMm}mm`,
    '--mrp-rotation': `${design.mrp.rotationDeg}deg`,
    '--mrp-scale-x': design.mrp.flipX ? -1 : 1,
    '--mrp-scale-y': design.mrp.flipY ? -1 : 1,
    '--layer-mrp': design.layers.mrp,
    '--label-background': design.label.backgroundColor,
    '--label-color': design.label.color,
    '--label-font-size': `${design.label.fontSize}pt`,
    '--label-font-family': fontFamilyStack(design.label.fontFamily),
    '--label-font-weight': design.label.fontWeight,
    '--label-width': `${design.label.widthPercent}%`,
    '--label-height': `${design.label.heightMm}mm`,
    '--label-x': `${design.label.xMm}mm`,
    '--label-y': `${design.label.yMm}mm`,
    '--label-rotation': `${design.label.rotationDeg}deg`,
    '--label-scale-x': design.label.flipX ? -1 : 1,
    '--label-scale-y': design.label.flipY ? -1 : 1,
    '--layer-label': design.layers.label,
    '--disclaimer-font-size': `${design.disclaimer.fontSize}pt`,
    '--disclaimer-font-family': fontFamilyStack(design.disclaimer.fontFamily),
    '--disclaimer-font-weight': design.disclaimer.fontWeight,
    '--disclaimer-color': design.disclaimer.color,
    '--disclaimer-align': design.disclaimer.align,
    '--disclaimer-x': `${design.disclaimer.xMm}mm`,
    '--disclaimer-y': `${design.disclaimer.yMm}mm`,
    '--disclaimer-rotation': `${design.disclaimer.rotationDeg}deg`,
    '--disclaimer-scale-x': design.disclaimer.flipX ? -1 : 1,
    '--disclaimer-scale-y': design.disclaimer.flipY ? -1 : 1,
    '--layer-disclaimer': design.layers.disclaimer,
    '--tag-border-color': design.tag.borderColor,
    '--tag-border-width': `${design.tag.borderWidthMm}mm`,
    '--tag-padding': `${design.tag.paddingMm}mm`,
    '--tag-spacing': `${design.tag.spacingMm}mm`,
    '--tag-left-percent': `${design.tag.leftPercent}%`,
    '--tag-right-percent': `${100 - design.tag.leftPercent}%`,
    '--tag-background': '#FFFFFF',
    '--tag-width': `${tagDimensions.widthMm}mm`,
    '--tag-height': `${tagDimensions.heightMm}mm`,
    '--nm-background': '#FFFFFF',
    '--nm-color': design.nmMart.textColor,
    '--nm-divider-color': design.nmMart.dividerColor,
    '--nm-divider-width': `${design.nmMart.dividerWidthMm}mm`,
    '--header-divider-length': `${dividerBaseWidthMm * design.nmMart.headerDividerLengthMm / 100}mm`,
    '--header-divider-x': `${design.nmMart.headerDividerXmm}mm`,
    '--header-divider-y': `${design.nmMart.headerDividerYmm}mm`,
    '--header-divider-rotation': `${design.nmMart.headerDividerRotationDeg}deg`,
    '--footer-divider-length': `${dividerBaseWidthMm * design.nmMart.footerDividerLengthMm / 100}mm`,
    '--footer-divider-x': `${design.nmMart.footerDividerXmm}mm`,
    '--footer-divider-y': `${design.nmMart.footerDividerYmm}mm`,
    '--footer-divider-rotation': `${design.nmMart.footerDividerRotationDeg}deg`,
    '--nm-divider-origin-x': `${dividerOriginXmm}mm`,
    '--brand-color': design.nmMart.brandColor,
    '--brand-font-size': `${design.nmMart.brandFontSize}pt`,
    '--brand-font-weight': design.nmMart.brandFontWeight,
    '--brand-font-family': fontFamilyStack(design.nmMart.brandFontFamily),
    '--brand-x': `${design.nmMart.brandXmm}mm`,
    '--brand-y': `${design.nmMart.brandYmm}mm`,
    '--brand-rotation': `${design.nmMart.brandRotationDeg}deg`,
    '--brand-scale-x': design.nmMart.brandFlipX ? -1 : 1,
    '--brand-scale-y': design.nmMart.brandFlipY ? -1 : 1,
    '--layer-brand': design.layers.brand,
    '--barcode-color': design.nmMart.barcodeColor,
    '--barcode-font-size': `${design.nmMart.barcodeFontSize}pt`,
    '--barcode-font-weight': design.nmMart.barcodeFontWeight,
    '--barcode-font-family': fontFamilyStack(design.nmMart.barcodeFontFamily),
    '--barcode-x': `${design.nmMart.barcodeXmm}mm`,
    '--barcode-y': `${design.nmMart.barcodeYmm}mm`,
    '--barcode-rotation': `${design.nmMart.barcodeRotationDeg}deg`,
    '--barcode-scale-x': design.nmMart.barcodeFlipX ? -1 : 1,
    '--barcode-scale-y': design.nmMart.barcodeFlipY ? -1 : 1,
    '--layer-barcode': design.layers.barcode,
    '--qr-size': `${design.nmMart.qrSizeMm}mm`,
    '--qr-x': `${design.nmMart.qrXmm}mm`,
    '--qr-y': `${design.nmMart.qrYmm}mm`,
    '--qr-rotation': `${design.nmMart.qrRotationDeg}deg`,
    '--qr-scale-x': design.nmMart.qrFlipX ? -1 : 1,
    '--qr-scale-y': design.nmMart.qrFlipY ? -1 : 1,
    '--layer-qr': design.layers.qr,
    '--pack-color': design.nmMart.packColor,
    '--pack-font-size': `${design.nmMart.packFontSize}pt`,
    '--pack-font-weight': design.nmMart.packFontWeight,
    '--pack-font-family': fontFamilyStack(design.nmMart.packFontFamily),
    '--pack-x': `${design.nmMart.packXmm}mm`,
    '--pack-y': `${design.nmMart.packYmm}mm`,
    '--pack-rotation': `${design.nmMart.packRotationDeg}deg`,
    '--pack-scale-x': design.nmMart.packFlipX ? -1 : 1,
    '--pack-scale-y': design.nmMart.packFlipY ? -1 : 1,
    '--layer-pack-size': design.layers.packSize,
    '--saving-color': design.nmMart.savingColor,
    '--saving-font-size': `${design.nmMart.savingFontSize}pt`,
    '--saving-font-weight': design.nmMart.savingFontWeight,
    '--saving-font-family': fontFamilyStack(design.nmMart.savingFontFamily),
    '--saving-x': `${design.nmMart.savingXmm}mm`,
    '--saving-y': `${design.nmMart.savingYmm}mm`,
    '--saving-rotation': `${design.nmMart.savingRotationDeg}deg`,
    '--saving-scale-x': design.nmMart.savingFlipX ? -1 : 1,
    '--saving-scale-y': design.nmMart.savingFlipY ? -1 : 1,
    '--layer-saving': design.layers.saving
  };

  if (!product) return <article className="mrp-tag mrp-tag--blank" style={style} aria-label="Blank tag position" />;

  const salePriceText = `₹${formatPrintPrice(product.salePrice)}`;
  const salePriceFontPt = getSalePriceFontPt(salePriceText, design, layoutId);
  style['--sale-price-font-size'] = `${salePriceFontPt}pt`;

  if (design.templateId === 'nmMart') {
    const saving = Number(product.mrp) - Number(product.salePrice);
    const savingText = Number.isFinite(saving) ? `₹${formatPrintPrice(saving)}` : '';
    const packSize = String(product.packSize || '').trim();
    return (
      <article
        className={`mrp-tag mrp-tag--nm-mart${design.visibility.barcode ? '' : ' mrp-tag--no-barcode'}`}
        style={style}
      >
        {design.nmMart.headerDividerVisible && (
          <span
            className="nm-built-in-divider nm-built-in-divider--header"
            data-built-in-divider="header"
          />
        )}
        {design.nmMart.footerDividerVisible && (
          <span
            className="nm-built-in-divider nm-built-in-divider--footer"
            data-built-in-divider="footer"
          />
        )}
        {(design.customLines || []).map((line) => (
          <div
            key={line.id}
            className="mrp-custom-line"
            data-design-drag="true"
            data-custom-line-id={line.id}
            style={{
              '--custom-line-color': line.color,
              '--custom-line-width': `${line.widthMm}mm`,
              '--custom-line-length': `${line.lengthMm}mm`,
              '--custom-line-x': `${line.xMm}mm`,
              '--custom-line-y': `${line.yMm}mm`,
              '--custom-line-rotation': `${line.rotationDeg}deg`
            }}
          >
            <button
              type="button"
              className="mrp-custom-line-resize"
              data-design-drag="true"
              data-custom-line-id={line.id}
              data-custom-line-action="resize"
              aria-label={`Resize divider line ${line.id}`}
            />
            <button
              type="button"
              className="mrp-custom-line-rotate"
              data-design-drag="true"
              data-custom-line-id={line.id}
              data-custom-line-action="rotate"
              aria-label={`Rotate divider line ${line.id}`}
            />
          </div>
        ))}
        {design.visibility.barcode && (
          <div className="nm-tag-barcode" {...dragAttributes('nmMart', 'barcodeXmm', 'barcodeYmm')}>
            {product.barcode
              ? <span>{product.barcode}</span>
              : <span className="nm-tag-barcode-warning">Barcode missing</span>}
          </div>
        )}
        <div className="nm-tag-main">
          <header className={`nm-tag-header${design.nmMart.headerDividerVisible ? '' : ' nm-tag-header--no-divider'}`}>
            {design.visibility.brand && (
              <strong {...dragAttributes('nmMart', 'brandXmm', 'brandYmm')}>{design.nmMart.brandText}</strong>
            )}
            {design.visibility.qr && (
              <div className="nm-tag-qr" {...dragAttributes('nmMart', 'qrXmm', 'qrYmm')} aria-label={product.barcode ? 'Product barcode QR code' : 'Missing product barcode'}>
                {product.barcode
                  ? qrFallbackSource
                    ? <img src={qrFallbackSource} alt={`QR code for barcode ${product.barcode}`} />
                    : <span>{qrError || 'Creating QR…'}</span>
                  : <span>Barcode missing</span>}
              </div>
            )}
          </header>
          <section className="nm-tag-center">
            {design.visibility.salePrice && <div className="nm-tag-sale sale-price" {...dragAttributes('salePrice')}>{salePriceText}</div>}
            <div className="nm-tag-productline">
              {design.visibility.productName && (
                <span className="nm-tag-name" {...dragAttributes('productName')}>{String(product.name || '')}</span>
              )}
              {design.visibility.packSize && packSize && (
                <span className="nm-tag-pack" {...dragAttributes('nmMart', 'packXmm', 'packYmm')}>{packSize}</span>
              )}
            </div>
          </section>
          <footer className={`nm-tag-prices${design.nmMart.footerDividerVisible ? '' : ' nm-tag-prices--no-divider'}`}>
            {design.visibility.mrp && (
              <span className="nm-tag-mrp" {...dragAttributes('mrp')}>{design.mrp.labelText} ₹{formatPrintPrice(product.mrp)}</span>
            )}
            {design.visibility.saving && (
              <span className="nm-tag-saving" {...dragAttributes('nmMart', 'savingXmm', 'savingYmm')}>
                {design.nmMart.savingLabel} <strong>{savingText}</strong>
              </span>
            )}
          </footer>
        </div>
      </article>
    );
  }

  return (
    <article className="mrp-tag mrp-tag--classic" style={style}>
      {(design.customLines || []).map((line) => (
        <div
          key={line.id}
          className="mrp-custom-line"
          data-design-drag="true"
          data-custom-line-id={line.id}
          style={{
            '--custom-line-color': line.color,
            '--custom-line-width': `${line.widthMm}mm`,
            '--custom-line-length': `${line.lengthMm}mm`,
            '--custom-line-x': `${line.xMm}mm`,
            '--custom-line-y': `${line.yMm}mm`,
            '--custom-line-rotation': `${line.rotationDeg}deg`
          }}
        >
          <button
            type="button"
            className="mrp-custom-line-resize"
            data-design-drag="true"
            data-custom-line-id={line.id}
            data-custom-line-action="resize"
            aria-label={`Resize divider line ${line.id}`}
          />
          <button
            type="button"
            className="mrp-custom-line-rotate"
            data-design-drag="true"
            data-custom-line-id={line.id}
            data-custom-line-action="rotate"
            aria-label={`Rotate divider line ${line.id}`}
          />
        </div>
      ))}
      <div className="mrp-tag-content">
        <div className="mrp-tag-left">
          {design.visibility.salePrice && <div className="mrp-tag-sale sale-price" {...dragAttributes('salePrice')}>{salePriceText}</div>}
          {design.visibility.disclaimer && <div className="mrp-tag-note" {...dragAttributes('disclaimer')}>{design.disclaimer.text}</div>}
        </div>
        <div className="mrp-tag-right">
          {design.visibility.productName && <div className="mrp-tag-name" {...dragAttributes('productName')}>{String(product.name || '').toUpperCase()}</div>}
          {design.visibility.mrp && (
            <div className="mrp-tag-mrp" {...dragAttributes('mrp')}>
              {design.mrp.labelText}: {design.mrp.strikethrough
                ? <s>₹{formatPrintPrice(product.mrp)}/-</s>
                : <span>₹{formatPrintPrice(product.mrp)}/-</span>}
            </div>
          )}
          {design.visibility.label && <div className="mrp-tag-label" {...dragAttributes('label')}>{design.label.text}</div>}
        </div>
      </div>
    </article>
  );
}
