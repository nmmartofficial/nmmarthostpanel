import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Printer,
  RotateCcw,
  Save
} from 'lucide-react';
import MRPStripPrintTag from './MRPStripPrintTag';
import {
  DESIGN_ALIGNMENTS,
  DESIGN_FONT_FAMILIES,
  DESIGN_FONT_WEIGHTS,
  DESIGN_POSITION_NUDGE_MM,
  normalizeDesignSettings,
  nudgeDesignPosition
} from '../../utils/mrpStripPrinter';

const PREVIEW_TAG_HEIGHT_MM = 33.333333;

function Field({ label, children }) {
  return (
    <label className="mrp-design-field">
      <span>{label}</span>
      {children}
    </label>
  );
}

function NumberField({ label, value, min, max, step = 1, onChange, suffix = '' }) {
  const [inputValue, setInputValue] = useState(String(value));
  useEffect(() => setInputValue(String(value)), [value]);

  return (
    <Field label={label}>
      <span className="mrp-design-number-input">
        <input
          type="number"
          value={inputValue}
          min={min}
          max={max}
          step={step}
          onChange={(event) => {
            const nextValue = event.target.value;
            setInputValue(nextValue);
            if (nextValue === '') return;
            const number = Number(nextValue);
            if (Number.isFinite(number) && number >= min && number <= max) onChange(number);
          }}
          onBlur={() => {
            const number = Number(inputValue);
            if (inputValue === '' || !Number.isFinite(number) || number < min || number > max) {
              setInputValue(String(value));
            }
          }}
        />
        {suffix && <span>{suffix}</span>}
      </span>
    </Field>
  );
}

function ColorField({ label, value, onChange }) {
  return (
    <Field label={label}>
      <input
        className="mrp-design-color-input"
        type="color"
        value={value}
        onChange={(event) => onChange(event.target.value.toUpperCase())}
      />
    </Field>
  );
}

function SelectField({ label, value, options, onChange }) {
  return (
    <Field label={label}>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </select>
    </Field>
  );
}

function DesignSection({ title, children }) {
  return (
    <section className="mrp-design-section">
      <h3>{title}</h3>
      <div className="mrp-design-fields">{children}</div>
    </section>
  );
}

