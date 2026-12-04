export const GST_AMOUNT_TYPES = Object.freeze({
  INCLUDED: 'included',
  EXTRA: 'extra',
  MINUS: 'minus'
});

export const GST_CALCULATION_TYPES = Object.freeze({
  SPLIT: 'cgst-sgst',
  IGST: 'igst'
});

const toPaise = (value) => Math.round((value + Number.EPSILON) * 100);
const fromPaise = (value) => value / 100;
const isValidNumber = (value) => value !== '' && value !== null && Number.isFinite(Number(value));

export const validateGstPurchaseInput = ({
  purchaseAmount,
  totalQuantity,
  gstPercentage,
  mrpPerPiece
}) => {
  if (!isValidNumber(purchaseAmount) || Number(purchaseAmount) <= 0) {
    return 'Enter a bill total amount greater than zero.';
  }
  if (!isValidNumber(totalQuantity) || Number(totalQuantity) <= 0) {
    return 'Quantity must be greater than zero.';
  }
  if (!isValidNumber(gstPercentage) || Number(gstPercentage) < 0 || Number(gstPercentage) > 100) {
    return 'GST percentage must be between 0 and 100.';
  }
  if (
    mrpPerPiece !== undefined
    && mrpPerPiece !== null
    && String(mrpPerPiece).trim() !== ''
    && (!isValidNumber(mrpPerPiece) || Number(mrpPerPiece) <= 0)
  ) {
    return 'MRP per PCS must be greater than zero when provided.';
  }
  return '';
};

export const calculateGstPurchase = ({
  purchaseAmount,
  totalQuantity,
  gstPercentage,
  amountType,
  gstType,
  mrpPerPiece
}) => {
  const validationError = validateGstPurchaseInput({
    purchaseAmount,
    totalQuantity,
    gstPercentage,
    mrpPerPiece
  });
  if (validationError) return { error: validationError };
  if (!Object.values(GST_AMOUNT_TYPES).includes(amountType)) {
    return { error: 'Select whether GST is included, extra, or minus.' };
  }
  if (!Object.values(GST_CALCULATION_TYPES).includes(gstType)) {
    return { error: 'Select CGST + SGST or IGST.' };
  }

  const enteredAmountPaise = toPaise(Number(purchaseAmount));
  const quantity = Number(totalQuantity);
  const rate = Number(gstPercentage);
  let taxablePaise;
  let totalGstPaise;
  let finalAmountPaise;

  if (amountType === GST_AMOUNT_TYPES.INCLUDED) {
    taxablePaise = Math.round(enteredAmountPaise / (1 + rate / 100));
    totalGstPaise = enteredAmountPaise - taxablePaise;
    finalAmountPaise = enteredAmountPaise;
  } else {
    taxablePaise = enteredAmountPaise;
    totalGstPaise = Math.round(taxablePaise * rate / 100);
    finalAmountPaise = amountType === GST_AMOUNT_TYPES.MINUS
      ? taxablePaise - totalGstPaise
      : taxablePaise + totalGstPaise;
  }

  const cgstPaise = gstType === GST_CALCULATION_TYPES.SPLIT ? Math.round(totalGstPaise / 2) : 0;
  const sgstPaise = gstType === GST_CALCULATION_TYPES.SPLIT ? totalGstPaise - cgstPaise : 0;
  const hasMrp = mrpPerPiece !== undefined && mrpPerPiece !== null && String(mrpPerPiece).trim() !== '';
  const mrpPaise = hasMrp ? toPaise(Number(mrpPerPiece)) : null;
  const marginPurchaseRatePaise = Math.round(enteredAmountPaise / quantity);
  const marginAmountPaise = hasMrp ? mrpPaise - marginPurchaseRatePaise : null;

  return {
    enteredAmount: fromPaise(enteredAmountPaise),
    taxableAmount: fromPaise(taxablePaise),
    gstPercentage: rate,
    totalGst: fromPaise(totalGstPaise),
    gstPerPiece: fromPaise(Math.round(totalGstPaise / quantity)),
    cgst: fromPaise(cgstPaise),
    sgst: fromPaise(sgstPaise),
    igst: gstType === GST_CALCULATION_TYPES.IGST ? fromPaise(totalGstPaise) : 0,
    finalAmount: fromPaise(finalAmountPaise),
    totalQuantity: quantity,
    perUnitPurchaseRate: fromPaise(Math.round(finalAmountPaise / quantity)),
    amountType,
    gstType,
    ...(hasMrp ? {
      mrpPerPiece: fromPaise(mrpPaise),
      purchaseRateForMarginPerPiece: fromPaise(marginPurchaseRatePaise),
      marginAmountPerPiece: fromPaise(marginAmountPaise),
      marginPercentage: marginAmountPaise / mrpPaise * 100
    } : {})
  };
};

export const formatGstCurrency = (value) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(Number(value));

export const buildGstCalculationSummary = (calculation) => {
  if (!calculation || calculation.error) return '';
  const taxLines = calculation.gstType === GST_CALCULATION_TYPES.IGST
    ? `IGST: ${formatGstCurrency(calculation.igst)}`
    : `CGST: ${formatGstCurrency(calculation.cgst)}\nSGST: ${formatGstCurrency(calculation.sgst)}`;
  const amountTypeLabel = calculation.amountType === GST_AMOUNT_TYPES.INCLUDED
    ? 'GST Included'
    : calculation.amountType === GST_AMOUNT_TYPES.MINUS ? 'GST Minus' : 'GST Extra';
  const marginLines = Number.isFinite(calculation.marginPercentage)
    ? [
      `MRP Per PCS: ${formatGstCurrency(calculation.mrpPerPiece)}`,
      `Purchase Rate Used For Margin (GST ignored): ${formatGstCurrency(calculation.purchaseRateForMarginPerPiece)}`,
      `Margin Per PCS: ${formatGstCurrency(calculation.marginAmountPerPiece)}`,
      `Margin (percentage of MRP): ${calculation.marginPercentage.toFixed(2)}%`
    ]
    : [];

  return [
    'GST PURCHASE CALCULATION',
    `Bill Total Amount: ${formatGstCurrency(calculation.enteredAmount)}`,
    `Amount Type: ${amountTypeLabel}`,
    `GST Rate: ${calculation.gstPercentage}%`,
    `Basic Amount: ${formatGstCurrency(calculation.taxableAmount)}`,
    taxLines,
    `Total GST: ${formatGstCurrency(calculation.totalGst)}`,
    `GST Per Piece: ${formatGstCurrency(calculation.gstPerPiece)}`,
    `Final Bill Amount: ${formatGstCurrency(calculation.finalAmount)}`,
    `Total Quantity (PCS): ${calculation.totalQuantity}`,
    `FINAL PURCHASE RATE PER PCS: ${formatGstCurrency(calculation.perUnitPurchaseRate)}`,
    ...marginLines,
    '',
    'Calculation only — no purchase, inventory, or accounting record was created.'
  ].join('\n');
};
