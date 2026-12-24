import React, { memo } from 'react';
import { Cpu, X } from 'lucide-react';
import { usePOS } from '../context';

const HardwareDashboard = memo(() => {
  const {showHardwareDashboard:open,lastHardwareAction:activity,hardwareLogs:logs,isTouchMode,
    setShowHardwareDashboard:close,handleGlobalKey:onKeyDown}=usePOS();
  if(!open)return null;
  return <div className="fixed inset-0 z-[3200] flex items-center justify-center bg-slate-900/75 p-4" onKeyDown={onKeyDown}>
    <section className="max-h-[90dvh] w-full max-w-3xl overflow-auto rounded-2xl bg-white text-slate-900"
      role="dialog" aria-modal="true" aria-labelledby="pos-devices-title">
      <header className="flex items-center gap-3 bg-slate-800 p-4 text-white">
        <Cpu size={23}/><h2 className="grow text-lg font-black" id="pos-devices-title">Device activity</h2>
        <button type="button" aria-label="Close device activity" className="p-2" onClick={()=>close(false)}><X/></button>
      </header>
      <div className="space-y-4 p-5">
        <p className="rounded border bg-slate-50 p-3">This is this tab’s activity log. The panel does not check physical printer, cutter, drawer, scale or scanner connections.</p>
        <dl className="grid grid-cols-2 gap-2 text-sm">
          <dt>Last scanner input</dt><dd>{activity?.scanner||'Not recorded'}</dd>
          <dt>Last printer action</dt><dd>{activity?.printer||'Not recorded'}</dd>
          <dt>Last checkout action</dt><dd>{activity?.checkout||'Not recorded'}</dd>
          <dt>Touch layout</dt><dd>{isTouchMode?'On':'Off'}</dd>
        </dl>
        <h3 className="font-bold">Recent actions</h3>
        {(logs||[]).length?<ul className="divide-y rounded border px-3 text-sm">
          {logs.map(event=><li key={event.id} className="py-2"><span className="font-bold">{event.device}</span>{' · '}{event.event}{' · '}{event.time}</li>)}
        </ul>:<p>No device actions recorded in this tab.</p>}
      </div>
    </section>
  </div>;
});
HardwareDashboard.displayName='HardwareDashboard';
export default HardwareDashboard;
