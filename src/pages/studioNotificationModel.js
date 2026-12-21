export const notificationRoutes = [
  ['/', 'Home'], ['/offers', 'Offers'], ['/products', 'Products'], ['/products?collection=offers', 'Offer products'],
];

export function buildNotification(form, recipients, requestId, now = Date.now()) {
  const title = form.title.trim();
  const body = form.body.trim();
  const image = form.image.trim();
  if (!title || title.length > 120 || !body || body.length > 1000) throw new Error('Enter a title and message.');
  if (!notificationRoutes.some(([route]) => route === form.route)) throw new Error('Choose a supported destination.');
  if (image && (image.length > 500 || !/^https:\/\/[A-Za-z0-9][A-Za-z0-9.-]+\/[^\s]+$/u.test(image))) throw new Error('Use a public HTTPS image URL.');
  if (form.audience === 'selected' && (!recipients.length || recipients.length > 100)) throw new Error('Select 1 to 100 customers.');
  let scheduledAt = null;
  if (form.when === 'later') {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/u.test(form.time)) throw new Error('Choose the scheduled date and time in IST.');
    const parsed = Date.parse(form.time + ':00+05:30');
    if (!Number.isFinite(parsed) || parsed <= now || parsed > now + 365*86400000) throw new Error('Choose a future time within 365 days.');
    scheduledAt = new Date(parsed).toISOString();
  }
  return {p_id:requestId,p_title:title,p_body:body,p_route:form.route,p_image:image||null,
    p_scheduled_at:scheduledAt,p_recipients:form.audience==='selected'?[...new Set(recipients)]:[]};
}
