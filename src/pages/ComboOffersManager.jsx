import React,{useEffect,useState} from 'react';
import {supabase} from '../supabase';

const field='block w-full rounded-lg border border-slate-300 bg-white p-2 text-sm';
const button='rounded-lg border px-3 py-2 text-sm';
const blank=()=>({title:'',description:'',image_url:'',combo_price:'',items:[],starts_at:'',ends_at:'',is_active:false});
const localDate=value=>{
  if(!value)return '';
  const date=new Date(value);
  if(!Number.isFinite(date.getTime()))return '';
  const offset=date.getTimezoneOffset()*60000;
  return new Date(date.getTime()-offset).toISOString().slice(0,16);
};
const iso=value=>value?new Date(value).toISOString():null;
const price=p=>{
  const d=Number(p.discount_percent??p.discount_pct??p.discperc??p.discount??0);
  const mrp=Number(p.mrp||0),sale=Number(p.sale_rate||0);
  return mrp>0&&d>0&&d<100&&(sale<=0||sale>=mrp)?Math.round(mrp*(1-d/100)):sale>0?sale:mrp;
};

export default function ComboOffersManager({currentUser,uploadImage}){
  const tenant=currentUser?.tenant_id,company=currentUser?.company_code;
  const [open,setOpen]=useState(false),[rows,setRows]=useState([]),[form,setForm]=useState(blank);
  const [editing,setEditing]=useState(null),[query,setQuery]=useState(''),[found,setFound]=useState([]);
  const [details,setDetails]=useState({}),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
  const [searchPage,setSearchPage]=useState(0),[searchMore,setSearchMore]=useState(false),[searchBusy,setSearchBusy]=useState(false);
  const [barcodes,setBarcodes]=useState(''),[bulkBusy,setBulkBusy]=useState(false);
  const load=async()=>{
    if(!tenant||!company)return;
    const {data,error}=await supabase.from('combo_offers').select('*').eq('tenant_id',tenant).eq('company_code',company).order('id',{ascending:false});
    if(error){setMessage('Could not load combos: '+error.message);return;}
    setRows(data||[]);
  };
  useEffect(()=>{setRows([]);setEditing(null);setForm(blank());if(open)void load();},[open,tenant,company]);
  useEffect(()=>{
    let active=true;
    const term=query.trim().replace(/[^\p{L}\p{N} -]/gu,'').slice(0,60);
    if(searchPage===0)setFound([]);
    setSearchMore(false);
    if(term.length<2||!tenant||!company){setSearchBusy(false);return;}
    setSearchBusy(true);
    const timer=setTimeout(async()=>{
      const cols='id,name,barcode,image_url,mrp,sale_rate,stock,discount_percent,discount_pct,discperc,discount';
      const q=supabase.from('products').select(cols).eq('tenant_id',tenant).eq('company_code',company).eq('is_active',true).not('is_deleted','is',true);
      try{
        const {data,error}=await (/^\d+$/.test(term)?q.or('name.ilike.%'+term+'%,barcode.eq.'+term):q.ilike('name','%'+term+'%'))
          .order('id').range(searchPage*25,searchPage*25+24);
        if(!active)return;
        if(error)throw error;
        setFound(prev=>searchPage===0?(data||[]):[...prev,...(data||[])]);
        setSearchMore((data||[]).length===25);
      }catch(error){if(active)setMessage('Product search failed: '+(error.message||'Please retry.'));}
      finally{if(active)setSearchBusy(false);}
    },300);
    return()=>{active=false;clearTimeout(timer);};
  },[query,searchPage,tenant,company]);
  const change=(key,value)=>setForm(prev=>({...prev,[key]:value}));
  const select=p=>{
    setDetails(prev=>({...prev,[p.id]:p}));
    setForm(prev=>{
      if(prev.items.some(x=>x.product_id===p.id)||prev.items.length>=20)return prev;
      return {...prev,items:[...prev.items,{product_id:p.id,quantity:1}]};
    });
  };
  const addBarcodes=async()=>{
    const codes=[...new Set(barcodes.split(/[\s,;]+/).filter(Boolean))];
    if(!tenant||!company||!codes.length||codes.length>20||codes.some(c=>!/^\d{6,18}$/.test(c))){
      setMessage('Enter up to 20 numeric barcodes, separated by commas or new lines.');return;
    }
    setBulkBusy(true);setMessage('');
    try{
      const cols='id,name,barcode,image_url,mrp,sale_rate,stock,discount_percent,discount_pct,discperc,discount';
      const {data,error}=await supabase.from('products').select(cols).eq('tenant_id',tenant).eq('company_code',company)
        .eq('is_active',true).not('is_deleted','is',true).in('barcode',codes);
      if(error)throw error;
      const matches=data||[];
      const grouped=new Map();
      for(const p of matches){const code=String(p.barcode);grouped.set(code,[...(grouped.get(code)||[]),p]);}
      const ambiguous=codes.filter(code=>(grouped.get(code)?.length||0)>1);
      const products=matches.filter(p=>grouped.get(String(p.barcode))?.length===1);
      setDetails(prev=>({...prev,...Object.fromEntries(products.map(p=>[p.id,p]))}));
      const existing=new Set(form.items.map(x=>x.product_id));
      const fresh=products.filter(p=>!existing.has(p.id));
      const space=Math.max(0,20-form.items.length);
      setForm(prev=>{
        const ids=new Set(prev.items.map(x=>x.product_id));
        const additions=products.filter(p=>{
          if(ids.has(p.id))return false;
          ids.add(p.id);return true;
        }).slice(0,Math.max(0,20-prev.items.length));
        return {...prev,items:[...prev.items,...additions.map(p=>({product_id:p.id,quantity:1}))]};
      });
      const missing=codes.filter(c=>!grouped.has(c));
      setMessage(`${Math.min(fresh.length,space)} product(s) added.`+
        (missing.length?' Not found: '+missing.join(', ')+'.':'')+
        (ambiguous.length?' Multiple matches, select by name: '+ambiguous.join(', ')+'.':'')+
        (fresh.length>space?' Combo limit is 20 products.':''));
      setBarcodes([...missing,...ambiguous].join('\n'));
    }catch(error){setMessage('Barcode lookup failed: '+(error.message||'Please retry.'));}
    finally{setBulkBusy(false);}
  };
  const edit=async row=>{
    setEditing(row.id);setForm({...row,combo_price:String(row.combo_price),starts_at:localDate(row.starts_at),ends_at:localDate(row.ends_at)});
    setMessage('');setQuery('');setFound([]);
    const {data}=await supabase.from('products').select('id,name,barcode,image_url,mrp,sale_rate,stock,discount_percent,discount_pct,discperc,discount')
      .eq('tenant_id',tenant).eq('company_code',company).in('id',row.items.map(x=>x.product_id));
    setDetails(Object.fromEntries((data||[]).map(p=>[p.id,p])));
  };
  const reset=()=>{setEditing(null);setForm(blank());setDetails({});setQuery('');setSearchPage(0);setFound([]);setBarcodes('');setMessage('');};
  const totals=form.items.reduce((sum,x)=>{
    const p=details[x.product_id],qty=Number(x.quantity||0);
    if(!p||!Number.isFinite(qty)||qty<1)return sum;
    return {mrp:sum.mrp+Math.round(Number(p.mrp||0)*100)*qty,
      sale:sum.sale+Math.round(price(p)*100)*qty};
  },{mrp:0,sale:0});
  const total=totals.sale/100;
  const comboCents=form.combo_price!==''&&Number.isFinite(Number(form.combo_price))
    ? Math.round(Number(form.combo_price)*100):null;
  const discountCents=comboCents===null?Math.max(0,totals.mrp-totals.sale):Math.max(0,totals.mrp-comboCents);
  const discountPercent=totals.mrp>0?100*discountCents/totals.mrp:0;
  const money=cents=>'₹'+(cents/100).toFixed(2);
  const save=async e=>{
    e.preventDefault();
    if(!tenant||!company||!form.title.trim()||form.items.length<2||!Number.isFinite(Number(form.combo_price))||Number(form.combo_price)<=0||
      form.items.some(x=>!Number.isInteger(Number(x.quantity))||Number(x.quantity)<1||Number(x.quantity)>999)){
      setMessage('Enter a title, price and at least two products with quantities from 1 to 999.');return;
    }
    if(form.image_url&&!/^https:\/\/[a-zA-Z0-9.-]+(\/[^\s]*)?$/.test(form.image_url)){setMessage('Use an HTTPS cover image URL.');return;}
    if(form.starts_at&&form.ends_at&&form.ends_at<=form.starts_at){setMessage('End time must be after start time.');return;}
    if(form.is_active&&total>0&&Number(form.combo_price)>=total){setMessage('Combo price must be below the current product total.');return;}
    setBusy(true);setMessage('');
    try{
      const payload={tenant_id:tenant,company_code:company,title:form.title.trim(),description:form.description.trim(),
        image_url:form.image_url.trim(),combo_price:Number(form.combo_price),items:form.items.map(x=>({product_id:x.product_id,quantity:Number(x.quantity)})),
        starts_at:iso(form.starts_at),ends_at:iso(form.ends_at),is_active:form.is_active};
      let q=editing?supabase.from('combo_offers').update(payload).eq('id',editing).eq('tenant_id',tenant).eq('company_code',company):supabase.from('combo_offers').insert(payload);
      const {error}=await q;if(error)throw error;
      reset();setMessage('Combo saved.');await load();
    }catch(error){setMessage('Could not save combo: '+(error.message||'Please retry.'));}
    finally{setBusy(false);}
  };
  const upload=async file=>{
    if(!file)return;
    if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>5*1024*1024){setMessage('Choose a PNG, JPEG or WebP under 5 MB.');return;}
    setBusy(true);
    try{const {url,error}=await uploadImage(file,'images',false);if(error||!url)throw error||Error();change('image_url',url);setMessage('Cover uploaded. Save the combo to keep it.');}
    catch{setMessage('Cover upload failed.');}finally{setBusy(false);}
  };
  return <section className="space-y-3 rounded-xl border bg-white p-4">
    <button type="button" className={button} onClick={()=>setOpen(v=>!v)}>{open?'Close':'Manage'} Combo Offers</button>
    {open&&<>
      <p className="text-sm">Fixed-price combos apply automatically when all required products are in the cart. Product photos come from the catalog. The cover is optional.</p>
      {message&&<p role="status" className="text-sm">{message}</p>}
      <div className="space-y-2">{rows.map(row=><div key={row.id} className="flex items-center gap-3 rounded border p-2">
        {row.image_url&&<img src={row.image_url} alt="" className="h-12 w-12 rounded object-contain"/>}
        <span className="flex-1 text-sm">{row.title} · ₹{row.combo_price} · {row.is_active?'Active':'Inactive'}</span>
        <button type="button" className={button} onClick={()=>void edit(row)}>Edit</button>
      </div>)}</div>
      <form onSubmit={save} className="space-y-3">
        <strong>{editing?'Edit combo':'Create combo'}</strong>
        <label className="block text-xs">Combo name<input className={field} required maxLength={100} value={form.title} onChange={e=>change('title',e.target.value)}/></label>
        <label className="block text-xs">Description<input className={field} maxLength={500} value={form.description} onChange={e=>change('description',e.target.value)}/></label>
        <label className="block text-xs">Combo cover URL<input className={field} value={form.image_url} maxLength={1024} onChange={e=>change('image_url',e.target.value)}/></label>
        <input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} aria-label="Upload combo cover" onChange={e=>void upload(e.target.files?.[0])}/>
        {form.image_url.startsWith('https://')&&<img src={form.image_url} alt="Combo cover preview" className="h-24 w-32 object-contain"/>}
        <label className="block text-xs">Find product by name or barcode<input className={field} value={query} onChange={e=>{setQuery(e.target.value);setSearchPage(0);setFound([]);}}/></label>
        <div className="max-h-64 space-y-1 overflow-y-auto">
          {found.map(p=>{const added=form.items.some(x=>x.product_id===p.id);return <button key={p.id} type="button"
            className={button+' block w-full text-left'} disabled={added||form.items.length>=20} onClick={()=>select(p)}>
            {added?'Added':'Add'} · {p.name} · {p.barcode}</button>;})}
          {searchMore&&<button type="button" className={button} disabled={searchBusy} onClick={()=>setSearchPage(p=>p+1)}>Load more results</button>}
          {searchBusy&&<p className="text-xs">Searching…</p>}
        </div>
        <label className="block text-xs">Add multiple barcodes<textarea className={field} rows={3} value={barcodes}
          placeholder="Paste barcodes separated by commas or new lines" onChange={e=>setBarcodes(e.target.value)}/></label>
        <button type="button" className={button} disabled={bulkBusy||form.items.length>=20} onClick={()=>void addBarcodes()}>Add barcodes</button>
        <p className="text-sm font-bold">Selected products · {form.items.length} / 20</p>
        {form.items.map((x,i)=><div key={x.product_id} className="flex items-center gap-2 rounded border p-2">
          {details[x.product_id]?.image_url&&<img src={details[x.product_id].image_url} alt="" className="h-10 w-10 object-contain"/>}
          <span className="flex-1 text-sm">{details[x.product_id]?.name||'#'+x.product_id}</span>
          <input aria-label="Product quantity" type="number" min="1" max="999" className="w-20 rounded border p-1" value={x.quantity} onChange={e=>change('items',form.items.map((v,j)=>i===j?{...v,quantity:e.target.value}:v))}/>
          <button type="button" className={button} onClick={()=>change('items',form.items.filter((_,j)=>i!==j))}>Remove</button>
        </div>)}
        <div className="space-y-1 rounded-lg border bg-slate-50 p-3 text-sm" aria-live="polite">
          <p>Total MRP · {money(totals.mrp)}</p>
          <p>Current sale rate total · {money(totals.sale)}</p>
          <p className="font-bold">Discount from MRP · {money(discountCents)} ({discountPercent.toFixed(2)}%)</p>
          {comboCents!==null&&<p>Extra saving on sale rate · {money(Math.max(0,totals.sale-comboCents))}</p>}
        </div>
        <label className="block text-xs">Combo sale rate<input type="number" min="0.01" step="0.01" required className={field} value={form.combo_price} onChange={e=>change('combo_price',e.target.value)}/></label>
        {['starts_at','ends_at'].map(k=><label key={k} className="block text-xs">{k==='starts_at'?'Starts at':'Ends at'}<input type="datetime-local" className={field} value={form[k]} onChange={e=>change(k,e.target.value)}/></label>)}
        <label className="flex gap-2 text-sm"><input type="checkbox" checked={form.is_active} onChange={e=>change('is_active',e.target.checked)}/>Active</label>
        <button type="submit" className={button} disabled={busy}>Save combo</button> <button type="button" className={button} onClick={reset}>New / reset</button>
      </form>
    </>}
  </section>;
}
