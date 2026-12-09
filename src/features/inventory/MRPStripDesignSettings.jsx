import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Plus,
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
  CUSTOM_GRID_MIN_TAG_MM,
  getDividerPositionLimits,
  getPrintLayoutInfo,
  getPrintTagDimensions,
  moveDesignPositionByPixels,
  MAX_PRINT_ELEMENT_SIZE,
  normalizeDesignSettings,
  updateDesignAndCellDesigns,
  nudgeDesignPosition,
  PRINT_PAGE_MARGIN_MM,
  PRINT_LAYOUTS
} from '../../utils/mrpStripPrinter';

const POSITIONABLE_ELEMENTS = {
  salePrice: { label: 'Sale price', section: 'salePrice', xField: 'xMm', yField: 'yMm', rotationField: 'rotationDeg', flipXField: 'flipX', flipYField: 'flipY' },
  discount: { label: 'Discount', section: 'discount', xField: 'xMm', yField: 'yMm', rotationField: 'rotationDeg', flipXField: 'flipX', flipYField: 'flipY' },
  productName: { label: 'Product name', section: 'productName', xField: 'xMm', yField: 'yMm', rotationField: 'rotationDeg', flipXField: 'flipX', flipYField: 'flipY' },
  packSize: { label: 'Pack size', section: 'nmMart', xField: 'packXmm', yField: 'packYmm', rotationField: 'packRotationDeg', flipXField: 'packFlipX', flipYField: 'packFlipY' },
  barcode: { label: 'Barcode', section: 'nmMart', xField: 'barcodeXmm', yField: 'barcodeYmm', rotationField: 'barcodeRotationDeg', flipXField: 'barcodeFlipX', flipYField: 'barcodeFlipY' },
  qr: { label: 'QR code', section: 'nmMart', xField: 'qrXmm', yField: 'qrYmm', rotationField: 'qrRotationDeg', flipXField: 'qrFlipX', flipYField: 'qrFlipY' },
  mrp: { label: 'MRP', section: 'mrp', xField: 'xMm', yField: 'yMm', rotationField: 'rotationDeg', flipXField: 'flipX', flipYField: 'flipY' },
  saving: { label: 'Saving', section: 'nmMart', xField: 'savingXmm', yField: 'savingYmm', rotationField: 'savingRotationDeg', flipXField: 'savingFlipX', flipYField: 'savingFlipY' },
  brand: { label: 'NM MART heading', section: 'nmMart', xField: 'brandXmm', yField: 'brandYmm', rotationField: 'brandRotationDeg', flipXField: 'brandFlipX', flipYField: 'brandFlipY' },
  label: { label: 'Yellow label', section: 'label', xField: 'xMm', yField: 'yMm', rotationField: 'rotationDeg', flipXField: 'flipX', flipYField: 'flipY' },
  disclaimer: { label: 'Disclaimer', section: 'disclaimer', xField: 'xMm', yField: 'yMm', rotationField: 'rotationDeg', flipXField: 'flipX', flipYField: 'flipY' }
};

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
  const inputRef = useRef(null);
  useEffect(() => {
    if (document.activeElement !== inputRef.current) setInputValue(String(value));
  }, [value]);

  const commitInputValue = () => {
    const number = Number(inputValue);
    if (inputValue === '' || !Number.isFinite(number) || number < min || number > max) {
      setInputValue(String(value));
      return;
    }
    if (number !== value) onChange(number);
    setInputValue(String(number));
  };

  return (
    <Field label={label}>
      <span className="mrp-design-number-input">
        <input
          ref={inputRef}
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
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              commitInputValue();
            }
          }}
          onBlur={commitInputValue}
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

function DesignSection({ title, children, className = '' }) {
  return (
    <section className={`mrp-design-section${className ? ` ${className}` : ''}`}>
      <h3>{title}</h3>
      <div className="mrp-design-fields">{children}</div>
    </section>
  );
}

