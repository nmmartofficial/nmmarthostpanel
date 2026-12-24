const safeText = value => {
  const s = String(value ?? '');
  return /^[\s\uFEFF]*[=+@-]/u.test(s) || /^[\t\r\n]/.test(s) ? "'" + s : s;
};
const field = value => {
  const s = typeof value === 'number' && Number.isFinite(value) ? String(value) : safeText(value);
  return '"' + s.replaceAll('"', '""') + '"';
};
export const adminReportCsv = (headers,rows) => [headers,...rows].map(row=>row.map(field).join(',')).join('\r\n');
export function downloadAdminReportCsv(filename,headers,rows) {
  const url=URL.createObjectURL(new Blob(['\uFEFF',adminReportCsv(headers,rows)],{type:'text/csv;charset=utf-8'}));
  const link=document.createElement('a');
  link.href=url;
  link.download=filename;
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
