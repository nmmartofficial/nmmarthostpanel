export const voucherDay = (value = new Date()) =>
  new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(value);
export const voucherMoney = amount => new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(amount);
export const emptyVoucher = () => ({type:'Receipt',account:'',date:voucherDay(),lines:[]});

export function voucherLine(user, amount, remarks) {
  const id = String(user?.id ?? '');
  const value = String(amount).trim();
  if (!/^[1-9]\d{0,18}$/.test(id) || !/^\d{1,10}(\.\d{1,2})?$/.test(value) || Number(value)<=0)
    throw new Error('Select a customer and enter a positive amount with up to two decimal places.');
  if (remarks.trim().length > 150) throw new Error('Remarks must be no more than 150 characters.');
  return {user_id:id,amount:Number(value).toFixed(2),remarks:remarks.trim(),name:user.name || 'Customer #' + id};
}

export function voucherPayload(form) {
  if (!['Receipt','Payment'].includes(form.type) || !['Cash','Bank'].includes(form.account)
    || !/^\d{4}-\d{2}-\d{2}$/.test(form.date) || form.date < '2000-01-01' || form.date > voucherDay()
    || form.lines.length<1 || form.lines.length>50) throw new Error('Select Cash or Bank, a valid voucher date, and add 1–50 entries.');
  return {type:form.type,account:form.account,date:form.date,
    lines:form.lines.map(({user_id,amount,remarks})=>({user_id,amount,remarks}))};
}

export function storedVoucherResult(data, pending) {
  if (!data || !['saved','rejected','closed','mismatch','not_found'].includes(data.status))
    throw new Error('Server response not confirmed.');
  if (data.status === 'saved' && (data.receipt?.request_id!==pending || !/^WV-[1-9]\d*$/.test(data.receipt.number)
    || !Array.isArray(data.receipt.lines) || data.receipt.lines.length===0 || !(Number(data.receipt.total)>0)))
    throw new Error('Saved voucher receipt could not be verified.');
  return data;
}