export default function MRPStripDesignSettings({
  settings: baseSettings,
  setSettings,
  previewProduct,
  previewProducts,
  onSelectPreviewProduct,
  isDesignReady,
  loadError,
  canManageDesign,
  hasUnsavedChanges,
  designCollection,
  activeDesignId,
  designName,
  setDesignName,
  isCreatingDesign,
  isSaving,
  saveError,
  saveStatus,
  canPreview,
  printLayout,
  onPrintLayoutChange,
  onRetry,
  onSave,
  onSelectDesign,
  onCreateNewDesign,
  onRenameDesign,
  onDuplicateDesign,
  onDeleteDesign,
  onSetDefault,
  onRestoreOriginal,
  onReset,
  onPreview,
  onClose
}) {
  const previewRef = useRef(null);
  const customGridSectionRef = useRef(null);
  const designDragRef = useRef(null);
  const [previewScale, setPreviewScale] = useState(1);
  const [previewMode, setPreviewMode] = useState('sheet');
  const [selectedCells, setSelectedCells] = useState([]);
  const [elementToAdd, setElementToAdd] = useState('');
  const [placementElement, setPlacementElement] = useState('');
  const [placementMessage, setPlacementMessage] = useState('');
  const [selectedLineId, setSelectedLineId] = useState('');
  const [selectedCustomTextId, setSelectedCustomTextId] = useState('');
  const [selectedDividerSide, setSelectedDividerSide] = useState('header');
  const [isTableSettingsOpen, setIsTableSettingsOpen] = useState(false);
  const selectedCellIndex = selectedCells[0];
  const selectedCellDesign = selectedCellIndex === undefined
    ? null
    : baseSettings.customGrid.cellDesigns[selectedCellIndex];
  const settings = selectedCellDesign
    ? normalizeDesignSettings({
        ...baseSettings,
        ...selectedCellDesign,
        customGrid: baseSettings.customGrid
      })
    : baseSettings;
  const dividerTagDimensions = getPrintTagDimensions(printLayout, settings.tag, baseSettings.customGrid);
  const dividerPositionLimits = getDividerPositionLimits(
    dividerTagDimensions.widthMm,
    dividerTagDimensions.heightMm
  );

  useEffect(() => {
    const cellCount = baseSettings.customGrid.rows * baseSettings.customGrid.columns;
    setSelectedCells((previous) => previous.filter((cellIndex) => cellIndex < cellCount));
  }, [baseSettings.customGrid.rows, baseSettings.customGrid.columns]);

  const patchSection = (section, changes) => {
    const changeTemplate = (currentSettings, templateId) => normalizeDesignSettings({
      ...currentSettings,
      templateId
    });
    setSettings((previous) => {
      if (section === 'templateId') {
        return changeTemplate(previous, changes.templateId);
      }
      if (section === 'customGrid') {
        return normalizeDesignSettings({
          ...previous,
          customGrid: { ...previous.customGrid, ...changes }
        });
      }
      if (selectedCells.length === 0) {
        return updateDesignAndCellDesigns(previous, (currentSettings) => normalizeDesignSettings({
          ...currentSettings,
          [section]: { ...currentSettings[section], ...changes }
        }));
      }

      const cellDesigns = { ...previous.customGrid.cellDesigns };
      selectedCells.forEach((cellIndex) => {
        const currentCell = cellDesigns[cellIndex]
          ? { ...previous, ...cellDesigns[cellIndex], customGrid: previous.customGrid }
          : previous;
        cellDesigns[cellIndex] = normalizeDesignSettings({
          ...currentCell,
          [section]: { ...currentCell[section], ...changes }
        });
      });
      return normalizeDesignSettings({
        ...previous,
        customGrid: { ...previous.customGrid, cellDesigns }
      });
    });
  };

  const patchCustomLines = (updater) => {
    setSettings((previous) => {
      const applyLines = (currentSettings) => {
        const currentLines = Array.isArray(currentSettings.customLines) ? currentSettings.customLines : [];
        const nextLines = typeof updater === 'function' ? updater(currentLines) : updater;
        return normalizeDesignSettings({ ...currentSettings, customLines: nextLines });
      };
      if (selectedCells.length === 0) {
        return updateDesignAndCellDesigns(previous, applyLines);
      }
      const cellDesigns = { ...previous.customGrid.cellDesigns };
      selectedCells.forEach((cellIndex) => {
        const currentCell = cellDesigns[cellIndex]
          ? { ...previous, ...cellDesigns[cellIndex], customGrid: previous.customGrid }
          : previous;
        cellDesigns[cellIndex] = applyLines(currentCell);
      });
      return normalizeDesignSettings({
        ...applyLines(previous),
        customGrid: { ...previous.customGrid, cellDesigns }
      });
    });
  };
  const patchCustomTexts = (updater) => {
    setSettings((previous) => {
      const applyTexts = (currentSettings) => {
        const currentTexts = Array.isArray(currentSettings.customTexts) ? currentSettings.customTexts : [];
        const nextTexts = typeof updater === 'function' ? updater(currentTexts) : updater;
        return normalizeDesignSettings({ ...currentSettings, customTexts: nextTexts });
      };
      if (selectedCells.length === 0) {
        return updateDesignAndCellDesigns(previous, applyTexts);
      }
      const cellDesigns = { ...previous.customGrid.cellDesigns };
      selectedCells.forEach((cellIndex) => {
        const currentCell = cellDesigns[cellIndex]
          ? { ...previous, ...cellDesigns[cellIndex], customGrid: previous.customGrid }
          : previous;
        cellDesigns[cellIndex] = applyTexts(currentCell);
      });
      return normalizeDesignSettings({
        ...applyTexts(previous),
        customGrid: { ...previous.customGrid, cellDesigns }
      });
    });
  };

  useEffect(() => {
    const container = previewRef.current;
    if (!container) return undefined;

    const fitPreview = () => {
      const page = container.querySelector('.mrp-design-page-preview');
      if (!page || page.offsetWidth === 0 || page.offsetHeight === 0 || !container.clientWidth || !container.clientHeight) return;
      const nextScale = Math.min(
        1,
        container.clientWidth / page.offsetWidth,
        container.clientHeight / page.offsetHeight
      );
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
  }, [settings.tag.heightMm, settings.tag.widthMm, printLayout, settings.customGrid, previewMode, selectedCellIndex]);

  const handlePreviewPointerDown = (event) => {
    if (placementElement) return;
    const target = event.target.closest?.('[data-design-drag="true"], [data-built-in-divider]');
    if (!target) return;
    if (target.dataset.builtInDivider) {
      const side = target.dataset.builtInDivider;
      event.preventDefault();
      target.setPointerCapture(event.pointerId);
      setElementToAdd('dividerLine');
      setSelectedLineId('');
      setSelectedDividerSide(side);
      designDragRef.current = {
        pointerId: event.pointerId,
        builtInDivider: side,
        startX: event.clientX,
        startY: event.clientY,
        initialX: side === 'header'
          ? settings.nmMart.headerDividerXmm
          : settings.nmMart.footerDividerXmm,
        initialY: side === 'header'
          ? settings.nmMart.headerDividerYmm
          : settings.nmMart.footerDividerYmm
      };
      return;
    }
    if (target.dataset.customLineId) {
      const line = settings.customLines.find((item) => item.id === target.dataset.customLineId);
      if (!line) return;
      event.preventDefault();
      target.setPointerCapture(event.pointerId);
      const action = target.dataset.customLineAction || 'move';
      const lineElement = target.closest('.mrp-custom-line');
      const lineRect = lineElement?.getBoundingClientRect();
      const lineCenterX = lineRect
        ? lineRect.left + lineRect.width / 2
        : event.clientX;
      const lineCenterY = lineRect
        ? lineRect.top + lineRect.height / 2
        : event.clientY;
      const initialPointerAngle = Math.atan2(
        event.clientY - lineCenterY,
        event.clientX - lineCenterX
      ) * 180 / Math.PI;
      designDragRef.current = {
        pointerId: event.pointerId,
        customLineId: line.id,
        customLineAction: action,
        startX: event.clientX,
        startY: event.clientY,
        initialX: line.xMm,
        initialY: line.yMm,
        initialLength: line.lengthMm,
        initialRotation: line.rotationDeg,
        initialPointerAngle,
        lineCenterX,
        lineCenterY
      };
      setSelectedLineId(line.id);
      setElementToAdd('dividerLine');
      return;
    }
    if (target.dataset.customTextId) {
      const item = settings.customTexts.find((text) => text.id === target.dataset.customTextId);
      if (!item) return;
      event.preventDefault();
      target.setPointerCapture(event.pointerId);
      setSelectedCustomTextId(item.id);
      setElementToAdd('customText');
      designDragRef.current = {
        pointerId: event.pointerId,
        customTextId: item.id,
        startX: event.clientX,
        startY: event.clientY,
        initialX: item.xMm,
        initialY: item.yMm
      };
      return;
    }
    const { designSection, designXField, designYField } = target.dataset;
    if (!settings[designSection] || !Number.isFinite(settings[designSection][designXField]) || !Number.isFinite(settings[designSection][designYField])) return;
    event.preventDefault();
    target.setPointerCapture(event.pointerId);
    designDragRef.current = {
      pointerId: event.pointerId,
      section: designSection,
      xField: designXField,
      yField: designYField,
      startX: event.clientX,
      startY: event.clientY,
      initialX: settings[designSection][designXField],
      initialY: settings[designSection][designYField]
    };
  };
  const handlePreviewPointerMove = (event) => {
    const drag = designDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const positionLimits = dividerPositionLimits;
    const nextPosition = moveDesignPositionByPixels(
      drag.initialX,
      drag.initialY,
      event.clientX - drag.startX,
      event.clientY - drag.startY,
      previewScale,
      positionLimits.x,
      positionLimits.y
    );
    if (drag.builtInDivider) {
      const side = drag.builtInDivider;
      setSettings((previous) => normalizeDesignSettings({
        ...previous,
        nmMart: {
          ...previous.nmMart,
          [side === 'header' ? 'headerDividerXmm' : 'footerDividerXmm']: nextPosition.x,
          [side === 'header' ? 'headerDividerYmm' : 'footerDividerYmm']: nextPosition.y
        }
      }));
      return;
    }
    if (drag.customLineId) {
      if (drag.customLineAction === 'resize') {
        const millimetersPerPixel = 25.4 / (96 * previewScale);
        const angle = (drag.initialRotation || 0) * Math.PI / 180;
        const deltaX = event.clientX - drag.startX;
        const deltaY = event.clientY - drag.startY;
        const projectedDelta = (deltaX * Math.cos(angle) + deltaY * Math.sin(angle)) * millimetersPerPixel;
        const nextLength = Math.max(5, Math.min(200, Number((drag.initialLength + projectedDelta).toFixed(1))));
        patchCustomLines((lines) => lines.map((line) => (
          line.id === drag.customLineId ? { ...line, lengthMm: nextLength } : line
        )));
        return;
      }
      if (drag.customLineAction === 'rotate') {
        const currentPointerAngle = Math.atan2(
          event.clientY - drag.lineCenterY,
          event.clientX - drag.lineCenterX
        ) * 180 / Math.PI;
        let angleDelta = currentPointerAngle - drag.initialPointerAngle;
        if (angleDelta > 180) angleDelta -= 360;
        if (angleDelta < -180) angleDelta += 360;
        const nextRotation = Number(Math.max(-180, Math.min(180, drag.initialRotation + angleDelta)).toFixed(1));
        patchCustomLines((lines) => lines.map((line) => (
          line.id === drag.customLineId ? { ...line, rotationDeg: nextRotation } : line
        )));
        return;
      }
      patchCustomLines((lines) => lines.map((line) => (
        line.id === drag.customLineId
          ? { ...line, xMm: nextPosition.x, yMm: nextPosition.y }
          : line
      )));
      return;
    }
    if (drag.customTextId) {
      patchCustomTexts((items) => items.map((item) => (
        item.id === drag.customTextId
          ? { ...item, xMm: nextPosition.x, yMm: nextPosition.y }
          : item
      )));
      return;
    }
    patchSection(drag.section, {
      [drag.xField]: nextPosition.x,
      [drag.yField]: nextPosition.y
    });
  };
  const handlePreviewPointerEnd = (event) => {
    if (designDragRef.current?.pointerId === event.pointerId) designDragRef.current = null;
  };

  const update = (section, field, value) => {
    patchSection(section, { [field]: value });
  };
  const alignmentOptions = DESIGN_ALIGNMENTS.map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) }));
  const weightOptions = DESIGN_FONT_WEIGHTS.map((value) => ({ value, label: String(value) }));
  const fontOptions = DESIGN_FONT_FAMILIES.map((value) => ({ value, label: value }));
  const templateOptions = [
    { value: 'classic', label: 'Original 12-tag design' },
    { value: 'nmMart', label: 'NM MART PRICE' }
  ];
  const allElementLabels = {
    salePrice: 'Sale rate / selling price',
    discount: 'Discount %',
    productName: 'Product name',
    packSize: 'Pack size',
    barcode: 'Vertical barcode number',
    qr: 'QR code',
    mrp: 'MRP',
    saving: 'Saving amount',
    brand: 'NM MART heading',
    label: 'Yellow label',
    disclaimer: 'Disclaimer',
    dividerLine: 'Divider line',
    customText: 'Custom text'
  };
  const availableElementLabels = allElementLabels;
  const availablePositionElements = Object.keys(POSITIONABLE_ELEMENTS)
    .filter((field) => Object.prototype.hasOwnProperty.call(availableElementLabels, field));
  const activeElementToAdd = Object.prototype.hasOwnProperty.call(availableElementLabels, elementToAdd)
    ? elementToAdd
    : '';
  const activePositionElement = availablePositionElements.includes(activeElementToAdd)
    ? activeElementToAdd
    : '';
  const grid = baseSettings.customGrid;
  const gridLayout = getPrintLayoutInfo('custom', grid);
  const previewPageInfo = getPrintLayoutInfo(printLayout, grid);
  const singleTagIndex = selectedCellIndex ?? 0;
  const selectedPreviewTagDimensions = getPrintTagDimensions(
    printLayout,
    settings.tag,
    baseSettings.customGrid
  );
  const previewPageWidthMm = previewMode === 'single'
    ? selectedPreviewTagDimensions.widthMm
    : previewPageInfo.pageWidthMm;
  const previewPageHeightMm = previewMode === 'single'
    ? selectedPreviewTagDimensions.heightMm
    : previewPageInfo.pageHeightMm;
  const previewPageMarginMm = previewMode === 'single'
    ? 0
    : (previewPageWidthMm - previewPageInfo.printableWidthMm) / 2;
  const previewTableWidthMm = previewMode === 'single'
    ? selectedPreviewTagDimensions.widthMm
    : printLayout === 'custom'
      ? gridLayout.tableWidthMm
      : previewPageInfo.columns * previewPageInfo.tagWidthMm
        + (previewPageInfo.columns - 1) * (previewPageInfo.horizontalGapMm || 0);
  const previewTableHeightMm = previewMode === 'single'
    ? selectedPreviewTagDimensions.heightMm
    : printLayout === 'custom'
      ? gridLayout.tableHeightMm
      : previewPageInfo.rows * previewPageInfo.tagHeightMm
        + (previewPageInfo.rows - 1) * (previewPageInfo.verticalGapMm || 0);
  const previewAlignment = previewMode === 'single'
    ? 'left'
    : printLayout === 'custom' ? grid.alignment : 'center';
  const updateGrid = (changes) => {
    setSettings((previous) => normalizeDesignSettings({
      ...previous,
      customGrid: { ...previous.customGrid, ...changes }
    }));
    onPrintLayoutChange('custom');
  };
  const setPageSize = (pageSize) => {
    const dimensions = pageSize === 'a4Portrait'
      ? { pageWidthMm: 210, pageHeightMm: 297 }
      : pageSize === 'a4Landscape'
        ? { pageWidthMm: 297, pageHeightMm: 210 }
        : { pageWidthMm: grid.pageWidthMm, pageHeightMm: grid.pageHeightMm };
    const printableWidthMm = dimensions.pageWidthMm - PRINT_PAGE_MARGIN_MM * 2;
    const printableHeightMm = dimensions.pageHeightMm - PRINT_PAGE_MARGIN_MM * 2;
    updateGrid({
      pageSize,
      ...dimensions,
      tableOffsetXmm: Math.max(-dimensions.pageWidthMm, Math.min(dimensions.pageWidthMm, grid.tableOffsetXmm)),
      tableOffsetYmm: Math.max(-dimensions.pageHeightMm, Math.min(dimensions.pageHeightMm, grid.tableOffsetYmm)),
      columns: Math.min(grid.columns, Math.floor(printableWidthMm / CUSTOM_GRID_MIN_TAG_MM)),
      rows: Math.min(grid.rows, Math.floor(printableHeightMm / CUSTOM_GRID_MIN_TAG_MM))
    });
  };
  const setCustomPageDimension = (field, value) => {
    const pageWidthMm = field === 'pageWidthMm' ? value : grid.pageWidthMm;
    const pageHeightMm = field === 'pageHeightMm' ? value : grid.pageHeightMm;
    updateGrid({
      [field]: value,
      tableOffsetXmm: Math.max(-pageWidthMm, Math.min(pageWidthMm, grid.tableOffsetXmm)),
      tableOffsetYmm: Math.max(-pageHeightMm, Math.min(pageHeightMm, grid.tableOffsetYmm)),
      columns: Math.min(grid.columns, Math.floor((pageWidthMm - PRINT_PAGE_MARGIN_MM * 2) / CUSTOM_GRID_MIN_TAG_MM)),
      rows: Math.min(grid.rows, Math.floor((pageHeightMm - PRINT_PAGE_MARGIN_MM * 2) / CUSTOM_GRID_MIN_TAG_MM))
    });
  };
  const setTableWidth = (tableWidthMm) => {
    const columnWidthMm = (tableWidthMm - (grid.columns - 1) * grid.horizontalGapMm) / grid.columns;
    if (columnWidthMm < 1) return;
    updateGrid({ columnWidthMm: Number(columnWidthMm.toFixed(2)) });
  };
  const setTableHeight = (tableHeightMm) => {
    const rowHeightMm = (tableHeightMm - (grid.rows - 1) * grid.verticalGapMm) / grid.rows;
    if (rowHeightMm < 1) return;
    updateGrid({ rowHeightMm: Number(rowHeightMm.toFixed(2)) });
  };
  const openCustomTable = () => {
    const shouldOpen = !isTableSettingsOpen;
    setIsTableSettingsOpen(shouldOpen);
    if (!shouldOpen) return;
    onPrintLayoutChange('custom');
    requestAnimationFrame(() => {
      customGridSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  };
  const addSelectedElement = () => {
    if (!activeElementToAdd) return;
    if (activeElementToAdd === 'dividerLine') {
      const id = `line-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      patchCustomLines((lines) => [
        ...lines,
        {
          id,
          color: '#111111',
          widthMm: 0.45,
          lengthMm: 30,
          xMm: 0,
          yMm: 0,
          rotationDeg: 0
        }
      ]);
      setSelectedLineId(id);
      setPlacementMessage('Divider line added. Drag it or use the controls to position it.');
      setPlacementElement('');
      return;
    }
    if (activeElementToAdd === 'customText') {
      const id = `text-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      patchCustomTexts((items) => [
        ...items,
        {
          id,
          text: 'Text',
          fontSize: 8,
          fontFamily: 'Arial',
          fontWeight: 700,
          color: '#111111',
          align: 'center',
          xMm: 0,
          yMm: 0,
          rotationDeg: 0,
          flipX: false,
          flipY: false,
          visible: true
        }
      ]);
      setSelectedCustomTextId(id);
      setPlacementMessage(previewProduct ? '' : 'Custom text added. Add a product to preview and place it.');
      setPlacementElement(previewProduct ? `customText:${id}` : '');
      return;
    }
    if (!previewProduct) {
      setPlacementElement('');
      update('visibility', activeElementToAdd, true);
      setPlacementMessage('Add a product to the print queue to place this element on the preview.');
      return;
    }
    setSettings((previous) => normalizeDesignSettings({
      ...previous,
      visibility: { ...previous.visibility, [activeElementToAdd]: true }
    }));
    setPlacementMessage('');
    setPlacementElement((current) => current === activeElementToAdd ? '' : activeElementToAdd);
  };
  const selectCell = (cellIndex, event) => {
    setSelectedCells((previous) => (
      event.ctrlKey || event.metaKey || event.shiftKey
        ? previous.includes(cellIndex)
          ? previous.filter((index) => index !== cellIndex)
          : [...previous, cellIndex].sort((a, b) => a - b)
        : [cellIndex]
    ));
  };
  const getCellSettings = (cellIndex) => {
    const cellDesign = baseSettings.customGrid.cellDesigns[cellIndex];
    return cellDesign
      ? normalizeDesignSettings({
          ...baseSettings,
          ...cellDesign,
          customGrid: baseSettings.customGrid
        })
      : baseSettings;
  };
  const handlePreviewCellClick = (cellIndex, event) => {
    if (!placementElement) {
      if (printLayout === 'custom') selectCell(cellIndex, event);
      return;
    }

    if (placementElement.startsWith('customText:')) {
      if (!previewProduct) return;
      const customTextId = placementElement.slice('customText:'.length);
      const currentCellSettings = printLayout === 'custom'
        ? getCellSettings(cellIndex)
        : baseSettings;
      const customText = currentCellSettings.customTexts.find((item) => item.id === customTextId);
      const element = Array.from(event.currentTarget.querySelectorAll('[data-custom-text-id]'))
        .find((item) => item.dataset.customTextId === customTextId);
      if (!customText || !element) {
        setPlacementMessage('Could not place custom text in this tag.');
        return;
      }
      const elementBounds = element.getBoundingClientRect();
      const nextPosition = moveDesignPositionByPixels(
        customText.xMm,
        customText.yMm,
        event.clientX - (elementBounds.left + elementBounds.width / 2),
        event.clientY - (elementBounds.top + elementBounds.height / 2),
        previewScale
      );
      if (printLayout === 'custom') {
        const targetCells = selectedCells.length > 1 && selectedCells.includes(cellIndex)
          ? selectedCells
          : [cellIndex];
        setSelectedCells(targetCells);
        setSettings((previous) => {
          const cellDesigns = { ...previous.customGrid.cellDesigns };
          targetCells.forEach((targetCellIndex) => {
            const currentCell = cellDesigns[targetCellIndex]
              ? normalizeDesignSettings({
                  ...previous,
                  ...cellDesigns[targetCellIndex],
                  customGrid: previous.customGrid
                })
              : previous;
            cellDesigns[targetCellIndex] = normalizeDesignSettings({
              ...currentCell,
              customTexts: currentCell.customTexts.map((item) => (
                item.id === customTextId
                  ? { ...item, xMm: nextPosition.x, yMm: nextPosition.y }
                  : item
              ))
            });
          });
          return normalizeDesignSettings({
            ...previous,
            customGrid: { ...previous.customGrid, cellDesigns }
          });
        });
      } else {
        setSettings((previous) => normalizeDesignSettings({
          ...previous,
          customTexts: previous.customTexts.map((item) => (
            item.id === customTextId
              ? { ...item, xMm: nextPosition.x, yMm: nextPosition.y }
              : item
          ))
        }));
      }
      setSelectedCustomTextId(customTextId);
      setPlacementElement('');
      setPlacementMessage('');
      return;
    }

    const position = POSITIONABLE_ELEMENTS[placementElement];
    if (!position || !previewProduct) return;
    const element = event.currentTarget.querySelector(
      `[data-design-section="${position.section}"][data-design-x-field="${position.xField}"][data-design-y-field="${position.yField}"]`
    );
    if (!element) {
      setPlacementMessage(`Could not place ${availableElementLabels[placementElement]} in this tag.`);
      return;
    }

    const currentCellSettings = printLayout === 'custom'
      ? getCellSettings(cellIndex)
      : baseSettings;
    const elementBounds = element.getBoundingClientRect();
    const nextPosition = moveDesignPositionByPixels(
      currentCellSettings[position.section][position.xField],
      currentCellSettings[position.section][position.yField],
      event.clientX - (elementBounds.left + elementBounds.width / 2),
      event.clientY - (elementBounds.top + elementBounds.height / 2),
      previewScale
    );
    const positionChanges = {
      [position.xField]: nextPosition.x,
      [position.yField]: nextPosition.y
    };

    if (printLayout === 'custom') {
      const targetCells = selectedCells.length > 1 && selectedCells.includes(cellIndex)
        ? selectedCells
        : [cellIndex];
      setSelectedCells(targetCells);
      setSettings((previous) => {
        const cellDesigns = { ...previous.customGrid.cellDesigns };
        targetCells.forEach((targetCellIndex) => {
          const currentCell = cellDesigns[targetCellIndex]
            ? normalizeDesignSettings({
                ...previous,
                ...cellDesigns[targetCellIndex],
                customGrid: previous.customGrid
              })
            : previous;
          cellDesigns[targetCellIndex] = normalizeDesignSettings({
            ...currentCell,
            visibility: { ...currentCell.visibility, [placementElement]: true },
            [position.section]: {
              ...currentCell[position.section],
              ...positionChanges
            }
          });
        });
        return normalizeDesignSettings({
          ...previous,
          customGrid: { ...previous.customGrid, cellDesigns }
        });
      });
    } else {
      setSelectedCells([]);
      setSettings((previous) => normalizeDesignSettings({
        ...previous,
        visibility: { ...previous.visibility, [placementElement]: true },
        [position.section]: {
          ...previous[position.section],
          ...positionChanges
        }
      }));
    }
    setPlacementElement('');
    setPlacementMessage('');
  };
  const clearSelectedCellDesigns = () => {
    const cellDesigns = { ...baseSettings.customGrid.cellDesigns };
    selectedCells.forEach((cellIndex) => delete cellDesigns[cellIndex]);
    updateGrid({ cellDesigns });
  };
  const duplicateSelectedCellDesign = () => {
    if (selectedCells.length === 0) return;
    const source = selectedCellDesign || settings;
    const cellCount = grid.rows * grid.columns;
    const targetCells = selectedCells.length > 1
      ? selectedCells.slice(1)
      : [Math.min(selectedCells[0] + 1, cellCount - 1)];
    const cellDesigns = { ...baseSettings.customGrid.cellDesigns };
    targetCells.forEach((cellIndex) => {
      if (cellIndex !== selectedCells[0]) {
        cellDesigns[cellIndex] = source;
      }
    });
    updateGrid({ cellDesigns });
  };
  const previewPrintableAreaStyle = {
    left: `${previewPageMarginMm / previewPageWidthMm * 100}%`,
    top: `${previewPageMarginMm / previewPageHeightMm * 100}%`,
    width: `${previewPageInfo.printableWidthMm / previewPageWidthMm * 100}%`,
    height: `${previewPageInfo.printableHeightMm / previewPageHeightMm * 100}%`
  };
  const previewTableOffsetX = previewMode === 'single'
    ? 0
    : previewAlignment === 'left'
    ? 0
    : previewAlignment === 'right'
      ? previewPageInfo.printableWidthMm - previewTableWidthMm
      : (previewPageInfo.printableWidthMm - previewTableWidthMm) / 2;
  const previewTableStyle = {
    left: `${(previewPageMarginMm + previewTableOffsetX + (previewMode === 'single' || printLayout !== 'custom' ? 0 : grid.tableOffsetXmm)) / previewPageWidthMm * 100}%`,
    top: `${(previewPageMarginMm + (previewMode === 'single' || printLayout !== 'custom' ? 0 : grid.tableOffsetYmm)) / previewPageHeightMm * 100}%`,
    width: `${previewTableWidthMm / previewPageWidthMm * 100}%`,
    height: `${previewTableHeightMm / previewPageHeightMm * 100}%`,
    gridTemplateColumns: `repeat(${previewMode === 'single' ? 1 : previewPageInfo.columns}, minmax(0, 1fr))`,
    gridTemplateRows: `repeat(${previewMode === 'single' ? 1 : previewPageInfo.rows}, minmax(0, 1fr))`,
    columnGap: previewMode === 'single' ? 0 : `${(previewPageInfo.horizontalGapMm || 0) / previewTableWidthMm * 100}%`,
    rowGap: previewMode === 'single' ? 0 : `${(previewPageInfo.verticalGapMm || 0) / previewTableHeightMm * 100}%`
  };
  const previewCellIndexes = previewMode === 'single'
    ? [singleTagIndex]
    : Array.from({ length: previewPageInfo.tagsPerPage }, (_, cellIndex) => cellIndex);
  const maxGridRows = Math.floor(gridLayout.printableHeightMm / CUSTOM_GRID_MIN_TAG_MM);
  const maxGridColumns = Math.floor(gridLayout.printableWidthMm / CUSTOM_GRID_MIN_TAG_MM);
  const maxElementPositionX = dividerPositionLimits.x;
  const maxElementPositionY = dividerPositionLimits.y;
  const selectedPosition = activePositionElement
    ? POSITIONABLE_ELEMENTS[activePositionElement]
    : null;
  const selectedPositionSettings = selectedPosition
    ? settings[selectedPosition.section]
    : null;
  const selectedCustomLine = settings.customLines.find((line) => line.id === selectedLineId)
    || (settings.templateId === 'classic' ? settings.customLines[0] : null)
    || null;
  const selectedCustomText = settings.customTexts.find((item) => item.id === selectedCustomTextId)
    || settings.customTexts[0]
    || null;
  const patchSelectedCustomText = (changes) => {
    if (!selectedCustomText) return;
    patchCustomTexts((items) => items.map((item) => (
      item.id === selectedCustomText.id ? { ...item, ...changes } : item
    )));
  };
  const previewOrientation = previewPageInfo.orientation;
  const layoutOptions = Object.values(PRINT_LAYOUTS).map((layout) => (
    layout.id === 'custom'
      ? { value: layout.id, label: getPrintLayoutInfo('custom', grid).label }
      : { value: layout.id, label: layout.label }
  ));
  const nudgeSelectedElement = (axis, direction) => {
    if (!selectedPosition || !selectedPositionSettings) return;
    const field = axis === 'x' ? selectedPosition.xField : selectedPosition.yField;
    const limit = axis === 'x' ? dividerPositionLimits.x : dividerPositionLimits.y;
    update(
      selectedPosition.section,
      field,
      nudgeDesignPosition(selectedPositionSettings[field], direction, limit)
    );
  };
  const selectedDividerValue = selectedCustomLine
    ? `custom:${selectedCustomLine.id}`
    : settings.templateId === 'nmMart' ? selectedDividerSide : '';
  const selectedBuiltInDivider = selectedDividerSide === 'header'
    ? {
      label: 'Top divider',
      length: 'headerDividerLengthMm',
      rotation: 'headerDividerRotationDeg',
      x: 'headerDividerXmm',
      y: 'headerDividerYmm',
      visible: 'headerDividerVisible'
    }
    : {
      label: 'Bottom divider',
      length: 'footerDividerLengthMm',
      rotation: 'footerDividerRotationDeg',
      x: 'footerDividerXmm',
      y: 'footerDividerYmm',
      visible: 'footerDividerVisible'
    };
  const selectedDividerX = selectedCustomLine
    ? selectedCustomLine.xMm
    : settings.nmMart[selectedBuiltInDivider.x];
  const selectedDividerY = selectedCustomLine
    ? selectedCustomLine.yMm
    : settings.nmMart[selectedBuiltInDivider.y];
  const selectedDividerLabel = selectedCustomLine ? 'Custom divider' : selectedBuiltInDivider.label;
  const nudgeSelectedDivider = (axis, direction) => {
    if (selectedCustomLine) {
      const field = axis === 'x' ? 'xMm' : 'yMm';
      patchCustomLines((lines) => lines.map((line) => (
        line.id === selectedCustomLine.id
          ? {
            ...line,
            [field]: nudgeDesignPosition(
              line[field],
              direction,
              axis === 'x' ? dividerPositionLimits.x : dividerPositionLimits.y
            )
          }
          : line
      )));
      return;
    }

    const field = axis === 'x' ? selectedBuiltInDivider.x : selectedBuiltInDivider.y;
    update(
      'nmMart',
      field,
      nudgeDesignPosition(
        settings.nmMart[field],
        direction,
        axis === 'x' ? dividerPositionLimits.x : dividerPositionLimits.y
      )
    );
  };
  const dividerEditor = activeElementToAdd === 'dividerLine'
    ? (
      <section className="mrp-design-section mrp-divider-settings-right mrp-element-settings-section" aria-label="Divider line editing">
        <h3>Divider line settings</h3>
        <div className="mrp-divider-editor-layout">
          <div className="mrp-divider-editor-select">
            {(settings.templateId === 'nmMart' || settings.customLines.length > 0) && (
              <SelectField
                label="Select line"
                value={selectedDividerValue}
                options={[
                  ...(settings.templateId === 'nmMart'
                    ? [
                        { value: 'header', label: 'Top divider' },
                        { value: 'footer', label: 'Bottom divider' }
                      ]
                    : []),
                  ...settings.customLines.map((line, index) => ({
                    value: `custom:${line.id}`,
                    label: `Custom line ${index + 1}`
                  }))
                ]}
                onChange={(value) => {
                  if (value === 'header' || value === 'footer') {
                    setSelectedLineId('');
                    setSelectedDividerSide(value);
                  } else {
                    setSelectedLineId(value.slice('custom:'.length));
                  }
                }}
              />
            )}
            {settings.customLines.length === 0 && (
              <p className="mrp-element-selection-hint">Use + Place to add a custom line.</p>
            )}
          </div>
          <div className="mrp-divider-editor-fields">
            {selectedCustomLine ? (
              <>
                <h4>Custom divider</h4>
                <ColorField label="Line color" value={selectedCustomLine.color} onChange={(value) => patchCustomLines((lines) => lines.map((line) => (
                  line.id === selectedCustomLine.id ? { ...line, color: value } : line
                )))} />
                <NumberField label="Length" value={selectedCustomLine.lengthMm} min={1} max={MAX_PRINT_ELEMENT_SIZE} suffix="mm" onChange={(value) => patchCustomLines((lines) => lines.map((line) => (
                  line.id === selectedCustomLine.id ? { ...line, lengthMm: value } : line
                )))} />
                <NumberField label="Thickness" value={selectedCustomLine.widthMm} min={0.1} max={MAX_PRINT_ELEMENT_SIZE} step={0.1} suffix="mm" onChange={(value) => patchCustomLines((lines) => lines.map((line) => (
                  line.id === selectedCustomLine.id ? { ...line, widthMm: value } : line
                )))} />
                <NumberField label="Angle" value={selectedCustomLine.rotationDeg} min={-180} max={180} suffix="°" onChange={(value) => patchCustomLines((lines) => lines.map((line) => (
                  line.id === selectedCustomLine.id ? { ...line, rotationDeg: value } : line
                )))} />
                <NumberField label="Position X" value={selectedCustomLine.xMm} min={-dividerPositionLimits.x} max={dividerPositionLimits.x} step={0.1} suffix="mm" onChange={(value) => patchCustomLines((lines) => lines.map((line) => (
                  line.id === selectedCustomLine.id ? { ...line, xMm: value } : line
                )))} />
                <NumberField label="Position Y" value={selectedCustomLine.yMm} min={-dividerPositionLimits.y} max={dividerPositionLimits.y} step={0.1} suffix="mm" onChange={(value) => patchCustomLines((lines) => lines.map((line) => (
                  line.id === selectedCustomLine.id ? { ...line, yMm: value } : line
                )))} />
                <div className="mrp-divider-movement-actions">
                  <div className="mrp-line-rotation-actions">
                    <button type="button" onClick={() => patchCustomLines((lines) => lines.map((line) => (
                      line.id === selectedCustomLine.id ? { ...line, rotationDeg: Math.max(-180, line.rotationDeg - 15) } : line
                    )))}><RotateCcw size={14} /> Rotate left</button>
                    <button type="button" onClick={() => patchCustomLines((lines) => lines.map((line) => (
                      line.id === selectedCustomLine.id ? { ...line, rotationDeg: Math.min(180, line.rotationDeg + 15) } : line
                    )))}>Rotate right</button>
                    <button type="button" className="mrp-design-danger-button" onClick={() => {
                      patchCustomLines((lines) => lines.filter((line) => line.id !== selectedCustomLine.id));
                      setSelectedLineId('');
                    }}>Delete line</button>
                  </div>
                  <div className="mrp-position-pad" role="group" aria-label={`Move ${selectedDividerLabel}`}>
                    <span />
                    <button type="button" aria-label={`Move ${selectedDividerLabel} up`} title="Move up 0.1 mm" disabled={selectedDividerY <= -dividerPositionLimits.y} onClick={() => nudgeSelectedDivider('y', -1)}><ArrowUp size={15} /></button>
                    <span />
                    <button type="button" aria-label={`Move ${selectedDividerLabel} left`} title="Move left 0.1 mm" disabled={selectedDividerX <= -dividerPositionLimits.x} onClick={() => nudgeSelectedDivider('x', -1)}><ArrowLeft size={15} /></button>
                    <span className="mrp-position-pad-center">{DESIGN_POSITION_NUDGE_MM}</span>
                    <button type="button" aria-label={`Move ${selectedDividerLabel} right`} title="Move right 0.1 mm" disabled={selectedDividerX >= dividerPositionLimits.x} onClick={() => nudgeSelectedDivider('x', 1)}><ArrowRight size={15} /></button>
                    <span />
                    <button type="button" aria-label={`Move ${selectedDividerLabel} down`} title="Move down 0.1 mm" disabled={selectedDividerY >= dividerPositionLimits.y} onClick={() => nudgeSelectedDivider('y', 1)}><ArrowDown size={15} /></button>
                    <span />
                  </div>
                </div>
              </>
            ) : settings.templateId === 'nmMart' ? (
              <>
                <h4>{selectedBuiltInDivider.label}</h4>
                <label className="mrp-design-checkbox">
                  <input
                    type="checkbox"
                    checked={settings.nmMart[selectedBuiltInDivider.visible]}
                    onChange={(event) => update('nmMart', selectedBuiltInDivider.visible, event.target.checked)}
                  />
                  Show divider
                </label>
                <NumberField label="Length" value={settings.nmMart[selectedBuiltInDivider.length]} min={1} max={MAX_PRINT_ELEMENT_SIZE} suffix="%" onChange={(value) => update('nmMart', selectedBuiltInDivider.length, value)} />
                <ColorField label="Line color" value={settings.nmMart.dividerColor} onChange={(value) => update('nmMart', 'dividerColor', value)} />
                <NumberField label="Thickness" value={settings.nmMart.dividerWidthMm} min={0.1} max={MAX_PRINT_ELEMENT_SIZE} step={0.1} suffix="mm" onChange={(value) => update('nmMart', 'dividerWidthMm', value)} />
                <NumberField label="Angle" value={settings.nmMart[selectedBuiltInDivider.rotation]} min={-180} max={180} suffix="°" onChange={(value) => update('nmMart', selectedBuiltInDivider.rotation, value)} />
                <NumberField label="Position X" value={settings.nmMart[selectedBuiltInDivider.x]} min={-dividerPositionLimits.x} max={dividerPositionLimits.x} step={0.1} suffix="mm" onChange={(value) => update('nmMart', selectedBuiltInDivider.x, value)} />
                <NumberField label="Position Y" value={settings.nmMart[selectedBuiltInDivider.y]} min={-dividerPositionLimits.y} max={dividerPositionLimits.y} step={0.1} suffix="mm" onChange={(value) => update('nmMart', selectedBuiltInDivider.y, value)} />
                <div className="mrp-divider-movement-actions">
                  <div className="mrp-line-rotation-actions">
                    <button type="button" onClick={() => update('nmMart', selectedBuiltInDivider.rotation, Math.max(-180, settings.nmMart[selectedBuiltInDivider.rotation] - 15))}><RotateCcw size={14} /> Rotate left</button>
                    <button type="button" onClick={() => update('nmMart', selectedBuiltInDivider.rotation, Math.min(180, settings.nmMart[selectedBuiltInDivider.rotation] + 15))}>Rotate right</button>
                    {settings.nmMart[selectedBuiltInDivider.visible] && (
                      <button type="button" className="mrp-design-danger-button" onClick={() => update('nmMart', selectedBuiltInDivider.visible, false)}>Delete divider</button>
                    )}
                  </div>
                  <div className="mrp-position-pad" role="group" aria-label={`Move ${selectedDividerLabel}`}>
                    <span />
                    <button type="button" aria-label={`Move ${selectedDividerLabel} up`} title="Move up 0.1 mm" disabled={selectedDividerY <= -dividerPositionLimits.y} onClick={() => nudgeSelectedDivider('y', -1)}><ArrowUp size={15} /></button>
                    <span />
                    <button type="button" aria-label={`Move ${selectedDividerLabel} left`} title="Move left 0.1 mm" disabled={selectedDividerX <= -dividerPositionLimits.x} onClick={() => nudgeSelectedDivider('x', -1)}><ArrowLeft size={15} /></button>
                    <span className="mrp-position-pad-center">{DESIGN_POSITION_NUDGE_MM}</span>
                    <button type="button" aria-label={`Move ${selectedDividerLabel} right`} title="Move right 0.1 mm" disabled={selectedDividerX >= dividerPositionLimits.x} onClick={() => nudgeSelectedDivider('x', 1)}><ArrowRight size={15} /></button>
                    <span />
                    <button type="button" aria-label={`Move ${selectedDividerLabel} down`} title="Move down 0.1 mm" disabled={selectedDividerY >= dividerPositionLimits.y} onClick={() => nudgeSelectedDivider('y', 1)}><ArrowDown size={15} /></button>
                    <span />
                  </div>
                </div>
              </>
            ) : (
              <p className="mrp-element-selection-hint">Choose + Place to add a custom line.</p>
            )}
          </div>
        </div>
      </section>
    )
    : null;

  const customTextEditor = (
    <section className="mrp-design-section mrp-element-settings-section" aria-label="Custom text editing">
      <h3>Custom text elements</h3>
      {settings.customTexts.length > 0 ? (
        <>
          <SelectField
            label="Select text element"
            value={selectedCustomText?.id || ''}
            options={settings.customTexts.map((item, index) => ({
              value: item.id,
              label: `Text ${index + 1} · ${item.text || 'Empty'}`
            }))}
            onChange={(value) => setSelectedCustomTextId(value)}
          />
          {selectedCustomText && (
            <div className="mrp-design-fields">
              <Field label="Text">
                <input
                  type="text"
                  value={selectedCustomText.text}
                  maxLength={100}
                  onChange={(event) => patchSelectedCustomText({ text: event.target.value })}
                />
              </Field>
              <label className="mrp-design-checkbox">
                <input
                  type="checkbox"
                  checked={selectedCustomText.visible}
                  onChange={(event) => patchSelectedCustomText({ visible: event.target.checked })}
                />
                Show this text
              </label>
              <NumberField label="Font size" value={selectedCustomText.fontSize} min={1} max={MAX_PRINT_ELEMENT_SIZE} suffix="pt" onChange={(value) => patchSelectedCustomText({ fontSize: value })} />
              <SelectField label="Font family" value={selectedCustomText.fontFamily} options={fontOptions.map((font) => ({ value: font, label: font }))} onChange={(value) => patchSelectedCustomText({ fontFamily: value })} />
              <SelectField label="Font weight" value={String(selectedCustomText.fontWeight)} options={weightOptions.map((weight) => ({ value: String(weight), label: String(weight) }))} onChange={(value) => patchSelectedCustomText({ fontWeight: Number(value) })} />
              <ColorField label="Text color" value={selectedCustomText.color} onChange={(value) => patchSelectedCustomText({ color: value })} />
              <SelectField label="Alignment" value={selectedCustomText.align} options={alignmentOptions} onChange={(value) => patchSelectedCustomText({ align: value })} />
              <NumberField label="Position X" value={selectedCustomText.xMm} min={-maxElementPositionX} max={maxElementPositionX} step={0.1} suffix="mm" onChange={(value) => patchSelectedCustomText({ xMm: value })} />
              <NumberField label="Position Y" value={selectedCustomText.yMm} min={-maxElementPositionY} max={maxElementPositionY} step={0.1} suffix="mm" onChange={(value) => patchSelectedCustomText({ yMm: value })} />
              <NumberField label="Rotation" value={selectedCustomText.rotationDeg} min={-180} max={180} suffix="°" onChange={(value) => patchSelectedCustomText({ rotationDeg: value })} />
              <label className="mrp-design-checkbox">
                <input
                  type="checkbox"
                  checked={selectedCustomText.flipX}
                  onChange={(event) => patchSelectedCustomText({ flipX: event.target.checked })}
                />
                Flip horizontally
              </label>
              <label className="mrp-design-checkbox">
                <input
                  type="checkbox"
                  checked={selectedCustomText.flipY}
                  onChange={(event) => patchSelectedCustomText({ flipY: event.target.checked })}
                />
                Flip vertically
              </label>
              <div className="mrp-design-manager-actions">
                <button type="button" onClick={addSelectedElement} disabled={!isDesignReady || isSaving}>
                  <Plus size={14} /> Add another text
                </button>
                <button
                  type="button"
                  onClick={() => {
                    patchCustomTexts((items) => items.filter((item) => item.id !== selectedCustomText.id));
                    setSelectedCustomTextId('');
                    setPlacementElement((current) => current === `customText:${selectedCustomText.id}` ? '' : current);
                  }}
                >
                  Delete text
                </button>
              </div>
            </div>
          )}
        </>
      ) : (
        <p className="mrp-element-selection-hint">Use + Place to add your first independent text element.</p>
      )}
    </section>
  );

  return (
    <div className="mrp-design-overlay" role="presentation">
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
              <section className="mrp-design-section">
                <h3>Saved designs</h3>
                <div className="mrp-design-manager-controls">
                  <SelectField
                    label="Select design"
                    value={activeDesignId}
                    options={designCollection.designs.map((design) => ({
                      value: design.id,
                      label: `${design.name}${design.id === designCollection.defaultDesignId ? ' · Default' : ''}`
                    }))}
                    onChange={onSelectDesign}
                  />
                  <Field label="Design name">
                    <input maxLength={60} value={designName} onChange={(event) => setDesignName(event.target.value)} />
                  </Field>
                </div>
                <div className="mrp-design-builder-toolbar">
                  <div className="mrp-design-layout-picker">
                    <SelectField
                      label="Print layout"
                      value={printLayout}
                      options={layoutOptions}
                      onChange={onPrintLayoutChange}
                    />
                  </div>
                  <div className="mrp-design-orientation-picker">
                    <span>Page orientation</span>
                    <div className="mrp-preview-orientation-controls" role="group" aria-label="Page orientation">
                      <button
                        type="button"
                        aria-pressed={previewOrientation === 'landscape'}
                        onClick={() => setPageSize('a4Landscape')}
                        disabled={!isDesignReady || isSaving}
                      >
                        Landscape
                      </button>
                      <button
                        type="button"
                        aria-pressed={previewOrientation === 'portrait'}
                        onClick={() => setPageSize('a4Portrait')}
                        disabled={!isDesignReady || isSaving}
                      >
                        Portrait
                      </button>
                    </div>
                  </div>
                  <div className="mrp-design-add-element">
                    <SelectField
                      label="Element to add"
                      value={activeElementToAdd}
                      options={[
                        { value: '', label: 'Choose element…' },
                        ...Object.entries(availableElementLabels).map(([value, label]) => ({ value, label }))
                      ]}
                      onChange={(value) => {
                        setElementToAdd(value);
                        setPlacementElement('');
                        setPlacementMessage('');
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (placementElement) {
                          setPlacementElement('');
                          setPlacementMessage('Placement cancelled.');
                          return;
                        }
                        addSelectedElement();
                      }}
                      disabled={!isDesignReady || isSaving || !activeElementToAdd}
                      aria-label={placementElement
                        ? `Cancel placement of ${placementElement.startsWith('customText:')
                          ? 'custom text'
                          : availableElementLabels[placementElement] || 'element'}`
                        : `Place ${availableElementLabels[activeElementToAdd] || 'element'} on preview`}
                      aria-pressed={Boolean(placementElement)}
                      title={placementElement ? 'Cancel placement' : 'Choose a tag in the preview to place this element'}
                    >
                      {placementElement ? 'Cancel' : <><Plus size={16} /> Place</>}
                    </button>
                  </div>
                </div>
                <div className="mrp-design-manager-actions">
                  <button
                    type="button"
                    onClick={openCustomTable}
                    disabled={!isDesignReady}
                    aria-expanded={isTableSettingsOpen}
                    aria-controls="mrp-custom-grid-settings"
                  >
                    {isTableSettingsOpen ? 'Hide Table' : 'Table'}
                  </button>
                  <button
                    type="button"
                    onClick={onDeleteDesign}
                    disabled={isCreatingDesign || !canManageDesign || designCollection.designs.find((design) => design.id === activeDesignId)?.builtIn}
                    title={isCreatingDesign ? 'Save the new design before deleting it.' : undefined}
                  >
                    Delete
                  </button>
                  {!isCreatingDesign && (
                    <details className="mrp-design-actions-menu">
                      <summary>More actions</summary>
                      <div className="mrp-design-manager-actions">
                        <button type="button" onClick={() => onCreateNewDesign(true)} disabled={!canManageDesign}>Create New Design</button>
                        <button type="button" onClick={() => onCreateNewDesign(false)} disabled={!canManageDesign}>Create from selected</button>
                        <button type="button" onClick={onRenameDesign} disabled={!canManageDesign || !activeDesignId || designCollection.designs.find((design) => design.id === activeDesignId)?.builtIn}>Rename</button>
                        <button type="button" onClick={onDuplicateDesign} disabled={!canManageDesign}>Duplicate</button>
                        <button type="button" onClick={onSetDefault} disabled={!canManageDesign || activeDesignId === designCollection.defaultDesignId}>Set as Default</button>
                        <button type="button" onClick={onRestoreOriginal} disabled={!canManageDesign}>Restore Original Design</button>
                      </div>
                    </details>
                  )}
                </div>
                {isCreatingDesign && <p className="mrp-design-save-hint">New design draft — set a name and Save Design to store it.</p>}
              </section>

                <section
                  className="mrp-design-section"
                  id="mrp-custom-grid-settings"
                  ref={customGridSectionRef}
                  hidden={!isTableSettingsOpen}
                >
                  <h3>Page Size and Custom Table / Grid</h3>
                  <div className="mrp-design-fields">
                  <SelectField
                    label="Page size"
                    value={grid.pageSize}
                    options={[
                      { value: 'a4Portrait', label: 'A4 Portrait' },
                      { value: 'a4Landscape', label: 'A4 Landscape' },
                      { value: 'custom', label: 'Custom page size' }
                    ]}
                    onChange={setPageSize}
                  />
                  {grid.pageSize === 'custom' && (
                    <>
                      <NumberField label="Page width" value={grid.pageWidthMm} min={50} max={1000} step={1} suffix="mm" onChange={(value) => setCustomPageDimension('pageWidthMm', value)} />
                      <NumberField label="Page height" value={grid.pageHeightMm} min={50} max={1000} step={1} suffix="mm" onChange={(value) => setCustomPageDimension('pageHeightMm', value)} />
                    </>
                  )}
                  <NumberField label="Rows" value={grid.rows} min={1} max={maxGridRows} step={1} onChange={(value) => { if (Number.isInteger(value)) updateGrid({ rows: value }); }} />
                  <NumberField label="Columns" value={grid.columns} min={1} max={maxGridColumns} step={1} onChange={(value) => { if (Number.isInteger(value)) updateGrid({ columns: value }); }} />
                  <div className="mrp-grid-builder-buttons">
                    <button type="button" onClick={() => updateGrid({ rows: Math.min(maxGridRows, grid.rows + 1) })} disabled={grid.rows >= maxGridRows}>Add Row (+)</button>
                    <button type="button" onClick={() => updateGrid({ rows: Math.max(1, grid.rows - 1) })} disabled={grid.rows <= 1}>Remove Row (−)</button>
                    <button type="button" onClick={() => updateGrid({ columns: Math.min(maxGridColumns, grid.columns + 1) })} disabled={grid.columns >= maxGridColumns}>Add Column (+)</button>
                    <button type="button" onClick={() => updateGrid({ columns: Math.max(1, grid.columns - 1) })} disabled={grid.columns <= 1}>Remove Column (−)</button>
                  </div>
                  <NumberField label="Row / tag height" value={grid.rowHeightMm} min={1} max={MAX_PRINT_ELEMENT_SIZE} step={0.1} suffix="mm" onChange={(value) => updateGrid({ rowHeightMm: value })} />
                  <NumberField label="Column / tag width" value={grid.columnWidthMm} min={1} max={MAX_PRINT_ELEMENT_SIZE} step={0.1} suffix="mm" onChange={(value) => updateGrid({ columnWidthMm: value })} />
                  <NumberField label="Horizontal gap" value={grid.horizontalGapMm} min={0} max={MAX_PRINT_ELEMENT_SIZE} step={0.1} suffix="mm" onChange={(value) => updateGrid({ horizontalGapMm: value })} />
                  <NumberField label="Vertical gap" value={grid.verticalGapMm} min={0} max={MAX_PRINT_ELEMENT_SIZE} step={0.1} suffix="mm" onChange={(value) => updateGrid({ verticalGapMm: value })} />
                  <NumberField
                    label="Table width"
                    value={Number(gridLayout.tableWidthMm.toFixed(2))}
                    min={grid.columns + (grid.columns - 1) * grid.horizontalGapMm}
                    max={MAX_PRINT_ELEMENT_SIZE}
                    step={0.1}
                    suffix="mm"
                    onChange={setTableWidth}
                  />
                  <NumberField
                    label="Table height"
                    value={Number(gridLayout.tableHeightMm.toFixed(2))}
                    min={grid.rows + (grid.rows - 1) * grid.verticalGapMm}
                    max={MAX_PRINT_ELEMENT_SIZE}
                    step={0.1}
                    suffix="mm"
                    onChange={setTableHeight}
                  />
                  <NumberField
                    label="Table position X"
                    value={grid.tableOffsetXmm}
                    min={-grid.pageWidthMm}
                    max={grid.pageWidthMm}
                    step={0.1}
                    suffix="mm"
                    onChange={(value) => updateGrid({ tableOffsetXmm: value })}
                  />
                  <NumberField
                    label="Table position Y"
                    value={grid.tableOffsetYmm}
                    min={-grid.pageHeightMm}
                    max={grid.pageHeightMm}
                    step={0.1}
                    suffix="mm"
                    onChange={(value) => updateGrid({ tableOffsetYmm: value })}
                  />
                  <SelectField
                    label="Table alignment"
                    value={grid.alignment}
                    options={[
                      { value: 'left', label: 'Left' },
                      { value: 'center', label: 'Center' },
                      { value: 'right', label: 'Right' }
                    ]}
                    onChange={(value) => updateGrid({ alignment: value })}
                  />
                  <Field label="Tags per page"><output>{grid.rows * grid.columns}</output></Field>
                  <div className="mrp-grid-builder-buttons">
                    <button
                      type="button"
                      onClick={() => setSettings((previous) => normalizeDesignSettings({
                        ...settings,
                        customGrid: { ...previous.customGrid, cellDesigns: {} }
                      }))}
                    >
                      Apply design to all cells
                    </button>
                    <button type="button" onClick={duplicateSelectedCellDesign} disabled={selectedCells.length === 0}>
                      Duplicate selected cell design
                    </button>
                    <button type="button" onClick={clearSelectedCellDesigns} disabled={selectedCells.length === 0}>
                      Delete selected cell design
                    </button>
                  </div>
                  {gridLayout.fits ? (
                    <p className="mrp-grid-fit-status" role="status">
                      Fits printable area: {gridLayout.printableWidthMm} × {gridLayout.printableHeightMm} mm. One complete {grid.rows} × {grid.columns} table prints per page.
                    </p>
                  ) : (
                    <p className="mrp-grid-fit-warning" role="alert">
                      Table does not fit at this position. Printable area is {gridLayout.printableWidthMm} × {gridLayout.printableHeightMm} mm; this table is {gridLayout.tableWidthMm.toFixed(1)} × {gridLayout.tableHeightMm.toFixed(1)} mm
                      {gridLayout.overflowWidthMm > 0 ? ` (${gridLayout.overflowWidthMm.toFixed(1)} mm too wide)` : ''}
                      {gridLayout.overflowHeightMm > 0 ? ` (${gridLayout.overflowHeightMm.toFixed(1)} mm too tall)` : ''}. Adjust table position, size, rows, columns, or gaps until it fits. Printing is disabled until it fits.
                    </p>
                  )}
                  <p className="mrp-grid-preview-meta">
                    {grid.pageWidthMm} × {grid.pageHeightMm} mm · {grid.rows} rows × {grid.columns} columns · {grid.rows * grid.columns} tags. Select cells in the live preview on the right; Ctrl/Shift-click to multi-select.
                  </p>
                  </div>
                </section>

              {activeElementToAdd === 'dividerLine'
                ? dividerEditor
                : activeElementToAdd === 'customText'
                  ? customTextEditor
                  : activeElementToAdd ? (
              <DesignSection
                title={`${availableElementLabels[activeElementToAdd]} settings`}
                className="mrp-element-settings-section"
              >
                <div className="mrp-position-controls">
                  <span className="mrp-position-nudge-label">
                    Move {selectedPosition.label} · {DESIGN_POSITION_NUDGE_MM} mm
                  </span>
                  <div className="mrp-position-pad" role="group" aria-label={`Move ${selectedPosition.label}`}>
                    <span />
                    <button
                      type="button"
                      aria-label={`Move ${selectedPosition.label} up`}
                      title={`Move up ${DESIGN_POSITION_NUDGE_MM} mm`}
                      disabled={selectedPositionSettings[selectedPosition.yField] <= -maxElementPositionY}
                      onClick={() => nudgeSelectedElement('y', -1)}
                    ><ArrowUp size={15} /></button>
                    <span />
                    <button
                      type="button"
                      aria-label={`Move ${selectedPosition.label} left`}
                      title={`Move left ${DESIGN_POSITION_NUDGE_MM} mm`}
                      disabled={selectedPositionSettings[selectedPosition.xField] <= -maxElementPositionX}
                      onClick={() => nudgeSelectedElement('x', -1)}
                    ><ArrowLeft size={15} /></button>
                    <span className="mrp-position-pad-center">{DESIGN_POSITION_NUDGE_MM}</span>
                    <button
                      type="button"
                      aria-label={`Move ${selectedPosition.label} right`}
                      title={`Move right ${DESIGN_POSITION_NUDGE_MM} mm`}
                      disabled={selectedPositionSettings[selectedPosition.xField] >= maxElementPositionX}
                      onClick={() => nudgeSelectedElement('x', 1)}
                    ><ArrowRight size={15} /></button>
                    <span />
                    <button
                      type="button"
                      aria-label={`Move ${selectedPosition.label} down`}
                      title={`Move down ${DESIGN_POSITION_NUDGE_MM} mm`}
                      disabled={selectedPositionSettings[selectedPosition.yField] >= maxElementPositionY}
                      onClick={() => nudgeSelectedElement('y', 1)}
                    ><ArrowDown size={15} /></button>
                    <span />
                  </div>
                </div>
                <NumberField
                  label={`${selectedPosition.label} position X`}
                  value={selectedPositionSettings[selectedPosition.xField]}
                  min={-maxElementPositionX}
                  max={maxElementPositionX}
                  step={0.1}
                  suffix="mm"
                  onChange={(value) => update(selectedPosition.section, selectedPosition.xField, value)}
                />
                <NumberField
                  label={`${selectedPosition.label} position Y`}
                  value={selectedPositionSettings[selectedPosition.yField]}
                  min={-maxElementPositionY}
                  max={maxElementPositionY}
                  step={0.1}
                  suffix="mm"
                  onChange={(value) => update(selectedPosition.section, selectedPosition.yField, value)}
                />
                <NumberField
                  label="Layer order"
                  value={settings.layers[activePositionElement]}
                  min={0}
                  max={100}
                  step={1}
                  onChange={(value) => update('layers', activePositionElement, value)}
                />
                <NumberField
                  label="Rotation"
                  value={selectedPositionSettings[selectedPosition.rotationField]}
                  min={-180}
                  max={180}
                  suffix="°"
                  onChange={(value) => update(selectedPosition.section, selectedPosition.rotationField, value)}
                />
                <label className="mrp-design-checkbox">
                  <input
                    type="checkbox"
                    checked={selectedPositionSettings[selectedPosition.flipXField]}
                    onChange={(event) => update(selectedPosition.section, selectedPosition.flipXField, event.target.checked)}
                  />
                  Flip horizontally
                </label>
                <label className="mrp-design-checkbox">
                  <input
                    type="checkbox"
                    checked={selectedPositionSettings[selectedPosition.flipYField]}
                    onChange={(event) => update(selectedPosition.section, selectedPosition.flipYField, event.target.checked)}
                  />
                  Flip vertically
                </label>
                <label className="mrp-design-checkbox">
                  <input
                    type="checkbox"
                    checked={settings.visibility[activeElementToAdd]}
                    onChange={(event) => update('visibility', activeElementToAdd, event.target.checked)}
                  />
                  Show {availableElementLabels[activeElementToAdd]}
                </label>

                {activeElementToAdd === 'salePrice' && (
                  <>
                    <NumberField label="Font size" value={settings.salePrice.fontSize} min={1} max={MAX_PRINT_ELEMENT_SIZE} suffix="pt" onChange={(value) => update('salePrice', 'fontSize', value)} />
                    <SelectField label="Font family" value={settings.salePrice.fontFamily} options={fontOptions} onChange={(value) => update('salePrice', 'fontFamily', value)} />
                    <SelectField label="Font weight" value={settings.salePrice.fontWeight} options={weightOptions} onChange={(value) => update('salePrice', 'fontWeight', Number(value))} />
                    <ColorField label="Font color" value={settings.salePrice.color} onChange={(value) => update('salePrice', 'color', value)} />
                    <SelectField label="Alignment" value={settings.salePrice.align} options={alignmentOptions} onChange={(value) => update('salePrice', 'align', value)} />
                    <NumberField label="Letter spacing" value={settings.salePrice.letterSpacingPx} min={-10} max={20} step={0.5} suffix="px" onChange={(value) => update('salePrice', 'letterSpacingPx', value)} />
                  </>
                )}
                {activeElementToAdd === 'discount' && (
                  <>
                    <NumberField label="Font size" value={settings.discount.fontSize} min={1} max={MAX_PRINT_ELEMENT_SIZE} suffix="pt" onChange={(value) => update('discount', 'fontSize', value)} />
                    <SelectField label="Font family" value={settings.discount.fontFamily} options={fontOptions} onChange={(value) => update('discount', 'fontFamily', value)} />
                    <SelectField label="Font weight" value={settings.discount.fontWeight} options={weightOptions} onChange={(value) => update('discount', 'fontWeight', Number(value))} />
                    <ColorField label="Font color" value={settings.discount.color} onChange={(value) => update('discount', 'color', value)} />
                    <SelectField label="Alignment" value={settings.discount.align} options={alignmentOptions} onChange={(value) => update('discount', 'align', value)} />
                  </>
                )}
                {activeElementToAdd === 'productName' && (
                  <>
                    <NumberField label="Font size" value={settings.productName.fontSize} min={1} max={MAX_PRINT_ELEMENT_SIZE} suffix="pt" onChange={(value) => update('productName', 'fontSize', value)} />
                    <SelectField label="Font family" value={settings.productName.fontFamily} options={fontOptions} onChange={(value) => update('productName', 'fontFamily', value)} />
                    <SelectField label="Font weight" value={settings.productName.fontWeight} options={weightOptions} onChange={(value) => update('productName', 'fontWeight', Number(value))} />
                    <ColorField label="Font color" value={settings.productName.color} onChange={(value) => update('productName', 'color', value)} />
                    <SelectField label="Alignment" value={settings.productName.align} options={alignmentOptions} onChange={(value) => update('productName', 'align', value)} />
                    <NumberField label="Line spacing" value={settings.productName.lineHeight} min={0.7} max={2.5} step={0.05} suffix="×" onChange={(value) => update('productName', 'lineHeight', value)} />
                  </>
                )}
                {activeElementToAdd === 'mrp' && (
                  <>
                    <NumberField label="Font size" value={settings.mrp.fontSize} min={1} max={MAX_PRINT_ELEMENT_SIZE} suffix="pt" onChange={(value) => update('mrp', 'fontSize', value)} />
                    <SelectField label="Font family" value={settings.mrp.fontFamily} options={fontOptions} onChange={(value) => update('mrp', 'fontFamily', value)} />
                    <SelectField label="Font weight" value={settings.mrp.fontWeight} options={weightOptions} onChange={(value) => update('mrp', 'fontWeight', Number(value))} />
                    <ColorField label="Font color" value={settings.mrp.color} onChange={(value) => update('mrp', 'color', value)} />
                    <SelectField label="Alignment" value={settings.mrp.align} options={alignmentOptions} onChange={(value) => update('mrp', 'align', value)} />
                    <Field label="MRP label">
                      <input maxLength={20} value={settings.mrp.labelText} onChange={(event) => update('mrp', 'labelText', event.target.value)} />
                    </Field>
                    <label className="mrp-design-checkbox">
                      <input type="checkbox" checked={settings.mrp.strikethrough} onChange={(event) => update('mrp', 'strikethrough', event.target.checked)} />
                      Strikethrough
                    </label>
                  </>
                )}
                {activeElementToAdd === 'label' && (
                  <>
                    <Field label="Label text">
                      <input maxLength={100} value={settings.label.text} onChange={(event) => update('label', 'text', event.target.value)} />
                    </Field>
                    <ColorField label="Background color" value={settings.label.backgroundColor} onChange={(value) => update('label', 'backgroundColor', value)} />
                    <ColorField label="Text color" value={settings.label.color} onChange={(value) => update('label', 'color', value)} />
                    <NumberField label="Font size" value={settings.label.fontSize} min={1} max={MAX_PRINT_ELEMENT_SIZE} suffix="pt" onChange={(value) => update('label', 'fontSize', value)} />
                    <SelectField label="Font family" value={settings.label.fontFamily} options={fontOptions} onChange={(value) => update('label', 'fontFamily', value)} />
                    <SelectField label="Font weight" value={settings.label.fontWeight} options={weightOptions} onChange={(value) => update('label', 'fontWeight', Number(value))} />
                    <NumberField label="Width" value={settings.label.widthPercent} min={10} max={100} suffix="%" onChange={(value) => update('label', 'widthPercent', value)} />
                    <NumberField label="Height" value={settings.label.heightMm} min={0.1} max={MAX_PRINT_ELEMENT_SIZE} step={0.5} suffix="mm" onChange={(value) => update('label', 'heightMm', value)} />
                  </>
                )}
                {activeElementToAdd === 'disclaimer' && (
                  <>
                    <Field label="Disclaimer text">
                      <input maxLength={100} value={settings.disclaimer.text} onChange={(event) => update('disclaimer', 'text', event.target.value)} />
                    </Field>
                    <NumberField label="Font size" value={settings.disclaimer.fontSize} min={1} max={MAX_PRINT_ELEMENT_SIZE} suffix="pt" onChange={(value) => update('disclaimer', 'fontSize', value)} />
                    <SelectField label="Font family" value={settings.disclaimer.fontFamily} options={fontOptions} onChange={(value) => update('disclaimer', 'fontFamily', value)} />
                    <SelectField label="Font weight" value={settings.disclaimer.fontWeight} options={weightOptions} onChange={(value) => update('disclaimer', 'fontWeight', Number(value))} />
                    <ColorField label="Font color" value={settings.disclaimer.color} onChange={(value) => update('disclaimer', 'color', value)} />
                    <SelectField label="Alignment" value={settings.disclaimer.align} options={alignmentOptions} onChange={(value) => update('disclaimer', 'align', value)} />
                  </>
                )}
                {activeElementToAdd === 'brand' && (
                  <>
                    <Field label="Heading text">
                      <input
                        maxLength={60}
                        value={settings.nmMart.brandText}
                        onChange={(event) => update('nmMart', 'brandText', event.target.value)}
                      />
                    </Field>
                    <NumberField label="Font size" value={settings.nmMart.brandFontSize} min={1} max={MAX_PRINT_ELEMENT_SIZE} suffix="pt" onChange={(value) => update('nmMart', 'brandFontSize', value)} />
                    <SelectField label="Font family" value={settings.nmMart.brandFontFamily} options={fontOptions} onChange={(value) => update('nmMart', 'brandFontFamily', value)} />
                    <SelectField label="Font weight" value={settings.nmMart.brandFontWeight} options={weightOptions} onChange={(value) => update('nmMart', 'brandFontWeight', Number(value))} />
                    <ColorField label="Text color" value={settings.nmMart.brandColor} onChange={(value) => update('nmMart', 'brandColor', value)} />
                  </>
                )}
                {activeElementToAdd === 'barcode' && (
                  <>
                    <NumberField label="Font size" value={settings.nmMart.barcodeFontSize} min={1} max={MAX_PRINT_ELEMENT_SIZE} suffix="pt" onChange={(value) => update('nmMart', 'barcodeFontSize', value)} />
                    <SelectField label="Font family" value={settings.nmMart.barcodeFontFamily} options={fontOptions} onChange={(value) => update('nmMart', 'barcodeFontFamily', value)} />
                    <SelectField label="Font weight" value={settings.nmMart.barcodeFontWeight} options={weightOptions} onChange={(value) => update('nmMart', 'barcodeFontWeight', Number(value))} />
                    <ColorField label="Text color" value={settings.nmMart.barcodeColor} onChange={(value) => update('nmMart', 'barcodeColor', value)} />
                  </>
                )}
                {activeElementToAdd === 'qr' && (
                  <NumberField label="QR size" value={settings.nmMart.qrSizeMm} min={1} max={MAX_PRINT_ELEMENT_SIZE} step={0.5} suffix="mm" onChange={(value) => update('nmMart', 'qrSizeMm', value)} />
                )}
                {activeElementToAdd === 'packSize' && (
                  <>
                    <NumberField label="Font size" value={settings.nmMart.packFontSize} min={1} max={MAX_PRINT_ELEMENT_SIZE} suffix="pt" onChange={(value) => update('nmMart', 'packFontSize', value)} />
                    <SelectField label="Font family" value={settings.nmMart.packFontFamily} options={fontOptions} onChange={(value) => update('nmMart', 'packFontFamily', value)} />
                    <SelectField label="Font weight" value={settings.nmMart.packFontWeight} options={weightOptions} onChange={(value) => update('nmMart', 'packFontWeight', Number(value))} />
                    <ColorField label="Text color" value={settings.nmMart.packColor} onChange={(value) => update('nmMart', 'packColor', value)} />
                  </>
                )}
                {activeElementToAdd === 'saving' && (
                  <>
                    <Field label="Saving label">
                      <input maxLength={20} value={settings.nmMart.savingLabel} onChange={(event) => update('nmMart', 'savingLabel', event.target.value)} />
                    </Field>
                    <NumberField label="Font size" value={settings.nmMart.savingFontSize} min={1} max={MAX_PRINT_ELEMENT_SIZE} suffix="pt" onChange={(value) => update('nmMart', 'savingFontSize', value)} />
                    <SelectField label="Font family" value={settings.nmMart.savingFontFamily} options={fontOptions} onChange={(value) => update('nmMart', 'savingFontFamily', value)} />
                    <SelectField label="Font weight" value={settings.nmMart.savingFontWeight} options={weightOptions} onChange={(value) => update('nmMart', 'savingFontWeight', Number(value))} />
                    <ColorField label="Text color" value={settings.nmMart.savingColor} onChange={(value) => update('nmMart', 'savingColor', value)} />
                  </>
                )}
              </DesignSection>
              ) : (
                <p className="mrp-element-selection-hint">Choose an element above to view only its editing controls.</p>
              )}

              <details className="mrp-design-section mrp-element-options mrp-tag-global-options">
                <summary>Tag, template and divider settings</summary>
                <div className="mrp-design-fields">
                  <SelectField
                    label="Tag template"
                    value={settings.templateId}
                    options={templateOptions}
                    onChange={(value) => patchSection('templateId', { templateId: value })}
                  />
                  {printLayout === 'custom' ? (
                    <p className="mrp-grid-preview-meta">Custom grid tag width and height are controlled by Column / tag width and Row / tag height above.</p>
                  ) : (
                    <>
                      <NumberField label="Width (0 = layout size)" value={settings.tag.widthMm} min={0} max={MAX_PRINT_ELEMENT_SIZE} step={0.1} suffix="mm" onChange={(value) => update('tag', 'widthMm', value)} />
                      <NumberField label="Height (0 = layout size)" value={settings.tag.heightMm} min={0} max={MAX_PRINT_ELEMENT_SIZE} step={0.1} suffix="mm" onChange={(value) => update('tag', 'heightMm', value)} />
                    </>
                  )}
                  <Field label="Tag background">
                    <output>White · fixed</output>
                  </Field>
                  <ColorField label="Border color" value={settings.tag.borderColor} onChange={(value) => update('tag', 'borderColor', value)} />
                  <NumberField label="Border thickness" value={settings.tag.borderWidthMm} min={0.1} max={MAX_PRINT_ELEMENT_SIZE} step={0.1} suffix="mm" onChange={(value) => update('tag', 'borderWidthMm', value)} />
                  <NumberField label="Internal padding" value={settings.tag.paddingMm} min={0} max={MAX_PRINT_ELEMENT_SIZE} step={0.5} suffix="mm" onChange={(value) => update('tag', 'paddingMm', value)} />
                  <NumberField label="Element spacing" value={settings.tag.spacingMm} min={0} max={MAX_PRINT_ELEMENT_SIZE} step={0.5} suffix="mm" onChange={(value) => update('tag', 'spacingMm', value)} />
                  <NumberField label="Left section" value={settings.tag.leftPercent} min={20} max={80} suffix="%" onChange={(value) => update('tag', 'leftPercent', value)} />
                  <Field label="Right section"><output>{100 - settings.tag.leftPercent}%</output></Field>
                  {settings.templateId === 'nmMart' && (
                    <>
                      <ColorField label="Typography color" value={settings.nmMart.textColor} onChange={(value) => update('nmMart', 'textColor', value)} />
                      <ColorField label="Divider color" value={settings.nmMart.dividerColor} onChange={(value) => update('nmMart', 'dividerColor', value)} />
                      <NumberField label="Divider thickness" value={settings.nmMart.dividerWidthMm} min={0.1} max={MAX_PRINT_ELEMENT_SIZE} step={0.1} suffix="mm" onChange={(value) => update('nmMart', 'dividerWidthMm', value)} />
                    </>
                  )}
                </div>
              </details>
            </fieldset>
          </div>

          <aside className="mrp-design-preview">
            <div className="mrp-design-preview-header">
              <h3>Live print-size preview</h3>
              <div className="mrp-preview-orientation-controls" role="group" aria-label="Preview mode">
                <button
                  type="button"
                  aria-pressed={previewMode === 'sheet'}
                  onClick={() => setPreviewMode('sheet')}
                >
                  Full Sheet
                </button>
                <button
                  type="button"
                  aria-pressed={previewMode === 'single'}
                  onClick={() => setPreviewMode('single')}
                >
                  Single Tag
                </button>
              </div>
            </div>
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
            {placementElement && (
              <p className="mrp-element-placement-hint" role="status">
                Click inside a tag to place {placementElement.startsWith('customText:')
                  ? 'custom text'
                  : availableElementLabels[placementElement]}. You can drag it afterward.
              </p>
            )}
            {placementMessage && (
              <p className="mrp-element-placement-hint" role="status">{placementMessage}</p>
            )}
            {activeElementToAdd === 'dividerLine' && settings.templateId === 'nmMart' && (
              <section className="mrp-divider-right-editor" aria-label="Divider row editing">
                <h4>Divider edit</h4>
                <div className="mrp-divider-right-editor-grid">
                  {selectedCustomLine ? (
                    <details open>
                      <summary>Edit selected line</summary>
                      <SelectField
                        label="Select line"
                        value={selectedCustomLine.id}
                        options={settings.customLines.map((line, index) => ({
                          value: line.id,
                          label: `Line ${index + 1}`
                        }))}
                        onChange={(value) => setSelectedLineId(value)}
                      />
                      <ColorField
                        label="Line color"
                        value={selectedCustomLine.color}
                        onChange={(value) => patchCustomLines((lines) => lines.map((line) => (
                          line.id === selectedCustomLine.id ? { ...line, color: value } : line
                        )))}
                      />
                      <NumberField label="Length" value={selectedCustomLine.lengthMm} min={1} max={MAX_PRINT_ELEMENT_SIZE} suffix="mm" onChange={(value) => patchCustomLines((lines) => lines.map((line) => (
                        line.id === selectedCustomLine.id ? { ...line, lengthMm: value } : line
                      )))} />
                      <NumberField label="Thickness" value={selectedCustomLine.widthMm} min={0.1} max={MAX_PRINT_ELEMENT_SIZE} step={0.1} suffix="mm" onChange={(value) => patchCustomLines((lines) => lines.map((line) => (
                        line.id === selectedCustomLine.id ? { ...line, widthMm: value } : line
                      )))} />
                      <NumberField label="Angle" value={selectedCustomLine.rotationDeg} min={-180} max={180} suffix="°" onChange={(value) => patchCustomLines((lines) => lines.map((line) => (
                        line.id === selectedCustomLine.id ? { ...line, rotationDeg: value } : line
                      )))} />
                      <NumberField label="Position X" value={selectedCustomLine.xMm} min={-dividerPositionLimits.x} max={dividerPositionLimits.x} step={0.1} suffix="mm" onChange={(value) => patchCustomLines((lines) => lines.map((line) => (
                        line.id === selectedCustomLine.id ? { ...line, xMm: value } : line
                      )))} />
                      <NumberField label="Position Y" value={selectedCustomLine.yMm} min={-dividerPositionLimits.y} max={dividerPositionLimits.y} step={0.1} suffix="mm" onChange={(value) => patchCustomLines((lines) => lines.map((line) => (
                        line.id === selectedCustomLine.id ? { ...line, yMm: value } : line
                      )))} />
                      <div className="mrp-line-rotation-actions">
                        <button type="button" onClick={() => patchCustomLines((lines) => lines.map((line) => (
                          line.id === selectedCustomLine.id ? { ...line, rotationDeg: Math.max(-180, line.rotationDeg - 15) } : line
                        )))}><RotateCcw size={14} /> Left</button>
                        <button type="button" onClick={() => patchCustomLines((lines) => lines.map((line) => (
                          line.id === selectedCustomLine.id ? { ...line, rotationDeg: Math.min(180, line.rotationDeg + 15) } : line
                        )))}>Right</button>
                      </div>
                      <button
                        type="button"
                        className="mrp-design-danger-button"
                        onClick={() => {
                          patchCustomLines((lines) => lines.filter((line) => line.id !== selectedCustomLine.id));
                          setSelectedLineId('');
                        }}
                      >
                        Delete line
                      </button>
                    </details>
                  ) : (
                    <p className="mrp-element-selection-hint">Choose + Place to add a custom divider line.</p>
                  )}
                  <label className="mrp-design-checkbox">
                    <input
                      type="checkbox"
                      checked={settings.nmMart.headerDividerVisible}
                      onChange={(event) => update('nmMart', 'headerDividerVisible', event.target.checked)}
                    />
                    Show top divider
                  </label>
                  <details open>
                    <summary>Edit top divider</summary>
                    <NumberField label="Top length" value={settings.nmMart.headerDividerLengthMm} min={1} max={MAX_PRINT_ELEMENT_SIZE} suffix="%" onChange={(value) => update('nmMart', 'headerDividerLengthMm', value)} />
                    <NumberField label="Thickness" value={settings.nmMart.dividerWidthMm} min={0.1} max={MAX_PRINT_ELEMENT_SIZE} step={0.1} suffix="mm" onChange={(value) => update('nmMart', 'dividerWidthMm', value)} />
                    <NumberField label="Top angle" value={settings.nmMart.headerDividerRotationDeg} min={-180} max={180} suffix="°" onChange={(value) => update('nmMart', 'headerDividerRotationDeg', value)} />
                    <NumberField label="Position X" value={settings.nmMart.headerDividerXmm} min={-dividerPositionLimits.x} max={dividerPositionLimits.x} step={0.1} suffix="mm" onChange={(value) => update('nmMart', 'headerDividerXmm', value)} />
                    <NumberField label="Position Y" value={settings.nmMart.headerDividerYmm} min={-dividerPositionLimits.y} max={dividerPositionLimits.y} step={0.1} suffix="mm" onChange={(value) => update('nmMart', 'headerDividerYmm', value)} />
                    <div className="mrp-line-rotation-actions">
                      <button type="button" onClick={() => update('nmMart', 'headerDividerRotationDeg', Math.max(-180, settings.nmMart.headerDividerRotationDeg - 15))}><RotateCcw size={14} /> Left</button>
                      <button type="button" onClick={() => update('nmMart', 'headerDividerRotationDeg', Math.min(180, settings.nmMart.headerDividerRotationDeg + 15))}>Right</button>
                    </div>
                  </details>
                  {settings.nmMart.headerDividerVisible && (
                    <button type="button" className="mrp-design-danger-button" onClick={() => update('nmMart', 'headerDividerVisible', false)}>Delete top divider</button>
                  )}

                  <label className="mrp-design-checkbox">
                    <input
                      type="checkbox"
                      checked={settings.nmMart.footerDividerVisible}
                      onChange={(event) => update('nmMart', 'footerDividerVisible', event.target.checked)}
                    />
                    Show bottom divider
                  </label>
                  <details open>
                    <summary>Edit bottom divider</summary>
                    <NumberField label="Bottom length" value={settings.nmMart.footerDividerLengthMm} min={1} max={MAX_PRINT_ELEMENT_SIZE} suffix="%" onChange={(value) => update('nmMart', 'footerDividerLengthMm', value)} />
                    <NumberField label="Thickness" value={settings.nmMart.dividerWidthMm} min={0.1} max={MAX_PRINT_ELEMENT_SIZE} step={0.1} suffix="mm" onChange={(value) => update('nmMart', 'dividerWidthMm', value)} />
                    <NumberField label="Bottom angle" value={settings.nmMart.footerDividerRotationDeg} min={-180} max={180} suffix="°" onChange={(value) => update('nmMart', 'footerDividerRotationDeg', value)} />
                    <NumberField label="Position X" value={settings.nmMart.footerDividerXmm} min={-dividerPositionLimits.x} max={dividerPositionLimits.x} step={0.1} suffix="mm" onChange={(value) => update('nmMart', 'footerDividerXmm', value)} />
                    <NumberField label="Position Y" value={settings.nmMart.footerDividerYmm} min={-dividerPositionLimits.y} max={dividerPositionLimits.y} step={0.1} suffix="mm" onChange={(value) => update('nmMart', 'footerDividerYmm', value)} />
                    <div className="mrp-line-rotation-actions">
                      <button type="button" onClick={() => update('nmMart', 'footerDividerRotationDeg', Math.max(-180, settings.nmMart.footerDividerRotationDeg - 15))}><RotateCcw size={14} /> Left</button>
                      <button type="button" onClick={() => update('nmMart', 'footerDividerRotationDeg', Math.min(180, settings.nmMart.footerDividerRotationDeg + 15))}>Right</button>
                    </div>
                  </details>
                  {settings.nmMart.footerDividerVisible && (
                    <button type="button" className="mrp-design-danger-button" onClick={() => update('nmMart', 'footerDividerVisible', false)}>Delete bottom divider</button>
                  )}
                </div>
              </section>
            )}
            <div
              className={`mrp-design-live-preview mrp-design-live-preview--page${placementElement ? ' mrp-design-live-preview--placing' : ''}`}
              ref={previewRef}
              onPointerDown={handlePreviewPointerDown}
              onPointerMove={handlePreviewPointerMove}
              onPointerUp={handlePreviewPointerEnd}
              onPointerCancel={handlePreviewPointerEnd}
            >
              <div
                className="mrp-design-page-preview-stage"
                style={{
                  width: `${previewPageWidthMm * 96 / 25.4 * previewScale}px`,
                  height: `${previewPageHeightMm * 96 / 25.4 * previewScale}px`
                }}
              >
                <div
                  className="mrp-design-page-preview"
                  style={{
                    width: `${previewPageWidthMm}mm`,
                    height: `${previewPageHeightMm}mm`,
                    transform: `scale(${previewScale})`
                  }}
                >
                  {previewMode === 'sheet' && (
                    <div className="mrp-grid-printable-area" style={previewPrintableAreaStyle} />
                  )}
                  <div className="mrp-grid-table-preview" style={previewTableStyle}>
                    {previewCellIndexes.map((cellIndex) => {
                      const isCustom = printLayout === 'custom';
                      const cellSettings = isCustom ? getCellSettings(cellIndex) : baseSettings;
                      const previewCellSettings = placementElement
                        ? normalizeDesignSettings({
                            ...cellSettings,
                            visibility: {
                              ...cellSettings.visibility,
                              [placementElement]: true
                            }
                          })
                        : cellSettings;

                      return (
                        <button
                          key={cellIndex}
                          type="button"
                          aria-label={previewMode === 'single'
                            ? `Edit tag cell ${cellIndex + 1}`
                            : `Select tag cell ${cellIndex + 1}`}
                          aria-pressed={isCustom && selectedCells.includes(cellIndex)}
                          aria-disabled={previewMode === 'sheet' && !isCustom && !placementElement}
                          className={[
                            isCustom && selectedCells.includes(cellIndex) ? 'selected' : '',
                            placementElement ? 'placement-target' : ''
                          ].filter(Boolean).join(' ')}
                          onClick={(event) => handlePreviewCellClick(cellIndex, event)}
                          title={previewMode === 'single'
                            ? `Single tag preview · cell ${cellIndex + 1}`
                            : `Row ${Math.floor(cellIndex / previewPageInfo.columns) + 1}, column ${cellIndex % previewPageInfo.columns + 1}`}
                        >
                          {previewProduct
                            ? (
                              <MRPStripPrintTag
                                product={previewProduct}
                                design={previewCellSettings}
                                layoutId={printLayout}
                                showDiscountPlaceholder={activeElementToAdd === 'discount'}
                              />
                            )
                            : cellIndex + 1}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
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
            <button type="button" className="primary" onClick={onPreview} disabled={!canPreview || isSaving}><Printer size={15} /> Preview Layout</button>
          </div>
        </footer>
      </section>
    </div>
  );
}
