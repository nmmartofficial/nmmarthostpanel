import {useEffect,useRef,useState} from 'react';
import {collectStudioPhotos,checkStudioPhotos} from '../utils/studioPhotoCheck';

export default function StudioPhotoCheck({config}){
  const [result,setResult]=useState(null);
  const run=useRef(0);
  const photos=collectStudioPhotos(config);
  const signature=JSON.stringify(photos);
  useEffect(()=>{run.current++;setResult(null);return ()=>{run.current++;};},[signature]);
  async function check(){
    const id=++run.current;
    setResult({loading:true});
    const results=await checkStudioPhotos(photos);
    if(run.current===id)setResult({results});
  }
  return <section className="rounded-xl border bg-white p-3 space-y-2">
    <h4 className="font-bold">Photo availability</h4>
    <p className="text-xs text-slate-600">{photos.length} configured photo addresses. Check loads up to 80 in this browser.</p>
    <button type="button" disabled={result?.loading||!photos.length} onClick={check} className="rounded border px-3 py-2 text-sm disabled:opacity-50">
      {result?.loading?'Checking photos…':'Check photos'}
    </button>
    {result?.results&&<div role="status" className="text-sm">
      <p>{result.results.filter(x=>x.ok).length} loaded · {result.results.filter(x=>!x.ok).length} could not load</p>
      {result.results.filter(x=>!x.ok).map(x=><p key={x.label} className="break-all text-amber-800">{x.label}</p>)}
      <p className="text-xs text-slate-600">A failed browser load can also mean a network or access restriction.</p>
    </div>}
  </section>;
}
