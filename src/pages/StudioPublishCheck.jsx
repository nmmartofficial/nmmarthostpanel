import RealAppPreview from './RealAppPreview';
import {getStudioPublishIssues} from '../utils/studioPublishCheck';
import StudioPhotoCheck from './StudioPhotoCheck';

export default function StudioPublishCheck({config,issues,dirty=false,revision,draftExists=false,onOpenTool}){
  if(!config)return <p className="text-sm text-slate-600">No Studio configuration loaded.</p>;
  const checks=issues??getStudioPublishIssues(config);
  const status=dirty?'Unsaved edits':draftExists?'Saved draft':'Published settings';
  return <section className="space-y-4" aria-label="Preview and publish check">
    <div>
      <h3 className="font-bold text-lg">Preview &amp; Publish Check</h3>
      <p className="text-sm text-slate-600">{status}{Number.isInteger(revision)?' · Published revision '+revision:''}</p>
      <p className="text-sm text-slate-600">Review the current edits in the app preview before publishing. Orders are disabled in the preview.</p>
    </div>
    <div className="studio-publish-grid">
      <RealAppPreview config={config} section="Preview & Publish Check"/>
      <div className="space-y-4">
        <div className="rounded-xl border bg-white p-3">
          <h4 className="font-bold">Configuration checks</h4>
          <p className="mt-1 text-xs text-slate-600">{checks.filter(x=>x.severity==='error').length} blocking · {checks.filter(x=>x.severity!=='error').length} to review</p>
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
    <p className="text-xs text-slate-600">The preview uses the app interface with preview data. Device behavior, checkout and live catalog prices still need device testing.</p>
  </section>;
}
