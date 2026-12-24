import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyVoucher,storedVoucherResult,voucherDay,voucherLine,voucherPayload} from './walletVoucher.js';

test('voucher uses IST, paise precision and a supported payment method',()=>{
  assert.equal(voucherDay(new Date('2025-05-10T19:00:00Z')),'2025-05-11');
  const row=voucherLine({id:42,name:'Fixture'},'12.1',' note ');
  assert.deepEqual(row,{user_id:'42',amount:'12.10',remarks:'note',name:'Fixture'});
  const draft={...emptyVoucher(),account:'Bank',lines:[row]};
  assert.deepEqual(voucherPayload(draft).lines,[{user_id:'42',amount:'12.10',remarks:'note'}]);
  assert.throws(()=>voucherPayload({...draft,type:'Contra'}));
  assert.throws(()=>voucherPayload({...draft,date:'2099-12-31'}));
  for(const value of ['0','-10','0.001','10e3','Infinity']) assert.throws(()=>voucherLine({id:42},value,''));
});
test('only confirmed matching vouchers can become printable receipts',()=>{
  const good={status:'saved',receipt:{request_id:'request-a',number:'WV-1',lines:[{amount:'40.00'}],total:40}};
  assert.equal(storedVoucherResult(good,'request-a'),good);
  assert.throws(()=>storedVoucherResult(good,'request-b'));
  assert.throws(()=>storedVoucherResult({status:'saved'},'request-a'));
  assert.equal(storedVoucherResult({status:'closed'},'request-a').status,'closed');
});
