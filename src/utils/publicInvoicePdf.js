const formatPdfDecimal = (value) => {
  if (value == null || value === '') return '—';
  const amount = Number(value);
  return Number.isFinite(amount) ? amount.toFixed(2) : '—';
};

const formatPdfAmount = (value) => {
  const amount = formatPdfDecimal(value);
  return amount === '—' ? amount : `INR ${amount}`;
};

const formatPdfQuantity = (value) => {
  if (value == null || value === '') return '—';
  const quantity = Number(value);
  return Number.isFinite(quantity) ? String(quantity) : '—';
};

const hasNonZeroAmount = (value) => (
  value != null && value !== '' && Number.isFinite(Number(value)) && Number(value) !== 0
);

export const createInvoicePdf = async (invoice) => {
  const [{ jsPDF }, { autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable')
  ]);
  const pdf = new jsPDF('p', 'mm', 'a4');
  const formatDate = (value) => {
    if (value == null || value === '') return 'Date unavailable';
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date.toLocaleString('en-IN') : 'Date unavailable';
  };

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(18);
  pdf.text('NM MART - DIGITAL BILL', 14, 17);
  pdf.setFontSize(10);
  pdf.text(`Bill number: ${String(invoice.billNumber || 'Unavailable')}`, 14, 25);
  pdf.text(`Date: ${formatDate(invoice.createdAt)}`, 14, 31);
  if (invoice.sellerGstin) pdf.text(`GSTIN: ${String(invoice.sellerGstin)}`, 105, 25);

  autoTable(pdf, {
    startY: 37,
    head: [['Product', 'Qty', 'Rate (INR)', 'GST', 'Amount (INR)']],
    body: invoice.items.map((item) => [
      String(item.name || 'Item'),
      formatPdfQuantity(item.quantity),
      formatPdfDecimal(item.rate),
      `${item.gstPercent == null || item.gstPercent === '' || !Number.isFinite(Number(item.gstPercent)) ? '—' : `${Number(item.gstPercent).toFixed(2)}%`} / ${formatPdfDecimal(item.gstAmount)}`,
      formatPdfDecimal(item.total)
    ]),
    theme: 'grid',
    styles: { font: 'helvetica', fontSize: 8, cellPadding: 2.5, overflow: 'linebreak' },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255] },
    columnStyles: {
      1: { halign: 'right', cellWidth: 17 },
      2: { halign: 'right', cellWidth: 27 },
      3: { halign: 'right', cellWidth: 35 },
      4: { halign: 'right', cellWidth: 30 }
    }
  });

  let summaryY = (pdf.lastAutoTable?.finalY || 37) + 9;
  const summaryRows = [
    ['Subtotal', invoice.subtotal],
    ['Discount', invoice.discount == null || invoice.discount === '' ? null : -Number(invoice.discount)],
    ['Delivery charge', invoice.deliveryCharge],
    ...(hasNonZeroAmount(invoice.cgstAmount) ? [['CGST', invoice.cgstAmount]] : []),
    ...(hasNonZeroAmount(invoice.sgstAmount) ? [['SGST', invoice.sgstAmount]] : []),
    ...(hasNonZeroAmount(invoice.igstAmount) ? [['IGST', invoice.igstAmount]] : []),
    ...(hasNonZeroAmount(invoice.cessAmount) ? [['CESS', invoice.cessAmount]] : []),
    ['Total GST (included)', invoice.totalGst],
    ['Round off', invoice.roundOff],
    ['Final bill amount', invoice.totalAmount]
  ];
  if (summaryY + (summaryRows.length * 7) + 20 > 285) {
    pdf.addPage();
    summaryY = 20;
  }
  pdf.setFontSize(10);
  summaryRows.forEach(([label, amount], index) => {
    const isFinal = index === summaryRows.length - 1;
    pdf.setFont('helvetica', isFinal ? 'bold' : 'normal');
    pdf.text(String(label), 120, summaryY + (index * 7));
    pdf.text(formatPdfAmount(amount), 196, summaryY + (index * 7), { align: 'right' });
  });

  const paymentY = summaryY + (summaryRows.length * 7) + 7;
  pdf.setFont('helvetica', 'normal');
  pdf.text(`Payment: ${String(invoice.paymentMethod || 'Unavailable')}`, 14, paymentY);
  pdf.text(`Status: ${String(invoice.paymentStatus || 'Unavailable')}`, 14, paymentY + 6);
  pdf.text(`Amount paid: ${formatPdfAmount(invoice.paidAmount)}`, 14, paymentY + 12);

  return pdf;
};

export const downloadInvoicePdf = async (invoice) => {
  const pdf = await createInvoicePdf(invoice);
  const safeBillNumber = String(invoice.billNumber || 'invoice').replace(/[^a-zA-Z0-9_-]/g, '-');
  pdf.save(`NM-Mart-${safeBillNumber}.pdf`);
};
