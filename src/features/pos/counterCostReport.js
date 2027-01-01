import {toPaise,ledgerWindow} from './counterSalesLedger.js';

export const canViewCosts=user=>['admin','super_admin'].includes(String(user?.role||'').toLowerCase())
  && user?.tenant_id!=null && Boolean(user?.company_code);

export function summarizeCosts(lines) {
  const groups=new Map();
  for(const line of lines) {
    const key=String(line.product_id);
    const row=groups.get(key)||{id:key,name:line.product_name||key,quantity:0,revenue:0,cost:0,unverified:0};
    const qty=Number(line.quantity), total=toPaise(line.total), gst=toPaise(line.gst_amount),
      cess=toPaise(line.cess_amount), unit=Number(line.recorded_purchase_rate);
    if(line.quantity==null || !Number.isFinite(qty) || qty<=0) {row.unverified++;groups.set(key,row);continue;}
    row.quantity+=qty;
    if(!line.cost_basis_verified || !Number.isFinite(unit) || unit<=0 || total==null || gst==null ||
      cess==null || total<gst+cess) row.unverified++;
    else {
      row.revenue+=total-gst-cess;
      row.cost+=Math.round(unit*qty*100);
    }
    groups.set(key,row);
  }
  return [...groups.values()].map(r=>({...r,profit:r.unverified?null:r.revenue-r.cost,
    margin:r.unverified||!r.revenue?null:(r.revenue-r.cost)*100/r.revenue}));
}

export async function loadCostReport(db,user,from,to) {
  if(!canViewCosts(user)||!ledgerWindow(from,to)) throw new Error('Access or dates invalid');
  const rows=[];let before=null;
  for(;;) {
    const {data,error}=await db.rpc('pos_counter_cost_report',{p_tenant_id:user.tenant_id,
      p_company_code:user.company_code,p_from:from,p_to:to,p_before:before});
    if(error||!Array.isArray(data)||data.length>101) throw new Error('Cost report unavailable');
    const page=data.slice(0,100);rows.push(...page);
    if(data.length<=100) return summarizeCosts(rows);
    const next=page.at(-1)?.line_id;
    if(!/^[1-9]\d*$/.test(String(next)) || (before!=null && BigInt(next)>=BigInt(before)))
      throw new Error('Invalid cost report cursor');
    before=next;
  }
}
