import test from 'node:test';
import assert from 'node:assert/strict';
import {matchesSavedBillFilters,readFilteredSavedBillPage} from './savedBillFilters.js';
const bill={id:15,order_number:'TS-00015',customer_name:'Store Customer',customer_mobile:'09000',tenders:{cash:'20',upi:70,card:0}};
test('Party, Cash and Bank use only the selected saved tender and customer snapshots',()=>{
 assert.equal(matchesSavedBillFilters(bill,{party:'customer',cash:'yes',bank:'upi'}),true);
 assert.equal(matchesSavedBillFilters(bill,{party:'customer',bank:'card'}),false);
 assert.equal(matchesSavedBillFilters(bill,{cash:'no'}),false);
 assert.equal(matchesSavedBillFilters({tenders:{cash:0,upi:0,card:0}},{party:'Walk-in',cash:'no',bank:'none'}),true);
 assert.equal(matchesSavedBillFilters({tenders:{wallet:70}},{bank:'any'}),false);
 assert.equal(matchesSavedBillFilters({tenders:null},{cash:'no'}),false);
});
test('Bill number and mobile/name criteria combine without misclassifying wallet',()=>{
 assert.equal(matchesSavedBillFilters(bill,{number:'00015',search:'09000',bank:'any'}),true);
 assert.equal(matchesSavedBillFilters(bill,{number:'00015',search:'Different'}),false);
 assert.equal(matchesSavedBillFilters(bill,{number:'00016',search:'09000'}),false);
});
test('Filter keeps progress through pages with no hits and finds a later matching bill',async()=>{
 const cursors=[];
 const fetchPage=async args=>{
  cursors.push(args.before);
  const id=args.before==null?9:args.before-1;
  return {bills:[{id,order_number:'TS-'+id,tenders:{cash:id===5?20:0}}],hasMore:id>1};
 };
 const first=await readFilteredSavedBillPage(fetchPage,{cash:'yes'});
 assert.deepEqual(first,{bills:[],cursor:6,hasMore:true});
 const next=await readFilteredSavedBillPage(fetchPage,{cash:'yes'},{before:first.cursor});
 assert.equal(next.bills[0].id,5);
 assert.deepEqual(cursors,[null,9,8,7,6,5,4,3]);
});
test('A cancelled refresh cannot publish stale results',async()=>{
 let active=true;
 const page=await readFilteredSavedBillPage(async()=>{active=false;return {bills:[bill],hasMore:true};},{bank:'upi'},{isCurrent:()=>active});
 assert.deepEqual(page,{bills:[],cursor:null,hasMore:false});
});
