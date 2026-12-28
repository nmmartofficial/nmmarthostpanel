const indiaDate = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric',
});
const indiaTime = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hourCycle: 'h12',
});

export function formatOrderPlacedTime(createdAt) {
  // Orders.created_at is a server timestamptz. Do not guess a zone or substitute updated_at.
  if (typeof createdAt !== 'string' || !/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})$/u.test(createdAt)) return null;
  const date = new Date(createdAt);
  if (!Number.isFinite(date.getTime())) return null;
  return {time: indiaTime.format(date).toUpperCase() + ' IST', date: indiaDate.format(date), iso: date.toISOString()};
}