export default function MRPStripDesignSettings({
  settings,
  setSettings,
  previewProduct,
  previewProducts,
  onSelectPreviewProduct,
  isDesignReady,
  loadError,
  canManageDesign,
  hasUnsavedChanges,
  isPersisted,
  isSaving,
  saveError,
  saveStatus,
  canPreview,
  onRetry,
  onSave,
  onReset,
  onPreview,
  onClose
}) {
  const previewRef = useRef(null);
  const [previewScale, setPreviewScale] = useState(1);

  useEffect(() => {
    const container = previewRef.current;
    if (!container) return undefined;

    const fitPreview = () => {
      const tag = container.querySelector('.mrp-tag');
      if (!tag || tag.offsetWidth === 0 || container.clientWidth === 0) return;
      const nextScale = Math.min(1, container.clientWidth / tag.offsetWidth);
      setPreviewScale((currentScale) => (
        Math.abs(currentScale - nextScale) < 0.001 ? currentScale : nextScale
      ));
    };

    fitPreview();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', fitPreview);
      return () => window.removeEventListener('resize', fitPreview);
    }

    const observer = new ResizeObserver(fitPreview);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  const update = (section, field, value) => {
    setSettings((previous) => normalizeDesignSettings({
      ...previous,
      [section]: { ...previous[section], [field]: value }
    }));
  };
  const nudgePosition = (section, axis, direction) => {
    update(section, axis, nudgeDesignPosition(settings[section][axis], direction));
  };
  const positionFields = (section, label) => (
    <>
      <NumberField label="Position X" value={settings[section].xMm} min={-30} max={30} step={0.1} suffix="mm" onChange={(value) => update(section, 'xMm', value)} />
      <NumberField label="Position Y" value={settings[section].yMm} min={-30} max={30} step={0.1} suffix="mm" onChange={(value) => update(section, 'yMm', value)} />
      <div className="mrp-position-controls">
        <span className="mrp-position-nudge-label">Nudge {label} · {DESIGN_POSITION_NUDGE_MM} mm</span>
        <div className="mrp-position-pad" role="group" aria-label={`Move ${label}`}>
          <span />
          <button type="button" aria-label={`Move ${label} up ${DESIGN_POSITION_NUDGE_MM} mm`} title={`Move up ${DESIGN_POSITION_NUDGE_MM} mm`} disabled={settings[section].yMm <= -30} onClick={() => nudgePosition(section, 'yMm', -1)}><ArrowUp size={15} /></button>
          <span />
          <button type="button" aria-label={`Move ${label} left ${DESIGN_POSITION_NUDGE_MM} mm`} title={`Move left ${DESIGN_POSITION_NUDGE_MM} mm`} disabled={settings[section].xMm <= -30} onClick={() => nudgePosition(section, 'xMm', -1)}><ArrowLeft size={15} /></button>
          <span className="mrp-position-pad-center">{DESIGN_POSITION_NUDGE_MM}</span>
          <button type="button" aria-label={`Move ${label} right ${DESIGN_POSITION_NUDGE_MM} mm`} title={`Move right ${DESIGN_POSITION_NUDGE_MM} mm`} disabled={settings[section].xMm >= 30} onClick={() => nudgePosition(section, 'xMm', 1)}><ArrowRight size={15} /></button>
          <span />
          <button type="button" aria-label={`Move ${label} down ${DESIGN_POSITION_NUDGE_MM} mm`} title={`Move down ${DESIGN_POSITION_NUDGE_MM} mm`} disabled={settings[section].yMm >= 30} onClick={() => nudgePosition(section, 'yMm', 1)}><ArrowDown size={15} /></button>
          <span />
        </div>
      </div>
    </>
  );
  const alignmentOptions = DESIGN_ALIGNMENTS.map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) }));
  const weightOptions = DESIGN_FONT_WEIGHTS.map((value) => ({ value, label: String(value) }));
  const fontOptions = DESIGN_FONT_FAMILIES.map((value) => ({ value, label: value }));

  return (
    <div className="mrp-design-overlay" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="mrp-design-dialog" role="dialog" aria-modal="true" aria-labelledby="mrp-design-title">
        <header className="mrp-design-header">
          <div>
            <h2 id="mrp-design-title">MRP Strip Design Settings</h2>
            <p>Changes update preview and printing immediately. Save Design to keep this layout for this ERP store.</p>
          </div>
          <button type="button" className="mrp-design-close" onClick={onClose} aria-label="Close design settings">×</button>
        </header>

        <div className="mrp-design-workspace">
          <div className="mrp-design-controls">
            <fieldset disabled={!isDesignReady || isSaving}>
              <DesignSection title="Sale Price">
                <NumberField label="Font size" value={settings.salePrice.fontSize} min={20} max={144} suffix="pt" onChange={(value) => update('salePrice', 'fontSize', value)} />
                <SelectField label="Font family" value={settings.salePrice.fontFamily} options={fontOptions} onChange={(value) => update('salePrice', 'fontFamily', value)} />
                <SelectField label="Font weight" value={settings.salePrice.fontWeight} options={weightOptions} onChange={(value) => update('salePrice', 'fontWeight', Number(value))} />
                <ColorField label="Font color" value={settings.salePrice.color} onChange={(value) => update('salePrice', 'color', value)} />
                <SelectField label="Alignment" value={settings.salePrice.align} options={alignmentOptions} onChange={(value) => update('salePrice', 'align', value)} />
                <NumberField label="Letter spacing" value={settings.salePrice.letterSpacingPx} min={-10} max={20} step={0.5} suffix="px" onChange={(value) => update('salePrice', 'letterSpacingPx', value)} />
                {positionFields('salePrice', 'sale price')}
              </DesignSection>

              <DesignSection title="Product Name">
                <NumberField label="Font size" value={settings.productName.fontSize} min={4} max={30} suffix="pt" onChange={(value) => update('productName', 'fontSize', value)} />
                <SelectField label="Font family" value={settings.productName.fontFamily} options={fontOptions} onChange={(value) => update('productName', 'fontFamily', value)} />
                <SelectField label="Font weight" value={settings.productName.fontWeight} options={weightOptions} onChange={(value) => update('productName', 'fontWeight', Number(value))} />
                <ColorField label="Font color" value={settings.productName.color} onChange={(value) => update('productName', 'color', value)} />
                <SelectField label="Alignment" value={settings.productName.align} options={alignmentOptions} onChange={(value) => update('productName', 'align', value)} />
                <NumberField label="Line spacing" value={settings.productName.lineHeight} min={0.7} max={2.5} step={0.05} suffix="×" onChange={(value) => update('productName', 'lineHeight', value)} />
                {positionFields('productName', 'product name')}
              </DesignSection>

              <DesignSection title="MRP">
                <NumberField label="Font size" value={settings.mrp.fontSize} min={4} max={24} suffix="pt" onChange={(value) => update('mrp', 'fontSize', value)} />
                <SelectField label="Font weight" value={settings.mrp.fontWeight} options={weightOptions} onChange={(value) => update('mrp', 'fontWeight', Number(value))} />
                <ColorField label="Font color" value={settings.mrp.color} onChange={(value) => update('mrp', 'color', value)} />
                <SelectField label="Alignment" value={settings.mrp.align} options={alignmentOptions} onChange={(value) => update('mrp', 'align', value)} />
                <label className="mrp-design-checkbox">
                  <input type="checkbox" checked={settings.mrp.strikethrough} onChange={(event) => update('mrp', 'strikethrough', event.target.checked)} />
                  Strikethrough
                </label>
                {positionFields('mrp', 'MRP')}
              </DesignSection>

              <DesignSection title="Yellow Label">
                <ColorField label="Background color" value={settings.label.backgroundColor} onChange={(value) => update('label', 'backgroundColor', value)} />
                <ColorField label="Text color" value={settings.label.color} onChange={(value) => update('label', 'color', value)} />
                <NumberField label="Font size" value={settings.label.fontSize} min={4} max={18} suffix="pt" onChange={(value) => update('label', 'fontSize', value)} />
                <NumberField label="Width" value={settings.label.widthPercent} min={10} max={100} suffix="%" onChange={(value) => update('label', 'widthPercent', value)} />
                <NumberField label="Height" value={settings.label.heightMm} min={1} max={15} step={0.5} suffix="mm" onChange={(value) => update('label', 'heightMm', value)} />
                {positionFields('label', 'yellow label')}
              </DesignSection>

              <DesignSection title="Disclaimer">
                <NumberField label="Font size" value={settings.disclaimer.fontSize} min={4} max={14} suffix="pt" onChange={(value) => update('disclaimer', 'fontSize', value)} />
                <ColorField label="Font color" value={settings.disclaimer.color} onChange={(value) => update('disclaimer', 'color', value)} />
                <SelectField label="Alignment" value={settings.disclaimer.align} options={alignmentOptions} onChange={(value) => update('disclaimer', 'align', value)} />
                {positionFields('disclaimer', 'disclaimer')}
              </DesignSection>

              <DesignSection title="Tag Design">
                <ColorField label="Border color" value={settings.tag.borderColor} onChange={(value) => update('tag', 'borderColor', value)} />
                <NumberField label="Border thickness" value={settings.tag.borderWidthMm} min={0.1} max={2} step={0.1} suffix="mm" onChange={(value) => update('tag', 'borderWidthMm', value)} />
                <NumberField label="Internal padding" value={settings.tag.paddingMm} min={0} max={10} step={0.5} suffix="mm" onChange={(value) => update('tag', 'paddingMm', value)} />
                <NumberField label="Element spacing" value={settings.tag.spacingMm} min={0} max={8} step={0.5} suffix="mm" onChange={(value) => update('tag', 'spacingMm', value)} />
                <NumberField label="Left section" value={settings.tag.leftPercent} min={20} max={80} suffix="%" onChange={(value) => update('tag', 'leftPercent', value)} />
                <Field label="Right section"><output>{100 - settings.tag.leftPercent}%</output></Field>
              </DesignSection>
            </fieldset>
          </div>

          <aside className="mrp-design-preview">
            <h3>Live print-size preview</h3>
            <p>Live preview fits this panel; tag proportions stay accurate and print dimensions are unchanged.</p>
            {previewProducts.length > 0 && (
              <Field label="Preview product">
                <select
                  value={previewProduct ? String(previewProduct.productId) : ''}
                  onChange={(event) => onSelectPreviewProduct(event.target.value)}
                >
                  {previewProducts.map((product) => (
                    <option key={product.queueId} value={String(product.productId)}>
                      {product.name || 'Unnamed product'} · {product.barcode || 'No barcode'}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <div className="mrp-design-live-preview" ref={previewRef}>
              <div
                className="mrp-design-preview-frame"
                style={{
                  '--mrp-preview-scale': previewScale,
                  height: `${PREVIEW_TAG_HEIGHT_MM * previewScale}mm`
                }}
              >
                {previewProduct
                  ? <MRPStripPrintTag product={previewProduct} design={settings} />
                  : <div className="mrp-design-empty-preview">Scan a product to preview its real details.</div>}
              </div>
            </div>
            <p className="mrp-design-save-hint">
              {hasUnsavedChanges
                ? 'Unsaved changes: print uses this draft now; save it to keep it for this store.'
                : isPersisted
                  ? 'Preview and print use the saved design for this store.'
                  : 'The default design is active. Save after customizing to keep it for this store.'}
            </p>
          </aside>
        </div>

        <footer className="mrp-design-actions">
          <button type="button" onClick={onClose}><ArrowLeft size={15} /> Back</button>
          <div className="mrp-design-feedback" aria-live="polite">
            {!isDesignReady && (
              <span role={loadError ? 'alert' : 'status'}>
                {loadError || 'Loading saved store design…'}
                {loadError && <button type="button" onClick={onRetry}>Retry</button>}
              </span>
            )}
            {saveError && <span className="error" role="alert">{saveError}</span>}
            {saveStatus && <span className="success" role="status">{saveStatus}</span>}
            {isDesignReady && !canManageDesign && (
              <span role="status">Saving this design requires product-management authorization.</span>
            )}
            {isDesignReady && hasUnsavedChanges && !saveError && !saveStatus && (
              <span role="status">Unsaved design changes.</span>
            )}
          </div>
          <div>
            <button
              type="button"
              className="save"
              onClick={onSave}
              disabled={!isDesignReady || !canManageDesign || !hasUnsavedChanges || isSaving}
            >
              <Save size={15} /> {isSaving ? 'Saving…' : 'Save Design'}
            </button>
            <button type="button" onClick={onReset} disabled={isSaving}><RotateCcw size={15} /> Reset Default</button>
            <button type="button" className="primary" onClick={onPreview} disabled={!canPreview || isSaving}><Printer size={15} /> Preview A4</button>
          </div>
        </footer>
      </section>
    </div>
  );
}
