import React,{useEffect,useRef,useState} from 'react';
import {supabase} from '../../../supabase';

const cols='order_id,rating,comment';

export default function CounterBillFeedback({bill,currentUser,onBusyChange}) {
  const orderId=bill.id, tenant=currentUser.tenant_id, company=currentUser.company_code;
  const [record,setRecord]=useState(null),[status,setStatus]=useState('loading');
  const [error,setError]=useState(''),[rating,setRating]=useState(''),[comment,setComment]=useState('');
  const lock=useRef(false);

  useEffect(()=>{
    let active=true;
    supabase.from('pos_bill_feedback').select(cols).eq('tenant_id',tenant).eq('company_code',company)
      .eq('order_id',orderId).maybeSingle().then(({data,error:failure})=>{
      if(!active)return;
      if(failure){
        setStatus('unavailable');
        setError(['42P01','PGRST205'].includes(failure.code) ? 'Bill feedback storage is not enabled.' : 'Could not read bill feedback.');
      } else {setRecord(data);setStatus('ready');}
    },()=>{if(active){setStatus('unavailable');setError('Could not read bill feedback.');}});
    return ()=>{active=false;};
  },[orderId,tenant,company]);

  async function save(event) {
    event.preventDefault();
    if(lock.current||status!=='ready'||record||!/^[1-5]$/.test(rating)||comment.trim().length>500)return;
    lock.current=true;onBusyChange(true);setStatus('saving');setError('');
    try {
      const {data,error:failure}=await supabase.from('pos_bill_feedback')
        .insert({order_id:orderId,tenant_id:tenant,company_code:company,rating:Number(rating),comment:comment.trim()})
        .select(cols).single();
      if(failure||String(data?.order_id)!==String(orderId)){
        setError(failure?.code==='23505'?'Feedback is already recorded. Reopen this bill to view it.':'Could not confirm the save. Reopen this bill to check before retrying.');
        setStatus('unavailable');
        return;
      }
      setRecord(data);setStatus('ready');
    } catch {setStatus('unavailable');setError('Could not confirm the save. Reopen this bill to check.');}
    finally {lock.current=false;onBusyChange(false);}
  }

  return <div className="space-y-3 p-4">
    <p className="font-semibold">Bill {bill.order_number}</p>
    {status==='loading'&&<p role="status">Loading bill feedback…</p>}
    {error&&<p role="alert">{error}</p>}
    {record&&<div><p role="status">Recorded rating: {record.rating}/5</p>
      {record.comment&&<p className="whitespace-pre-wrap break-words">{record.comment}</p>}</div>}
    {!record&&['ready','saving'].includes(status)&&<form className="space-y-3" onSubmit={save}>
      <label className="block">Customer rating
        <select className="ml-2 rounded border p-2" value={rating} onChange={e=>setRating(e.target.value)} required disabled={status==='saving'}>
          <option value="">Select rating</option>
          {[1,2,3,4,5].map(value=><option key={value} value={value}>{value}/5</option>)}
        </select>
      </label>
      <label className="block">Customer feedback (optional)
        <textarea className="block w-full rounded border p-2" maxLength={500} value={comment} onChange={e=>setComment(e.target.value)} disabled={status==='saving'}/>
      </label>
      <button type="submit" className="rounded border px-3 py-2" disabled={!rating||status==='saving'}>Save feedback</button>
    </form>}
  </div>;
}
