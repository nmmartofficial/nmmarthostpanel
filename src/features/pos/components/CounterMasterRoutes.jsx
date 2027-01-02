import React from 'react';
import { dbSync } from '../../../dbSync';
import { DB_SCHEMA } from '../../../dbSchema';
import { isLocalPosReadOnlyMode, isLocalPosTestMode } from '../../../utils/localPosTestMode';
import CounterNameMaster from './CounterNameMaster.jsx';
import { canManageCounterUnits, counterUnitName, currentCounterUnit, hasLinkedCounterUnit } from './counterUnitMaster.js';

export function CounterSizeMaster({setActiveTab}) {
  return <CounterNameMaster title="Item Size Master" column="Item Size Name"
    unavailable="Size storage is not connected. No sizes have been copied from Retail POS."
    onClose={()=>setActiveTab('Dashboard')} />;
}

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

export function CounterRegisterMaster({setActiveTab}) {
  return <CounterNameMaster title="Counter Master" column="Counter" secondColumn="Printer To" print
    unavailable="Counter records and printer routing are not connected. The default printer has not been changed."
    onClose={()=>setActiveTab('Dashboard')} />;
}

export function CounterBranchMaster({setActiveTab}) {
  return <CounterNameMaster title="Branch Master" column="Branch Name" hideDelete
    unavailable="Branch records are not connected. Company Management is separate."
    onClose={()=>setActiveTab('Dashboard')} />;
}

export function CounterCustomerTypeMaster({setActiveTab}) {
  return <CounterNameMaster title="Customer Type Master" column="Name"
    unavailable="Customer type records are not connected. Existing customer accounts are unchanged."
    onClose={()=>setActiveTab('Dashboard')} />;
}
