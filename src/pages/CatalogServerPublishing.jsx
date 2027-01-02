import React,{useState} from 'react';

export default function CatalogServerPublishing({request,available}) {
  const [table,setTable]=useState('products'),[id,setId]=useState(''),[destination,setDestination]=useState('both');
  const [record,setRecord]=useState(null),[patch,setPatch]=useState('{}'),[pending,setPending]=useState(null);
  const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
  function reset(){setRecord(null);setPatch('{}');setMessage('');}
  async function load(){
    setBusy(true);reset();
    try{setRecord(await request('/control/catalog/read',{table,recordId:id.trim()}));}
    catch(e){setMessage(e.message); }finally{setBusy(false);}
  }
  async function publish(){
    let payload=pending;
    if(!payload){
      let changes;try{changes=JSON.parse(patch);}catch{setMessage('Enter valid JSON changes.');return;}
      if(!changes||Array.isArray(changes)||typeof changes!=='object'||!Object.keys(changes).length){setMessage('Enter at least one field to change.');return;}
      if(!window.confirm('Publish these catalog changes to '+destination+'?'))return;
      payload={table,recordId:id.trim(),destination,revision:record.revision,patch:changes,operationId:crypto.randomUUID()};
      setPending(payload);
    }
    setBusy(true);setMessage('');
    try{await request('/control/catalog/write',payload);setPending(null);setRecord(null);setPatch('{}');setMessage('Changes verified on requested destination(s). Reload to view.');}
    catch(e){setMessage(e.message+' Retry the same operation to avoid duplicate writes.');}
    finally{setBusy(false);}
  }
  return <section className="space-y-3 rounded-xl border p-4">
    <h4 className="font-semibold">Catalog server publishing</h4>
    <p className="text-sm text-slate-600">Publish an existing product, brand, category or subcategory through the synchronization coordinator. Financial and order records are excluded.</p>
    {!available&&<p className="text-sm text-amber-800">Connect the gateway and coordinator to use publishing.</p>}
    <fieldset disabled={!available||busy||!!pending} className="space-y-3">
      <label className="block text-sm">Catalog type<select className="mt-1 w-full rounded border p-2" value={table} onChange={e=>{setTable(e.target.value);reset();}}>
        {['products','brands','categories','subcategories'].map(t=><option key={t}>{t}</option>)}
      </select></label>
      <label className="block text-sm">Record ID<input className="mt-1 w-full rounded border p-2" value={id} onChange={e=>{setId(e.target.value);reset();}}/></label>
      <button type="button" className="rounded border px-3 py-2 text-sm" disabled={!id.trim()} onClick={load}>Load record</button>
      <label className="block text-sm">Destination<select className="mt-1 w-full rounded border p-2" value={destination} onChange={e=>setDestination(e.target.value)}>
        <option value="both">Both servers</option><option value="primary">Cloud only</option><option value="standby">Self-hosted only</option>
      </select></label>
      {record&&<><details><summary className="text-sm">Current record</summary><pre className="max-h-60 overflow-auto text-xs">{JSON.stringify(record.record,null,2)}</pre></details>
        <label className="block text-sm">Changed fields (JSON)<textarea className="mt-1 w-full rounded border p-2 font-mono" value={patch} onChange={e=>setPatch(e.target.value)}/></label></>}
    </fieldset>
    {(record||pending)&&<button type="button" disabled={busy||!available} onClick={publish} className="rounded border px-3 py-2 text-sm">{busy?'Working…':pending?'Retry same operation':'Publish changes'}</button>}
    <p role="status" className="text-sm">{message}</p>
  </section>;
}
