export const storeHourDays = [
  ['mon', 'Monday'], ['tue', 'Tuesday'], ['wed', 'Wednesday'], ['thu', 'Thursday'],
  ['fri', 'Friday'], ['sat', 'Saturday'], ['sun', 'Sunday'],
];
export const maxStoreHolidays = 30;
export const storeHoursDefaults = {
  enabled: false,
  weekly: Object.fromEntries(storeHourDays.map(([day]) => [day, {closed: true, opens: '09:00', closes: '21:00'}])),
  holidays: [],
  deliveryPause: {enabled: false, start: '', end: ''},
  notice: '',
};

const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/u;
const datePattern = /^[1-9]\d{3}-\d{2}-\d{2}$/u;
const days = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const indiaOffset = (5 * 60 + 30) * 60_000;

function shape(value, keys) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function isDate(value) {
  if (typeof value !== 'string' || !datePattern.test(value)) return false;
  const timestamp = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
}

function isLocalDateTime(value) {
  return typeof value === 'string' && value.length === 16 && value[10] === 'T' &&
    isDate(value.slice(0, 10)) && timePattern.test(value.slice(11));
}

function boundedText(value, limit) {
  return typeof value === 'string' && Array.from(value).length <= limit;
}

export function storeHoursProblem(value) {
  if (!shape(value, ['enabled', 'weekly', 'holidays', 'deliveryPause', 'notice']) ||
      typeof value.enabled !== 'boolean' || !shape(value.weekly, storeHourDays.map(([day]) => day)) ||
      !boundedText(value.notice, 240)) return 'Check the hours settings and keep the notice within 240 characters.';
  for (const [day, label] of storeHourDays) {
    const row = value.weekly[day];
    if (!shape(row, ['closed', 'opens', 'closes']) || typeof row.closed !== 'boolean' ||
        typeof row.opens !== 'string' || typeof row.closes !== 'string' ||
        !timePattern.test(row.opens) || !timePattern.test(row.closes) || (!row.closed && row.opens >= row.closes)) {
      return label + ': choose a closing time after opening on the same day.';
    }
  }
  if (!Array.isArray(value.holidays) || value.holidays.length > maxStoreHolidays) return 'Use up to 30 holiday closures.';
  const dates = new Set();
  for (const holiday of value.holidays) {
    if (!shape(holiday, ['date', 'note']) || !isDate(holiday.date) || !boundedText(holiday.note, 120)) {
      return 'Choose a date for each holiday and keep its note within 120 characters.';
    }
    if (dates.has(holiday.date)) return 'Each holiday date can appear only once.';
    dates.add(holiday.date);
  }
  const pause = value.deliveryPause;
  if (!shape(pause, ['enabled', 'start', 'end']) || typeof pause.enabled !== 'boolean' ||
      !(pause.enabled === false && pause.start === '' && pause.end === '') &&
      (!isLocalDateTime(pause.start) || !isLocalDateTime(pause.end) || pause.start >= pause.end)) {
    return 'Choose a delivery pause start and a later end in IST, or clear both times.';
  }
  return '';
}

export function getStoreHoursStatus(value, now = Date.now()) {
  const epoch = now instanceof Date ? now.getTime() : typeof now === 'string' ? Date.parse(now) : now;
  if (!value?.enabled || storeHoursProblem(value) || !Number.isFinite(epoch)) {
    return {active: false, storeOpen: null, deliveryPaused: false, holiday: false, date: '', time: '', notice: ''};
  }
  // India has a fixed +05:30 offset for the supported modern schedules.
  const shifted = new Date(epoch + indiaOffset);
  if (!Number.isFinite(shifted.getTime())) {
    return {active: false, storeOpen: null, deliveryPaused: false, holiday: false, date: '', time: '', notice: ''};
  }
  const local = shifted.toISOString().slice(0, 16);
  const date = local.slice(0, 10);
  const time = local.slice(11);
  const holiday = value.holidays.find(item => item.date === date);
  const row = value.weekly[days[shifted.getUTCDay()]];
  const storeOpen = !holiday && !row.closed && row.opens <= time && time < row.closes;
  const pause = value.deliveryPause;
  const deliveryPaused = pause.enabled && pause.start <= local && local < pause.end;
  return {active: true, storeOpen, deliveryPaused, holiday: !!holiday, date, time,
    notice: holiday?.note?.trim() || value.notice.trim()};
}
