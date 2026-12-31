import React,{useEffect,useState} from 'react';
import {supabase} from '../supabase';
import {buildNotification,notificationRoutes} from './studioNotificationModel';

const initial = {title:'',body:'',image:'',route:'/offers',audience:'all',when:'now',time:''};
const input='w-full rounded-lg border border-slate-300 bg-white px-3 py-2';
const dayFormat=new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'});
const statuses={queued:'Queued',sending:'Sending',completed:'Completed',partial:'Partly accepted',failed:'Failed',cancelled:'Cancelled',review:'Needs review'};

function NotificationWorkspace({tenant,company}) {
  const [form,setForm]=useState(initial);
  const [search,setSearch]=useState('');
  const [matches,setMatches]=useState([]);
  const [selected,setSelected]=useState([]);
  const [campaigns,setCampaigns]=useState([]);
  const [audienceStats,setAudienceStats]=useState(null);
  const [statsError,setStatsError]=useState(false);
  const [refreshKey,setRefreshKey]=useState(0);
  const [notice,setNotice]=useState('');
  const [busy,setBusy]=useState(false);
  const [requestId,setRequestId]=useState(()=>crypto.randomUUID());

  async function action(p_action, params={}) {
    const {data,error}=await supabase.rpc('studio_notification_center',{p_tenant:tenant,p_company:company,p_action,...params});
    if(error) throw error;
    return Array.isArray(data)?data:[];
  }

  useEffect(()=>{
    let active=true;
    function refresh(){
      supabase.rpc('studio_push_audience_summary',{p_tenant:tenant,p_company:company}).then(({data,error})=>{
        if(!active)return;
        setStatsError(Boolean(error));
        setAudienceStats(error?null:data);
      }).catch(()=>{if(active){setStatsError(true);setAudienceStats(null);}});
      supabase.rpc('studio_notification_center',{p_tenant:tenant,p_company:company,p_action:'list'}).then(({data,error})=>{
        if(!active)return;
        if(error)setNotice('Campaign history is unavailable. Check backend setup and permissions.');
        else setCampaigns(Array.isArray(data)?data:[]);
      });
    }
    refresh();
    const interval=setInterval(refresh,20000);
    return ()=>{active=false;clearInterval(interval);};
  },[tenant,company,refreshKey]);

  function edit(name,value){setForm(current=>({...current,[name]:value}));}
  async function searchCustomers(event){
    event.preventDefault();
    setBusy(true);setNotice('');
    try{setMatches(await action('recipients',{p_search:search}));}
    catch{setNotice('Customer search failed. Check your store permissions.');}
    finally{setBusy(false);}
  }

  async function queue(event,isTest=false){
    event.preventDefault();
    let payload;
    try{payload=buildNotification(isTest?{...form,title:'NM Mart test notification',body:'This is a notification test from NM Mart.',image:'',route:'/offers',when:'now'}:form,selected.map(item=>item.id),isTest?crypto.randomUUID():requestId);}
    catch(error){setNotice(error.message);return;}
    if(!audienceStats || statsError || audienceStats.eligible_devices===0){setNotice('No eligible devices. Customers must be linked to this store and opt in to offers.');return;}
    if(audienceStats.eligible_devices>200 && form.audience==='all'){setNotice('This worker supports up to 200 devices per campaign. Select customers in smaller groups.');return;}
    if(!window.confirm((isTest?'Queue a TEST notification for ':'Queue this promotional notification for ')+(form.audience==='all'?'all eligible customers':selected.length+' selected customers')+' at '+(payload.p_scheduled_at?dayFormat.format(new Date(payload.p_scheduled_at))+' IST':'the next worker run')+'?')) return;
    setBusy(true);setNotice('');
    try{
      setCampaigns(await action('enqueue',payload));
      if(!isTest){setForm(initial);setMatches([]);setSelected([]);setSearch('');setRequestId(crypto.randomUUID());}
      setNotice('Campaign queued. History will update after the worker runs.');
    }catch{setNotice('Queue result not confirmed. Retry with the same draft; the request ID prevents duplicates.');}
    finally{setBusy(false);}
  }

  async function cancel(id){
    if(!window.confirm('Cancel this queued campaign?'))return;
    setBusy(true);setNotice('');
    try{setCampaigns(await action('cancel',{p_id:id}));setNotice('Campaign cancelled.');}
    catch{setNotice('Could not cancel. The campaign may already be sending.');}
    finally{setBusy(false);}
  }

  return <section className="space-y-4 text-slate-800">
    <p className="text-sm text-slate-600">Promotional Android push for customers who opted in to this store’s promotions. Campaigns wait for the background worker. Accepted counts come from Firebase, not confirmed device delivery.</p>
    <section className="rounded-xl border bg-slate-50 p-4" aria-label="Push audience">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-bold">Android notification audience</h4>
        <button type="button" className="rounded border px-3 py-1 text-sm" onClick={()=>setRefreshKey(k=>k+1)}>Refresh</button>
      </div>
      {statsError?<p role="alert">Audience counts are unavailable. Check backend access.</p>:!audienceStats?<p>Loading audience…</p>:<>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {[
            ['Store-linked registered users',audienceStats.registered_users],
            ['Store-linked active devices',audienceStats.registered_devices],
            ['Offer opt-in users',audienceStats.eligible_users],
            ['Eligible devices for push',audienceStats.eligible_devices],
            ...(audienceStats.project_registered_users==null?[]:[['Project-wide registered Android users',audienceStats.project_registered_users],['Project-wide active Android devices',audienceStats.project_registered_devices]])
          ].map(([label,count])=><div key={label} className="rounded-lg border bg-white p-3"><p className="text-xs text-slate-600">{label}</p><strong className="text-xl">{count}</strong></div>)}
        </div>
        <p className="mt-2 text-xs text-slate-600">Counts are active registered accounts and devices, not total Play Store installs. Project-wide counts may include accounts not linked to this store.</p>
        {audienceStats.eligible_devices===0&&<p role="status" className="mt-2 rounded bg-amber-100 p-2 text-sm text-amber-900">No eligible devices yet. Link customer accounts to this store and have customers enable offer notifications in the app.</p>}
        {audienceStats.eligible_devices>200&&<p className="mt-2 text-sm text-amber-900">Select customers in groups of up to 100. The current worker accepts up to 200 devices per campaign.</p>}
      </>}
    </section>
    <form onSubmit={queue} id="studio-notification-compose">
      <fieldset disabled={busy} className="grid gap-3 md:grid-cols-2">
        <label>Title<input required maxLength={120} className={input} value={form.title} onChange={e=>edit('title',e.target.value)}/></label>
        <label>Destination<select className={input} value={form.route} onChange={e=>edit('route',e.target.value)}>
          {notificationRoutes.map(([route,label])=><option key={route} value={route}>{label}</option>)}
        </select></label>
        <label className="md:col-span-2">Message<textarea required maxLength={1000} className={input} value={form.body} onChange={e=>edit('body',e.target.value)}/></label>
        <label className="md:col-span-2">Optional public image URL<input type="url" maxLength={500} className={input} value={form.image} onChange={e=>edit('image',e.target.value)}/></label>
        <label>Audience<select className={input} value={form.audience} onChange={e=>edit('audience',e.target.value)}>
          <option value="all">All opted-in customers</option><option value="selected">Selected customers</option>
        </select></label>
        <label>Delivery time<select className={input} value={form.when} onChange={e=>edit('when',e.target.value)}>
          <option value="now">Next worker run</option><option value="later">Schedule</option>
        </select></label>
        {form.when==='later'&&<label>Scheduled date and time (IST)<input type="datetime-local" required className={input} value={form.time} onChange={e=>edit('time',e.target.value)}/></label>}
      </fieldset>
    </form>
    {form.audience==='selected'&&<div className="space-y-2 rounded-lg border p-3">
      <form onSubmit={searchCustomers} className="flex flex-wrap items-end gap-2">
        <label className="grow">Find opted-in customers by email<input required minLength={3} maxLength={100} className={input} value={search} onChange={e=>setSearch(e.target.value)}/></label>
        <button disabled={busy} className="rounded-lg border px-3 py-2">Find</button>
      </form>
      {matches.map(match=><button type="button" key={match.id} disabled={busy||selected.length>=100||selected.some(item=>item.id===match.id)}
        className="mr-2 rounded border px-2 disabled:opacity-50" onClick={()=>setSelected(list=>[...list,match])}>Add {match.email}</button>)}
      <div>{selected.length} selected</div>
      {selected.map(match=><button type="button" key={match.id} disabled={busy} className="mr-2 rounded border px-2"
        onClick={()=>setSelected(list=>list.filter(item=>item.id!==match.id))}>Remove {match.email}</button>)}
    </div>}
    <article className="rounded-xl border bg-slate-50 p-3">
      <p className="text-xs uppercase text-slate-500">Customer preview</p>
      <p className="break-words font-semibold">{form.title||'Offer title'}</p>
      <p className="whitespace-pre-wrap break-words text-sm">{form.body||'Your promotional message appears here.'}</p>
      {form.image&&<p className="text-xs text-slate-500">Includes an image link</p>}
    </article>
    <button type="button" disabled={busy||!audienceStats?.eligible_devices} onClick={e=>queue(e,true)} className="mr-2 rounded-lg border border-blue-700 px-4 py-2 font-semibold text-blue-700 disabled:opacity-50">Queue test notification</button>
    <button type="submit" form="studio-notification-compose" disabled={busy||!audienceStats?.eligible_devices} className="rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white disabled:opacity-50">Queue campaign</button>
    <p role="status" className="text-sm">{notice}</p>
    <section aria-label="Campaign history" className="space-y-2">
      <h4 className="font-bold">Campaign history</h4>
      {!campaigns.length&&<p>No campaigns listed.</p>}
      {campaigns.map(item=><article key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-white p-3">
        <div><p className="break-words font-semibold">{item.title}</p>
          <p className="text-sm">{dayFormat.format(new Date(item.scheduled_at))} IST · {statuses[item.status]||item.status}</p>
          <p className="text-xs">{item.target_count} targeted · {item.sent_count} accepted · {item.failed_count} failed</p>
        </div>
        {item.status==='queued'&&<button type="button" disabled={busy} onClick={()=>cancel(item.id)} className="rounded border px-2 py-1">Cancel</button>}
      </article>)}
    </section>
  </section>;
}

export default function CustomerNotificationCenter({tenant,company}){
  if(!tenant||!company)return <p>No active store selected.</p>;
  return <NotificationWorkspace key={tenant+':'+company} tenant={tenant} company={company}/>;
}
