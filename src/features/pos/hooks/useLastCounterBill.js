import { useEffect, useState } from 'react';
import { supabase } from '../../../supabase';

// Orders changes arrive from the workspace's existing tenant-scoped realtime
// watcher. Polling/focus refetch keeps the ticker useful after a reconnect.
export function useLastCounterBill(user, orders, lastSavedOrderId, enabled = true) {
  const tenant = user?.tenant_id;
  const company = user?.company_code;
  const key = JSON.stringify([tenant,company,user?.id]);
  const [value,setValue] = useState(null);
  useEffect(() => {
    if (!tenant || !company || !enabled) return;
    let disposed = false, request = 0;
    const load = async () => {
      const fresh = ++request;
      try {
        const { data,error } = await supabase.rpc('pos_last_counter_bill',{
          p_tenant_id:tenant,p_company_code:company
        });
        if (error) throw error;
        if (data && (!data.order_number || !Number.isFinite(Number(data.amount)))) {
          throw new Error('Invalid last bill response.');
        }
        if (!disposed && fresh === request) setValue({key,bill:data});
      } catch {
        if (!disposed && fresh === request) setValue(previous => ({key,
          bill:previous?.key===key ? previous.bill : null,error:true}));
      }
    };
    void load();
    const refetch = () => { if (document.visibilityState === 'visible') void load(); };
    const id = window.setInterval(refetch,20000);
    window.addEventListener('online',refetch);
    document.addEventListener('visibilitychange',refetch);
    return () => {
      disposed = true;
      clearInterval(id);
      window.removeEventListener('online',refetch);
      document.removeEventListener('visibilitychange',refetch);
    };
  },[tenant,company,key,orders,lastSavedOrderId,enabled]);
  return value?.key===key ? value : null;
}
