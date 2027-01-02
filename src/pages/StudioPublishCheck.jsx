import {useState} from 'react';
import {ListChecks, History, Eye, ChevronRight} from 'lucide-react';
import {listStudioChanges} from '../utils/studioPublishChanges.js';
import RealAppPreview from './RealAppPreview';
import {getStudioPublishIssues} from '../utils/studioPublishCheck';
import StudioPhotoCheck from './StudioPhotoCheck';

export default function StudioPublishCheck({config,issues,dirty=false,revision,draftExists=false,onOpenTool,live,history=[],onPreviewVersion,busy=false,onPublishSelected}){
  const [showPreview,setShowPreview]=useState(false);
  const [selected,setSelected]=useState([]);
  if(!config)return <p className="text-sm text-slate-600">No Studio configuration loaded.</p>;
  const checks=issues??getStudioPublishIssues(config);
  const status=dirty?'Unsaved edits':draftExists?'Saved draft':'Published settings';
  const changes=listStudioChanges(live,config);
  const currentIds=selected.filter(id=>changes.some(x=>x.id===id));
  const blocking=checks.filter(x=>x.severity==='error').length;
  const toReview=checks.length-blocking;
  return <section className="space-y-4 studio-publish-center" data-show-preview={showPreview} aria-label="Preview and publish check">
    <div className="studio-compact-publish">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold text-slate-700">{status}</span>
        {Number.isInteger(revision)&&<span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-900">Live v{revision}</span>}
      </div>
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center gap-2 border-b bg-slate-50 px-3 py-2.5 font-semibold text-slate-900">
          <ListChecks size={17} aria-hidden="true"/> Changes to publish <span className="ml-auto rounded-full bg-blue-100 px-2 text-xs text-blue-900">{changes.length}</span>
        </div>
        {changes.length===0 ? <p className="px-3 py-3 text-sm text-slate-600">No changes compared with the live version.</p> : <ul className="divide-y divide-slate-100">
          {changes.map(change=><li key={change.id} className="flex min-h-12 items-center gap-2 px-3 py-2">
            {onPublishSelected&&change.id!=='other'&&<input type="checkbox" className="h-5 w-5 shrink-0 accent-blue-700" aria-label={'Select '+change.label} checked={currentIds.includes(change.id)} disabled={busy} onChange={e=>setSelected(e.target.checked?[...currentIds,change.id]:currentIds.filter(id=>id!==change.id))}/>}
            <div className="min-w-0 flex-1"><div className="font-semibold">{change.label}</div><div className="text-xs text-slate-600">{change.fields} {change.fields===1?'setting':'settings'} changed</div></div>
            {change.channel&&<span className="rounded-md bg-indigo-50 px-2 py-1 text-xs text-indigo-800">{change.channel}</span>}
            {change.tool&&<button type="button" aria-label={'Open '+change.label} onClick={()=>onOpenTool?.(change.tool)} className="min-h-10 rounded-lg px-2 text-blue-800"><ChevronRight size={17}/></button>}
          </li>)}
        </ul>}
      </div>
      {onPublishSelected ? <button type="button" className="min-h-11 rounded-lg bg-blue-700 px-3 font-semibold text-white disabled:opacity-40" disabled={busy||!currentIds.length||currentIds.length>=changes.length}
        onClick={async()=>{if(await onPublishSelected(currentIds))setSelected([]);}}>Publish {currentIds.length} selected {currentIds.length===1?'change':'changes'}</button>:<p className="text-xs text-slate-600">Publish applies the whole Studio draft. Publishing only selected changes is not available yet.</p>}

    </div>
    <div className="studio-publish-desktop-heading">
      <h3 className="font-bold text-lg">Preview &amp; Publish Check</h3>
      <p className="text-sm text-slate-600">{status}{Number.isInteger(revision)?' · Published revision '+revision:''}</p>
      <p className="text-sm text-slate-600">Review the current edits in the app preview before publishing. Orders are disabled in the preview.</p>
    </div>
    <div className="studio-publish-grid">
      <RealAppPreview config={config} section="Preview & Publish Check"/>
      <div className="space-y-4">
        <div className="rounded-xl border bg-white p-3">
          <h4 className="font-bold">Configuration checks</h4>
          <p className="mt-1 text-xs text-slate-600">{blocking} blocking · {toReview} to review</p>
          {checks.length===0?<p className="mt-2 text-sm">No configuration issues found.</p>:
            <ul className="mt-2 space-y-2">{checks.map((item,i)=><li key={i} className={'rounded p-2 text-sm '+(item.severity==='error'?'bg-red-50 text-red-900':'bg-amber-50 text-amber-900')}>
              <strong>{item.severity==='error'?'Fix before publishing':'Review'} · {item.section}</strong>
              <p>{item.message}</p>
              {onOpenTool&&item.tool&&<button type="button" className="mt-1 underline" onClick={()=>onOpenTool(item.tool)}>Open {item.tool}</button>}
            </li>)}</ul>}
        </div>
        <StudioPhotoCheck config={config}/>
      </div>
    </div>
    <div className="studio-compact-publish studio-compact-publish-actions">
      <details className="rounded-xl border border-slate-200 bg-white">
        <summary className="flex min-h-12 cursor-pointer items-center gap-2 px-3 font-semibold"><History size={17} aria-hidden="true"/> Version history</summary>
        <div className="space-y-2 border-t px-3 py-3 text-sm">
          <p className="text-xs text-slate-600">Preview a previous version first. Nothing changes live until you publish it.</p>
          {history.length===0?<p className="text-xs text-slate-600">No earlier revisions are available.</p>:history.slice(0,5).map(item=>
            <button type="button" key={item.revision} disabled={busy} onClick={()=>onPreviewVersion?.(item)} className="block min-h-11 w-full rounded-lg border px-3 text-left font-semibold text-blue-800">Preview restore to v{item.revision}</button>)}
          <button type="button" onClick={()=>onOpenTool?.('Versions')} className="min-h-10 text-left font-semibold text-blue-800">See all versions</button>
        </div>
      </details>
      <button type="button" className="flex min-h-11 items-center gap-2 self-start rounded-lg border border-slate-200 bg-white px-3 font-semibold text-blue-800" aria-expanded={showPreview} onClick={()=>setShowPreview(x=>!x)}><Eye size={17} aria-hidden="true"/>{showPreview?'Hide app preview':'Show app preview'}</button>
    </div>
    <p className="text-xs text-slate-600">The preview uses the app interface with preview data. Device behavior, checkout and live catalog prices still need device testing.</p>
  </section>;
}
