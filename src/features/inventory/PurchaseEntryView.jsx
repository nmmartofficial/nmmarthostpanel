import React from 'react';
import PurchaseEntryView from '../../pages/Inventory/PurchaseEntryView';
import CounterPurchaseWorkspace from '../../pages/Inventory/CounterPurchaseWorkspace';

export default function PurchaseEntryRoute(props) {
  return props.inCounterWorkspace ? <CounterPurchaseWorkspace {...props} /> : <PurchaseEntryView {...props} />;
}
