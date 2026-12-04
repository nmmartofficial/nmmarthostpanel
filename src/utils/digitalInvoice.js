export const normalizeWhatsAppMobile = (value) => {
  let digits = String(value ?? '').replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);

  if (/^[6-9]\d{9}$/.test(digits)) return `91${digits}`;
  if (/^91[6-9]\d{9}$/.test(digits)) return digits;
  if (/^[1-9]\d{7,14}$/.test(digits)) return digits;
  return '';
};

export const buildWhatsAppInvoiceUrl = (mobile, billNumber, invoiceUrl) => {
  const phone = normalizeWhatsAppMobile(mobile);
  if (!phone || !billNumber || !invoiceUrl) return '';

  const message = `Namaste! Your NM Mart bill #${billNumber} is ready. View or download it here: ${invoiceUrl}`;
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
};
