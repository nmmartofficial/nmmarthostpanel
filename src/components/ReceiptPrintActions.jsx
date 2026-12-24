import React, { Suspense, lazy, useState } from 'react';
import { Printer, RefreshCw } from 'lucide-react';
import { canUseRetsolDirect } from '../utils/pos/receiptPrintPolicy.js';

const DirectThermalPrintButton = lazy(() => import('./DirectThermalPrintButton'));

export default function ReceiptPrintActions({currentUser, counter, invoice, appConfig, disabled=false,
  browserBusy=false, onBrowserPrint, buttonClass, browserButtonClass=buttonClass}) {
  const direct = counter && canUseRetsolDirect(currentUser);
  const [directBusy,setDirectBusy] = useState(false);
  return <>
    {direct && <Suspense fallback={null}>
      <DirectThermalPrintButton invoice={invoice} appConfig={appConfig} buttonClass={buttonClass}
        disabled={disabled || browserBusy} onBusyChange={setDirectBusy} />
    </Suspense>}
    <button type="button" className={browserButtonClass}
      disabled={disabled || (counter && !invoice) || browserBusy || directBusy} onClick={onBrowserPrint}>
      {browserBusy ? <RefreshCw className="animate-spin" size={15} /> : <Printer size={15} />}
      {direct ? 'Browser print (fallback)' : 'Browser print'}
    </button>
  </>;
}
