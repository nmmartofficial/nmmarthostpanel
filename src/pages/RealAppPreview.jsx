import React, {useEffect,useRef,useState} from 'react';

export default function RealAppPreview({config,section,layout}){
  const frame=useRef(null), latest=useRef(null), sequence=useRef(0);
  const [reload,setReload]=useState(0);
  const [status,setStatus]=useState('loading');
  const [festivalPreview,setFestivalPreview]=useState(true);
  const showFestival=section==='Festival theme';
  latest.current={
    config:showFestival&&festivalPreview
      ? {...config,design:{...config?.design,festOn:true,festStart:'',festEnd:''}}
      : config,
    layout,section
  };
  const send=()=>{
    if(!frame.current?.contentWindow)return;
    const requestId=++sequence.current;
    setStatus('updating');
    frame.current.contentWindow.postMessage(
      {type:'nm-studio-preview-config',requestId,...latest.current},window.location.origin
    );
  };
  useEffect(()=>{
    function receive(event){
      if(event.origin!==window.location.origin||event.source!==frame.current?.contentWindow)return;
      if(event.data?.type==='nm-studio-preview-ready'){send();return;}
      if(event.data?.requestId!==sequence.current)return;
      if(event.data?.type==='nm-studio-preview-applied')setStatus('applied');
      if(event.data?.type==='nm-studio-preview-invalid')setStatus('invalid');
    }
    window.addEventListener('message',receive);
    return ()=>window.removeEventListener('message',receive);
  },[]);
  useEffect(()=>{send();},[config,layout,section,festivalPreview]);
  return <aside className="studio-app-preview min-w-0 self-start rounded-xl bg-slate-100 p-2.5">
    <div className="mb-1 flex flex-wrap items-center justify-between gap-1">
      <strong className="text-sm">Real app preview</strong>
      <button type="button" className="text-xs underline" onClick={()=>{setStatus('loading');setReload(n=>n+1);}}>Restart preview</button>
    </div>
    <p className="mb-2 text-xs text-slate-600" role="status">
      {status==='applied'?'Draft applied · Ordering disabled':status==='invalid'?'Draft settings could not be applied':status==='updating'?'Updating preview…':'Loading preview…'}
    </p>
    {showFestival&&<label className="mb-2 flex items-center gap-2 text-xs text-slate-700">
      <input type="checkbox" checked={festivalPreview} onChange={e=>setFestivalPreview(e.target.checked)}/>
      Preview festival now (does not publish or change its schedule)
    </label>}
    <div className="mx-auto max-w-[402px] rounded-[28px] border-[6px] border-slate-900 overflow-hidden bg-white shadow-xl">
      <iframe key={reload} ref={frame} title="NM Mart app preview"
        src="/mobile-preview/mobile-preview.html" sandbox="allow-scripts allow-same-origin"
        className="studio-app-frame block w-full border-0" onLoad={send}/>
    </div>
  </aside>;
}
