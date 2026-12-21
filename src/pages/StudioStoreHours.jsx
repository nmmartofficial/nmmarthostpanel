import React, {useEffect, useState} from 'react';
import {
  getStoreHoursStatus, maxStoreHolidays, storeHourDays, storeHoursDefaults, storeHoursProblem,
} from '../utils/studioStoreHours';

const field = 'block w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-slate-800';
const section = 'space-y-2 rounded-xl border border-slate-200 p-3';

export default function StudioStoreHours({value = storeHoursDefaults, onChange}) {
  function dayChange(day, changes) {
    onChange({...value, weekly: {...value.weekly, [day]: {...value.weekly[day], ...changes}}});
  }
  function holidayChange(index, changes) {
    onChange({...value, holidays: value.holidays.map((item, i) => i === index ? {...item, ...changes} : item)});
  }
  function pauseChange(changes) {
    onChange({...value, deliveryPause: {...value.deliveryPause, ...changes}});
  }
  return <section aria-label="Store Hours & Holiday Manager" className="space-y-4 min-w-0">
    <div>
      <h4 className="font-bold text-base">Store Hours &amp; Holiday Manager</h4>
      <p className="text-xs text-slate-600">All dates and times are India Standard Time (IST). These settings are informational; they do not block checkout or POS.</p>
    </div>
    <label className="flex gap-2 items-center">
      <input type="checkbox" checked={value.enabled} onChange={e => onChange({...value, enabled: e.target.checked})}/>
      Enable store-hours information
    </label>
    <fieldset className={section}>
      <legend className="px-1 font-semibold">Weekly opening hours</legend>
      <p className="text-xs text-slate-600">Each day uses a same-day opening and closing time. Leave other days closed.</p>
      {storeHourDays.map(([day, label]) => {
        const row = value.weekly[day];
        return <div key={day} className="grid grid-cols-2 gap-2 items-center border-b pb-2 sm:grid-cols-4">
          <span className="font-medium">{label}</span>
          <label className="flex gap-1 items-center">
            <input type="checkbox" checked={row.closed} onChange={e => dayChange(day, {closed:e.target.checked})}/>Closed
          </label>
          <input className={field} aria-label={label + ' opens'} type="time" value={row.opens} disabled={row.closed} onChange={e => dayChange(day, {opens:e.target.value})}/>
          <input className={field} aria-label={label + ' closes'} type="time" value={row.closes} disabled={row.closed} onChange={e => dayChange(day, {closes:e.target.value})}/>
        </div>;
      })}
    </fieldset>
    <fieldset className={section}>
      <legend className="px-1 font-semibold">Holiday closures</legend>
      <p className="text-xs text-slate-600">A listed date is closed all day, even if its weekday is normally open.</p>
      {value.holidays.map((holiday, index) => <div key={index} className="grid gap-2 sm:grid-cols-2 border-b pb-2">
        <label>Holiday date {index+1}<input className={field} type="date" value={holiday.date} onChange={e => holidayChange(index, {date:e.target.value})}/></label>
        <label>Optional holiday notice<input className={field} maxLength={120} value={holiday.note} onChange={e => holidayChange(index, {note:e.target.value})}/></label>
        <button type="button" className="text-left text-xs underline" onClick={() => onChange({...value, holidays:value.holidays.filter((_,i)=> i!==index)})}>Remove holiday {index+1}</button>
      </div>)}
      <button type="button" className="rounded-lg border px-3 py-1.5 disabled:opacity-50" disabled={value.holidays.length>=maxStoreHolidays}
        onClick={() => onChange({...value, holidays:[...value.holidays, {date:'', note:''}]})}>Add holiday</button>
    </fieldset>
    <fieldset className={section}>
      <legend className="px-1 font-semibold">Temporary delivery pause</legend>
      <label className="flex gap-2 items-center">
        <input type="checkbox" checked={value.deliveryPause.enabled} onChange={e => pauseChange({enabled:e.target.checked})}/>
        Show a delivery pause during the scheduled period
      </label>
      <div className="grid gap-2 sm:grid-cols-2">
        <label>Pause starts (IST)<input className={field} type="datetime-local" value={value.deliveryPause.start} onChange={e => pauseChange({start:e.target.value})}/></label>
        <label>Pause ends (IST)<input className={field} type="datetime-local" value={value.deliveryPause.end} onChange={e => pauseChange({end:e.target.value})}/></label>
      </div>
      <button type="button" className="text-xs underline" onClick={() => pauseChange({enabled:false,start:'',end:''})}>Clear pause</button>
    </fieldset>
    <label className="block">Customer notice
      <textarea className={field} rows={3} maxLength={240} value={value.notice} onChange={e => onChange({...value, notice:e.target.value})}/>
    </label>
    {storeHoursProblem(value) && <p role="status" className="text-xs font-medium text-red-700">{storeHoursProblem(value)}</p>}
  </section>;
}

export function StoreHoursPreview({value = storeHoursDefaults, now}) {
  const [clock, setClock] = useState(Date.now);
  useEffect(() => {
    if (now !== undefined) return undefined;
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [now]);
  const status = getStoreHoursStatus(value, now ?? clock);
  return <aside aria-label="Store hours preview" className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 min-w-0">
    <h4 className="font-bold">Store hours preview</h4>
    {!status.active ? <p className="text-sm text-slate-600">{value.enabled ? 'Complete the hours settings to preview.' : 'Store-hours information is off.'}</p> :
      <>
        <p className="text-xs text-slate-600">{status.date} · {status.time} IST</p>
        <p className="font-semibold">{status.holiday ? 'Closed for holiday' : status.storeOpen ? 'Store open' : 'Store closed'}</p>
        {status.deliveryPaused && <p className="font-medium text-amber-800">Delivery temporarily paused</p>}
        {status.notice && <p className="whitespace-pre-wrap break-words">{status.notice}</p>}
      </>}
  </aside>;
}
