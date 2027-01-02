import React,{useEffect,useMemo,useRef,useState} from 'react';
import { supabase } from '../../../supabase';
import { isLocalPosReadOnlyMode,isLocalPosTestMode } from '../../../utils/localPosTestMode';
import { canManageCounterUnits } from './counterUnitMaster.js';
import { createPosRateMappingRepository } from './posRateMappingRepository.js';
import CounterDialog from './CounterDialog.jsx';
import { ProductLookup } from './CounterPromotionMaster.jsx';
import './counterPromotionMaster.css';

const text=value=>String(value??'').trim();
const blank=()=>Array.from({length:5},()=>({qty:'',rate:'',discount:''}));

export default function CounterRateMappingMaster({currentUser,products=[],setActiveTab}) {
  const enabled=!isLocalPosReadOnlyMode&&!isLocalPosTestMode&&canManageCounterUnits(currentUser);
  const repo=useMemo(()=>enabled?createPosRateMappingRepository(supabase,currentUser):null,[enabled,currentUser]);
  const [saved,setSaved]=useState([]),[ready,setReady]=useState(false),[filter,setFilter]=useState('');
  const [selected,setSelected]=useState(null),[form,setForm]=useState(null),[item,setItem]=useState(null);
  const [tiers,setTiers]=useState(blank),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const lock=useRef(false);
  useEffect(()=>{
    if (!repo) return undefined;
    let live=true;
    setReady(false);setSaved([]);setError('');
    repo.list().then(rows=>{if(live){setSaved(rows);setReady(true);}},failure=>{
      if(live)setError(['42P01','PGRST205'].includes(failure?.code)?'Rate Mapping backend is not installed.':'Could not load saved rate mappings.');
    });
    return ()=>{live=false;};
  },[repo]);
  const catalog=products.filter(row=>Boolean(currentUser?.company_code)&&row.company_code===currentUser.company_code&&
    String(row.tenant_id)===String(currentUser.tenant_id));
  const byId=new Map(catalog.map(row=>[String(row.id),row]));
  const choices=catalog.filter(row=>row.is_active!==false&&!row.is_deleted);
  const visible=saved.filter(row=>{
    const product=byId.get(String(row.product_id));
    return !filter.trim() || text(product?.name||product?.itname).toLowerCase().includes(filter.trim().toLowerCase());
  });
  const chosen=visible.find(row=>row.id===selected);
  const label=row=>{
    const product=byId.get(String(row.product_id));
    return text(product?.name||product?.itname)||'Item unavailable';
  };
  const edit=mode=>{
    if(mode!=='new'&&!chosen)return;
    setError('');setForm(mode);
    const product=mode==='new'?null:byId.get(String(chosen.product_id));
    setItem(product||null);
    const source=mode==='new'?[]:chosen.tiers;
    setTiers(blank().map((empty,i)=>source[i]?{qty:text(source[i].qty),rate:text(source[i].rate),discount:text(source[i].discount)}:empty));
  };
  const close=()=>{if(!lock.current){setForm(null);setError('');}};
  const submit=async event=>{
    event.preventDefault();if(!repo||!ready||lock.current)return;
    lock.current=true;setBusy(true);setError('');
    try {
      const row=form==='delete'?await repo.deactivate(chosen):await repo.save(item,tiers,form==='edit'?chosen:null);
      setSaved(current=>[...current.filter(record=>record.id!==row.id),...(row.is_active?[row]:[])]);
      setSelected(row.is_active?row.id:null);if(form==='new')setFilter('');setForm(null);
    } catch(failure) {setError(failure?.message||'Rate mapping not saved.');}
    finally{lock.current=false;setBusy(false);}
  };
  return <section className="counter-promo" aria-label="Item Rate Mapping">
    <header><h2>Item Rate Mapping</h2><label>Name <input value={filter} onChange={event=>setFilter(event.target.value)} /></label></header>
    <p role="status">{!repo?'Store administrator access required.':error&&!form?error:ready?'Saved rate tiers do not change billing rates.':'Loading saved rate mappings…'}</p>
    <div className="counter-promo-table"><table aria-label="Item Rate Mapping list">
      <thead><tr><th scope="col">Item Name</th></tr></thead>
      <tbody>{visible.map(row=><tr key={row.id}><td><button type="button" aria-pressed={chosen?.id===row.id} onClick={()=>setSelected(row.id)}>{label(row)}</button></td></tr>)}</tbody>
    </table></div>
    <div className="counter-promo-table"><h3>Details</h3><table aria-label="Saved item rate tiers">
      <thead><tr>{['Item Name','Qty','Rate','Dis.%'].map(value=><th key={value} scope="col">{value}</th>)}</tr></thead>
      <tbody>{chosen?.tiers.map(tier=><tr key={tier.qty}><td>{label(chosen)}</td><td>{tier.qty}</td><td>{tier.rate}</td><td>{tier.discount}</td></tr>)}</tbody>
    </table></div>
    <footer><button type="button" disabled={!ready} onClick={()=>edit('new')}>New</button>
      <button type="button" disabled={!chosen||label(chosen)==='Item unavailable'} onClick={()=>edit('edit')}>Edit</button>
      <button type="button" disabled={!chosen} onClick={()=>edit('delete')}>Delete</button>
      <button type="button" onClick={()=>setActiveTab('Dashboard')}>Exit</button></footer>
    {form && <CounterDialog title={form==='delete'?'Deactivate rate mapping':'Item Rate Mapping'} closeLabel="Cancel" wide onClose={close}>
      <form onSubmit={submit} className="counter-promo-form">
        {form==='delete'?<p>Deactivate the saved mapping for {label(chosen)}? Catalog rates are unchanged.</p>:<>
          {form==='new'?<ProductLookup label="Item" catalog={choices} value={item} onSelect={setItem}/>
            :<div>Item: {label(chosen)}</div>}
          <table className="counter-promo-rate-tiers" aria-label="Rate tiers"><thead><tr><th scope="col">Qty</th><th scope="col">Rate</th><th scope="col">Discount %</th></tr></thead>
            <tbody>{tiers.map((tier,index)=><tr key={index}>{['qty','rate','discount'].map(field=><td key={field}>
              <input inputMode="decimal" aria-label={`${field} row ${index+1}`} value={tier[field]} disabled={busy}
                onChange={event=>setTiers(current=>current.map((row,i)=>i===index?{...row,[field]:event.target.value}:row))} />
            </td>)}</tr>)}</tbody>
          </table>
        </>}
        {error && <p role="alert">{error}</p>}
        <div className="counter-promo-form-actions"><button type="submit" disabled={busy}>{form==='delete'?'Deactivate':'Save'}</button>
        <button type="button" onClick={close} disabled={busy}>Cancel</button></div>
      </form>
    </CounterDialog>}
  </section>;
}
