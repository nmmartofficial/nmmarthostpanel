export const smartDefaults = {
  version: 1, festivals: [], synonyms: [], substitutions: [],
  recommendations: {enabled: false, limit: 6},
  buyAgain: {enabled: true, limit: 12},
  delivery: {enabled: false, slots: []},
};
const obj = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const keys = (x, allowed) => obj(x) && Object.keys(x).every(k => allowed.includes(k));
const hex = x => typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x);
const id = x => typeof x === 'string' && /^[1-9][0-9]{0,14}$/.test(x);
const date = x => typeof x === 'string' && /^\d{4}-\d\d-\d\d$/.test(x) && !Number.isNaN(Date.parse(x)) && new Date(x).toISOString().slice(0,10) === x;
const time = x => typeof x === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(x);
const label = (x, n) => typeof x === 'string' && x.trim().length > 0 && x.length <= n;
export function smartProblem(c) {
  if (!keys(c,['version','festivals','synonyms','substitutions','recommendations','buyAgain','delivery']) || c.version !== 1 ||
      !Array.isArray(c.festivals) || c.festivals.length > 12 || !Array.isArray(c.synonyms) || c.synonyms.length > 50 ||
      !Array.isArray(c.substitutions) || c.substitutions.length > 100) return 'Check the settings format.';
  if (c.festivals.some(f => !keys(f,['name','start','end','primary','accent','image']) || !label(f.name,60) ||
      !date(f.start) || !date(f.end) || f.start > f.end || !hex(f.primary) || !hex(f.accent) ||
      typeof f.image !== 'string' || (f.image && !/^https:\/\/[a-z0-9.-]+(\/[^\s\\]*)?$/i.test(f.image)) || f.image.length > 1024)) return 'Check festival dates, colors and image URLs.';
  const dates = c.festivals.slice().sort((a,b)=>a.start.localeCompare(b.start));
  if (dates.some((f,i)=>i>0 && f.start <= dates[i-1].end)) return 'Festival dates must not overlap.';
  if (c.synonyms.some(g=>!Array.isArray(g)||g.length<2||g.length>8||g.some(t=>!label(t,60))||
      new Set(g.map(t=>t.trim().toLowerCase())).size!==g.length)) return 'Each synonym group needs 2–8 distinct words.';
  if (c.substitutions.some(s=>!keys(s,['product','alternatives'])||!id(s.product)||!Array.isArray(s.alternatives)||
      s.alternatives.length<1||s.alternatives.length>8||s.alternatives.some(a=>!id(a)||a===s.product)||
      new Set(s.alternatives).size!==s.alternatives.length) ||
      new Set(c.substitutions.map(s=>s.product)).size!==c.substitutions.length) return 'Check substitute product IDs.';
  for (const k of ['recommendations','buyAgain']) {
    const v=c[k];
    if (!keys(v,['enabled','limit']) || typeof v.enabled!=='boolean' || !Number.isInteger(v.limit) || v.limit<1 || v.limit>30) return 'Check product limits.';
  }
  if (!keys(c.delivery,['enabled','slots']) || typeof c.delivery.enabled!=='boolean' || !Array.isArray(c.delivery.slots) || c.delivery.slots.length>40 ||
      c.delivery.slots.some(s=>!keys(s,['day','start','end','capacity'])||!Number.isInteger(s.day)||s.day<1||s.day>7||
        !time(s.start)||!time(s.end)||s.start>=s.end||!Number.isInteger(s.capacity)||s.capacity<1||s.capacity>1000)) return 'Check delivery slots and capacities.';
  const slots=c.delivery.slots;
  if(slots.some((s,i)=>slots.some((t,j)=>j<i&&s.day===t.day&&s.start<t.end&&t.start<s.end))) return 'Delivery slots on the same day must not overlap.';
  return '';
}
