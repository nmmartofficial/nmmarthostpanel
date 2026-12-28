import React, { useEffect, useRef, useState } from 'react';

export default function RealAppPreview({config,section,layout}) {
  const frame=useRef(null);
  const latest=useRef(config);
  const [reload,setReload]=useState(0);
  const [ready,setReady]=useState(false);
  latest.current={config,layout};
  const send=()=>{
    frame.current?.contentWindow?.postMessage(
      {type:'nm-studio-preview-config',...latest.current},window.location.origin
    );
  };
  useEffect(()=>{
    function receive(event){
      if(event.origin!==window.location.origin || event.source!==frame.current?.contentWindow ||
        event.data?.type!=='nm-studio-preview-ready')return;
      setReady(true);
      send();
    }
    window.addEventListener('message',receive);
    return ()=>window.removeEventListener('message',receive);
  },[]);
  useEffect(()=>{send();},[config,layout]);
  return <aside className="bg-slate-100 rounded-2xl p-4 min-w-0 self-start lg:sticky lg:top-2">
    <div className="flex justify-between items-center gap-2 mb-2">
      <strong className="text-sm">Real app preview</strong>
      <button type="button" className="text-xs underline" onClick={()=>{setReady(false);setReload(n=>n+1);}}>Restart preview</button>
    </div>
    <p className="text-xs text-slate-600 mb-3">Shared app screens · {section} · Draft changes appear here immediately. Orders and account changes are disabled.</p>
    {!ready&&<p className="text-xs mb-2">Loading app preview…</p>}
    <div className="mx-auto max-w-[402px] rounded-[28px] border-[6px] border-slate-900 overflow-hidden bg-white shadow-xl">
      <iframe key={reload} ref={frame} title="NM Mart app preview"
        src="/mobile-preview/mobile-preview.html" sandbox="allow-scripts allow-same-origin"
        className="block w-full h-[min(72vh,780px)] min-h-[420px] border-0" onLoad={send}/>
    </div>
  </aside>;
}
