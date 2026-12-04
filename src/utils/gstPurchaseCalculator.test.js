import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGstCalculationSummary,
  calculateGstPurchase,
  GST_AMOUNT_TYPES,
  GST_CALCULATION_TYPES,
  validateGstPurchaseInput
} from './gstPurchaseCalculator.js';

const baseInput = {
  purchaseAmount: '1200',
  totalQuantity: '12',
  gstPercentage: '18',
  amountType: GST_AMOUNT_TYPES.EXTRA,
  gstType: GST_CALCULATION_TYPES.SPLIT
};

test('calculates extra GST with CGST and SGST and unit cost', () => {
  assert.deepEqual(calculateGstPurchase(baseInput), {
    enteredAmount: 1200,
    taxableAmount: 1200,
    gstPercentage: 18,
    totalGst: 216,
    gstPerPiece: 18,
    cgst: 108,
    sgst: 108,
    igst: 0,
    finalAmount: 1416,
    totalQuantity: 12,
    perUnitPurchaseRate: 118,
    amountType: GST_AMOUNT_TYPES.EXTRA,
    gstType: GST_CALCULATION_TYPES.SPLIT
  });
});

test('extracts GST from included amount and calculates IGST', () => {
  const result = calculateGstPurchase({
    ...baseInput,
    purchaseAmount: '1416',
    amountType: GST_AMOUNT_TYPES.INCLUDED,
    gstType: GST_CALCULATION_TYPES.IGST
  });

  assert.equal(result.taxableAmount, 1200);
  assert.equal(result.totalGst, 216);
  assert.equal(result.gstPerPiece, 18);
  assert.equal(result.igst, 216);
  assert.equal(result.cgst, 0);
  assert.equal(result.finalAmount, 1416);
  assert.equal(result.perUnitPurchaseRate, 118);
});

test('subtracts GST from the entered amount in GST Minus mode', () => {
  const result = calculateGstPurchase({
    ...baseInput,
    amountType: GST_AMOUNT_TYPES.MINUS
  });

  assert.equal(result.taxableAmount, 1200);
  assert.equal(result.totalGst, 216);
  assert.equal(result.cgst, 108);
  assert.equal(result.sgst, 108);
  assert.equal(result.finalAmount, 984);
  assert.equal(result.gstPerPiece, 18);
  assert.equal(result.perUnitPurchaseRate, 82);
});

test('GST Minus supports IGST and rounds decimal totals to paise', () => {
  const result = calculateGstPurchase({
    purchaseAmount: '100.55',
    totalQuantity: '3',
    gstPercentage: '5',
    amountType: GST_AMOUNT_TYPES.MINUS,
    gstType: GST_CALCULATION_TYPES.IGST
  });

  assert.equal(result.totalGst, 5.03);
  assert.equal(result.igst, 5.03);
  assert.equal(result.finalAmount, 95.52);
  assert.equal(result.gstPerPiece, 1.68);
  assert.equal(result.perUnitPurchaseRate, 31.84);
});

test('MRP margin uses entered purchase amount per piece regardless of GST mode', () => {
  for (const amountType of [GST_AMOUNT_TYPES.EXTRA, GST_AMOUNT_TYPES.MINUS]) {
    const result = calculateGstPurchase({
      ...baseInput,
      purchaseAmount: '18',
      totalQuantity: '2',
      gstPercentage: '5',
      amountType,
      mrpPerPiece: '10'
    });

    assert.equal(result.purchaseRateForMarginPerPiece, 9);
    assert.equal(result.marginAmountPerPiece, 1);
    assert.equal(result.marginPercentage, 10);
  }
});

test('MRP is optional, but must be a positive amount when supplied', () => {
  assert.equal(calculateGstPurchase(baseInput).marginPercentage, undefined);
  assert.match(
    calculateGstPurchase({ ...baseInput, mrpPerPiece: '0' }).error,
    /MRP per PCS must be greater than zero/
  );
});

test('supports decimal input values and rounds tax to paise', () => {
  const result = calculateGstPurchase({
    purchaseAmount: '100.55',
    totalQuantity: '3',
    gstPercentage: '5',
    amountType: GST_AMOUNT_TYPES.EXTRA,
    gstType: GST_CALCULATION_TYPES.SPLIT
  });

  assert.equal(result.totalGst, 5.03);
  assert.equal(Math.round((result.cgst + result.sgst) * 100), Math.round(result.totalGst * 100));
  assert.equal(result.finalAmount, 105.58);
  assert.equal(result.perUnitPurchaseRate, 35.19);
});

test('supports custom decimal GST rates and fractional quantities', () => {
  const result = calculateGstPurchase({
    purchaseAmount: '100.55',
    totalQuantity: '2.5',
    gstPercentage: '5.5',
    amountType: GST_AMOUNT_TYPES.EXTRA,
    gstType: GST_CALCULATION_TYPES.IGST
  });

  assert.equal(result.totalGst, 5.53);
  assert.equal(result.igst, 5.53);
  assert.equal(result.finalAmount, 106.08);
  assert.equal(result.perUnitPurchaseRate, 42.43);
});

test('zero GST is valid and invalid amount or quantity is rejected', () => {
  assert.equal(calculateGstPurchase({ ...baseInput, gstPercentage: '0' }).totalGst, 0);
  assert.match(validateGstPurchaseInput({ ...baseInput, totalQuantity: '0' }), /greater than zero/);
  assert.match(validateGstPurchaseInput({ ...baseInput, purchaseAmount: '-1' }), /greater than zero/);
  assert.match(validateGstPurchaseInput({ ...baseInput, purchaseAmount: '0' }), /greater than zero/);
  assert.match(validateGstPurchaseInput({ ...baseInput, gstPercentage: '101' }), /between 0 and 100/);
  assert.match(calculateGstPurchase({ ...baseInput, amountType: 'unknown' }).error, /included, extra, or minus/);
});

test('summary includes the selected tax breakdown without implying accounting entry', () => {
  const result = calculateGstPurchase(baseInput);
  const summary = buildGstCalculationSummary(result);

  assert.match(summary, /Basic Amount: ₹1,200\.00/);
  assert.match(summary, /CGST: ₹108\.00/);
  assert.match(summary, /SGST: ₹108\.00/);
  assert.match(summary, /GST Per Piece: ₹18\.00/);
  assert.match(summary, /Final Bill Amount: ₹1,416\.00/);
  assert.match(summary, /FINAL PURCHASE RATE PER PCS: ₹118\.00/);
  assert.match(summary, /no purchase, inventory, or accounting record was created/i);

  const minusSummary = buildGstCalculationSummary(calculateGstPurchase({
    ...baseInput,
    amountType: GST_AMOUNT_TYPES.MINUS
  }));
  assert.match(minusSummary, /Amount Type: GST Minus/);
  assert.match(minusSummary, /Final Bill Amount: ₹984\.00/);

  const marginSummary = buildGstCalculationSummary(calculateGstPurchase({
    ...baseInput,
    purchaseAmount: '9',
    totalQuantity: '1',
    mrpPerPiece: '10'
  }));
  assert.match(marginSummary, /MRP Per PCS: ₹10\.00/);
  assert.match(marginSummary, /Margin Per PCS: ₹1\.00/);
  assert.match(marginSummary, /Margin \(percentage of MRP\): 10\.00%/);
});
