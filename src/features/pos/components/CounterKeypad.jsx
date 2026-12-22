import React, { useState } from 'react';
import { editCounterQuantity, readCounterQuantity, TOUCH_WEIGHTS } from '../counterKeypad';

export default function CounterKeypad({ cart, selectedCartId, setSelectedCartId, updateQty, applyLastQty }) {
  const [draft,setDraft] = useState(null);
  const current = draft?.id === selectedCartId ? draft.text : '';
  const pick = direction => {
    if (!cart.length) return;
    const i = cart.findIndex(item => item.id === selectedCartId);
    const target = cart[Math.max(0, Math.min(cart.length-1,i < 0 ? 0 : i+direction))];
    setDraft(null);
    setSelectedCartId(target.id);
    document.getElementById('pos-cart-row-'+target.id)?.scrollIntoView({block:'nearest'});
  };
  const commit = raw => {
    const value = readCounterQuantity(raw);
    if (selectedCartId != null && value !== null && updateQty(selectedCartId,value) !== false) setDraft(null);
  };
  const keyClass = 'min-h-10 min-w-7 flex-1 rounded border border-blue-200 bg-white px-1 text-xs font-black text-blue-950 hover:bg-blue-100 disabled:opacity-35';
  return <div aria-label="Touch quantity keypad" className="flex shrink-0 flex-wrap items-center gap-1 border-t border-blue-200 bg-blue-50 px-1.5 py-1.5">
    <button type="button" disabled={selectedCartId == null} onClick={applyLastQty} className={keyClass+' whitespace-nowrap !bg-emerald-100 !text-emerald-900'}>Last Qty · F2</button>
    <output aria-label="Quantity entry" className="w-[4.25rem] shrink-0 rounded border border-blue-200 bg-white px-1 py-2 text-center text-xs font-black tabular-nums">{current || 'Qty'}</output>
    {TOUCH_WEIGHTS.map(key => <button key={key} type="button" disabled={selectedCartId == null} className={keyClass+' !bg-blue-100'} onClick={() => commit(key)}>{key}</button>)}
    {['.','0','1','2','3','4','5','6','7','8','9','<-'].map(key => <button key={key} type="button" disabled={selectedCartId == null} className={keyClass} onClick={() => setDraft({id:selectedCartId,text:editCounterQuantity(current,key)})}>{key}</button>)}
    <button type="button" disabled={!readCounterQuantity(current) || selectedCartId == null} className={keyClass+' !bg-blue-800 !text-white'} onClick={() => commit(current)}>OK</button>
    <button type="button" disabled={!cart.length} className={keyClass} onClick={() => pick(-1)}>Up</button>
    <button type="button" disabled={!cart.length} className={keyClass} onClick={() => pick(1)}>Dw</button>
  </div>;
}
