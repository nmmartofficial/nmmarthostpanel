import React, {useEffect,useMemo,useState} from 'react';
import {supabase} from '../../../supabase';
import {createPosNamedMasterRepository} from './posNamedMasterRepository.js';
import { dbSync } from '../../../dbSync';
import { DB_SCHEMA } from '../../../dbSchema';
import { isLocalPosReadOnlyMode, isLocalPosTestMode } from '../../../utils/localPosTestMode';
import CounterNameMaster from './CounterNameMaster.jsx';
import { canManageCounterUnits, counterUnitName, currentCounterUnit, hasLinkedCounterUnit } from './counterUnitMaster.js';

const settings={
  size:{title:'Item Size Master',column:'Item Size Name',recordLabel:'Size'},
  branch:{title:'Branch Master',column:'Branch Name',recordLabel:'Branch'},
  customer_type:{title:'Customer Type Master',column:'Name',recordLabel:'Customer Type'},
  counter:{title:'Counter Master',column:'Counter',recordLabel:'Counter',secondColumn:'Printer To',printerMetadata:true,print:true}
};

function CounterNamedMaster({currentUser,kind,setActiveTab}) {
  const writable=!isLocalPosTestMode && !isLocalPosReadOnlyMode && canManageCounterUnits(currentUser);
  const repository=useMemo(()=>writable?createPosNamedMasterRepository(supabase,currentUser,kind):null,[writable,currentUser,kind]);
  const [state,setState]=useState({ready:false,rows:[],error:''});
  useEffect(()=>{
    let mounted=true;
    if (!repository) return undefined;
    setState({ready:false,rows:[],error:''});
    repository.list().then(
      rows=>{if(mounted)setState({ready:true,rows,error:''});},
      failure=>{if(mounted)setState({ready:false,rows:[],error:['42P01','PGRST205'].includes(failure?.code)
        ? 'This master backend is not installed for this store.'
        : 'Could not load the store master. Reopen the window to retry.'});}
    );
    return ()=>{mounted=false;};
  },[repository]);
  const updateList=row=>{
    setState(current=>({...current,rows:[...current.rows.filter(old=>old.id!==row.id),row].sort((a,b)=>a.name.localeCompare(b.name))}));
    return row;
  };
  const unavailable=repository ? state.ready ? undefined : state.error || 'Loading store records…'
    : 'Only a signed-in store administrator can use this master.';
  return <CounterNameMaster {...settings[kind]} rows={state.rows} canManage={writable&&state.ready}
    unavailable={unavailable} onClose={()=>setActiveTab('Dashboard')}
    onSave={async (...args)=>updateList(await repository.save(...args))}
    onDelete={async row=>updateList(await repository.deactivate(row))} />;
}

export function CounterSizeMaster(props) { return <CounterNamedMaster {...props} kind="size" />; }

export function CounterUnitMaster({units=[],setUnits,currentUser,setActiveTab,dataReady,loading}) {
  const writable=!isLocalPosTestMode && !isLocalPosReadOnlyMode && canManageCounterUnits(currentUser);
  const owned = row => String(row?.tenant_id)===String(currentUser?.tenant_id) &&
    String(row?.company_code)===String(currentUser?.company_code);
  const confirmSaved = row => {
    if (!row?.id || !owned(row)) throw new Error('The store unit update could not be confirmed.');
    setUnits(current=>[...(current||[]).filter(item=>String(item.id)!==String(row.id)),row]);
    return row;
  };
  const unitTable=DB_SCHEMA.UNITS.table;
  const existing=async()=> (await dbSync.fetch(unitTable,{includeDeleted:true,throwOnError:true})).filter(owned);
  const rejectLinked=async row=>{
    const productUnits=await dbSync.fetch(DB_SCHEMA.PRODUCTS.table,{includeDeleted:true,throwOnError:true,
      select:'id,unit_name,unitcode,tenant_id,company_code'});
    if (hasLinkedCounterUnit(row,productUnits.filter(owned))) {
      throw new Error('This unit is linked to existing items. Change their unit first; no item or bill was changed.');
    }
  };
  const save=async(value,snapshot)=>{
    if (!writable) throw new Error('Admin access is required.');
    const records=await existing();
    const current=snapshot?currentCounterUnit(records,snapshot):null;
    const name=counterUnitName(value,records,current);
    if (current) {
      if (name===current.name) return current;
      await rejectLinked(current);
      return confirmSaved(await dbSync.update(unitTable,current.id,{name},{expectedUpdatedAt:current.updated_at ?? null}));
    }
    return confirmSaved(await dbSync.insert(unitTable,{name,symbol:name.toLowerCase(),short_name:name,is_active:true,is_deleted:false}));
  };
  const hide=async snapshot=>{
    if (!writable) throw new Error('Admin access is required.');
    const current=currentCounterUnit(await existing(),snapshot);
    await rejectLinked(current);
    return confirmSaved(await dbSync.update(unitTable,current.id,{is_active:false},{expectedUpdatedAt:current.updated_at ?? null}));
  };
  return <CounterNameMaster title="Unit Master" column="Unit Name"
    rows={units.filter(owned).sort((a,b)=>String(a.name).localeCompare(String(b.name),'en-IN'))}
    unavailable={!dataReady ? loading ? 'Loading store units…' : 'Store units are unavailable. Reopen this window after refreshing Admin Panel.' : undefined}
    canManage={writable&&dataReady} onClose={()=>setActiveTab('Dashboard')} onSave={save} onDelete={hide} />;
}

export function CounterRegisterMaster(props) { return <CounterNamedMaster {...props} kind="counter" />; }
export function CounterBranchMaster(props) { return <CounterNamedMaster {...props} kind="branch" />; }
export function CounterCustomerTypeMaster(props) { return <CounterNamedMaster {...props} kind="customer_type" />; }
