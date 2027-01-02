const text = value => String(value ?? '').trim().toLowerCase();
const contains = (value,key) => text(value).includes(text(key));
const amount=(value)=>{
  if ((typeof value!=='number' && typeof value!=='string') || String(value).trim()==='')return null;
  const number=Number(value);
  return Number.isFinite(number)&&number>=0 ? number : null;
};

export function matchesSavedBillFilters(row,query) {
  const {number,search,party,cash,bank}=query;
  if(text(number)&&!contains(row.order_number,number))return false;
  if(text(number)&&text(search)&&!contains(row.customer_name,search)&&!contains(row.customer_mobile,search))return false;
  if(text(party)&&!contains(text(row.customer_name)||'walk-in',party))return false;
  const cashAmount=amount(row.tenders?.cash), upi=amount(row.tenders?.upi), card=amount(row.tenders?.card);
  if(cash==='yes'&&!(cashAmount>0)||cash==='no'&&cashAmount!==0)return false;
  if(bank==='upi'&&!(upi>0)||bank==='card'&&!(card>0)||bank==='any'&&!(upi>0||card>0))return false;
  if(bank==='none'&&(upi!==0||card!==0))return false;
  return true;
}

// Cursor tracks scanned bills, not filtered hits, so even a page with no hits can continue.
export async function readFilteredSavedBillPage(fetchPage,query,{before=null,isCurrent=()=>true}={}) {
  const filtersActive=Boolean(text(query.number)||text(query.party)||query.cash||query.bank);
  let cursor=before;
  let hasMore=false;
  const bills=[];
  for(let i=0;i<(filtersActive?4:1)&&isCurrent();i+=1){
    const page=await fetchPage({...query,search:query.number?.trim()||query.search?.trim()||'',before:cursor});
    if(!isCurrent())return {bills:[],cursor:null,hasMore:false};
    bills.push(...page.bills.filter(row=>matchesSavedBillFilters(row,query)));
    const next=page.bills.at(-1)?.id;
    hasMore=Boolean(page.hasMore&&next!=null&&String(next)!==String(cursor));
    if(next!=null)cursor=next;
    if(!hasMore||bills.length>=50)break;
  }
  return {bills,cursor,hasMore};
}
