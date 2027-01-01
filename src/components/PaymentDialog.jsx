import { billingMessage } from '../utils/pos/calculations';
import React, { memo, useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, RefreshCw } from 'lucide-react';
import { cn } from '../utils/helpers';
import { usePOS } from '../context';
import { supabase } from '../supabase';
import { getPaymentMethod } from '../utils/pos';

const PaymentDialog = memo(({ db = supabase }) => {
  const {
    showPaymentModal,
    setShowPaymentModal,
    finalTotal,
    subTotal,
    totalGst,
    flatDiscountVal,
    cashInputRef,
    currentUser, selectedUser, returnCredit, setReturnCredit,
    paymentAmounts,
    setPaymentAmounts,
    paymentReferences,setPaymentReferences,
    setPaymentError,
    paymentError,
    billingError, taxError, paymentValidationError,
    isTouchMode,
    openKeypad,
    changeReturn,
    handleCompletePayment,
    isProcessing,
    paidTotal,
    isPaymentValid,
    checkoutStep
  } = usePOS();

  const [codeInput,setCodeInput]=useState(''),[creditStatus,setCreditStatus]=useState(''),[checking,setChecking]=useState(false);
  const quote=useRef(0);
  const [accountQuote,setAccountQuote]=useState(null);
  const [walletQuote,setWalletQuote]=useState(null),[walletStatus,setWalletStatus]=useState('');
  const walletRequest=useRef(0);
  useEffect(()=>{
    ++walletRequest.current;setWalletQuote(null);setWalletStatus('');
    return ()=>{++walletRequest.current;};
  },[selectedUser?.id,currentUser?.tenant_id,currentUser?.company_code]);
  const checkWallet=async()=>{
    const seq=++walletRequest.current;
    setWalletQuote(null);setWalletStatus('Checking wallet…');
    try {
      const {data,error}=await db.rpc('pos_wallet_quote',{p_tenant_id:currentUser.tenant_id,
        p_company_code:currentUser.company_code,p_customer_id:selectedUser.id});
      if(seq!==walletRequest.current)return;
      if(error||data==null||!Number.isFinite(Number(data))||Number(data)<0)throw new Error();
      setWalletQuote(Number(data));setWalletStatus('');
    } catch {if(seq===walletRequest.current)setWalletStatus('Wallet balance could not be verified.');}
  };
  const [accountStatus,setAccountStatus]=useState('');
  const [partialMode,setPartialMode]=useState(false);
  const previousCustomer=useRef(selectedUser?.id);
  useEffect(()=>{
    let cancelled=false;
    setAccountQuote(null);setAccountStatus('');
    if(!showPaymentModal || !selectedUser?.id || !currentUser?.tenant_id || !currentUser?.company_code)return;
    db.rpc('pos_credit_quote',{p_tenant_id:currentUser.tenant_id,p_company_code:currentUser.company_code,p_customer_id:selectedUser.id})
      .then(({data,error})=>{
        if(cancelled)return;
        if(error){setAccountStatus('Customer credit is unavailable.');return;}
        if(!data){setAccountStatus('No credit limit set for this customer.');return;}
        setAccountQuote(data);
      }).catch(()=>{if(!cancelled)setAccountStatus('Customer credit is unavailable.');});
    return ()=>{cancelled=true;};
  },[db,showPaymentModal,selectedUser?.id,currentUser?.tenant_id,currentUser?.company_code]);
  useEffect(()=>{
    if(String(previousCustomer.current??'')!==String(selectedUser?.id??'')){
      previousCustomer.current=selectedUser?.id;
      setPartialMode(false);
      setPaymentAmounts(current=>Number(current.Credit||0)>0?{Cash:0,UPI:0,Card:0}:current);
    }
  },[selectedUser?.id,setPaymentAmounts]);
  const creditForCustomer=returnCredit && String(returnCredit.customer)===String(selectedUser?.id) ? returnCredit : null;
  const clearCredit=()=>{
    quote.current++;setChecking(false);setReturnCredit(null);
    setPartialMode(false);
    setPaymentAmounts(current=>({...current,ReturnCredit:0,Credit:0}));
  };
  const lookupCredit=async()=>{
    const code=codeInput.trim();
    if(!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(code)||!selectedUser?.id){
      setCreditStatus('Select the customer and enter the full store credit code.');return;
    }
    const seq=++quote.current;
    const customer=selectedUser.id;
    setChecking(true);setCreditStatus('');
    try {
      const {data,error}=await db.rpc('pos_return_credit_balance',{
        p_tenant_id:currentUser.tenant_id,p_company_code:currentUser.company_code,p_customer_id:customer,p_code:code
      });
      if(seq!==quote.current)return;
      if(error || !Number.isFinite(Number(data)) || Number(data)<=0)throw new Error('Credit unavailable.');
      setReturnCredit({code,customer,balance:Number(data)});
      setCreditStatus('Code verified for this customer. Enter the amount to apply.');
    } catch {
      if(seq===quote.current)setCreditStatus('Store credit not available for this customer, or the balance was already used.');
    } finally {if(seq===quote.current)setChecking(false);}
  };

  const updatePaymentAmount = (method, value) => {
    setPaymentAmounts(current=>{
      const next={...current,Wallet:0,Credit:0,[method]:value};
      if(partialMode && ['Cash','UPI','Card'].includes(method)){
        const collected=['Cash','UPI','Card'].reduce((n,k)=>n+(Number(next[k])||0),0);
        next.ReturnCredit=0;
        next.Credit=Math.max(0,Math.round((Number(finalTotal)-collected)*100)/100);
      }
      return next;
    });
    setPaymentError('');
  };
  const billError = billingMessage(billingError, taxError);
  const paymentMessages = {
    INVALID_PAYMENT_TOTAL: 'The payable total is invalid.',
    INVALID_PAYMENT_AMOUNT: 'Enter non-negative amounts with up to two decimal places.',
    INVALID_PAYMENT_METHOD: 'This payment method is not supported.',
    NON_CASH_PAYMENT_EXCEEDS_TOTAL: 'Non-cash payments cannot exceed the payable total.',
    INSUFFICIENT_PAYMENT: `Insufficient payment: ₹${Math.max(0, Number(finalTotal) - paidTotal).toFixed(2)} remaining`
  };

  return (
    <>
      <AnimatePresence>
        {showPaymentModal && (
          <div className="fixed inset-0 z-[800] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md">
            <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.9, opacity: 0 }} className="bg-white rounded-[2.5rem] shadow-2xl max-w-5xl w-full max-h-[92vh] flex flex-col overflow-y-auto">
              <div className="p-6 border-b flex justify-between items-center bg-slate-50">
                <h3 className="text-xl font-black text-slate-800 uppercase">Payment Engine</h3>
                <button onClick={() => setShowPaymentModal(false)}><X size={24} /></button>
              </div>
              <div className="flex-1 flex flex-col lg:flex-row p-5 sm:p-8 gap-6 lg:gap-8">
                <div className="w-full lg:w-[35%] space-y-6">
                  <div className="bg-primary-900 rounded-3xl p-6 text-white text-center">
                    <p className="text-[10px] opacity-40 uppercase">Net Payable</p>
                    <p className="text-4xl font-black">₹{Number(finalTotal || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
                  </div>
                  <div className="space-y-3">
                    <div className="flex justify-between text-xs"><span>Subtotal</span><span className="font-black">₹{subTotal.toFixed(2)}</span></div>
                    <div className="flex justify-between text-xs"><span>Total GST</span><span className="font-black">{totalGst == null ? 'Unavailable' : `₹${totalGst.toFixed(2)}`}</span></div>
                    <div className="flex justify-between text-xs text-red-500"><span>Discounts</span><span className="font-black">-₹{flatDiscountVal.toFixed(2)}</span></div>
                  </div>
                </div>
                <div className="flex-1 space-y-6">
                  <div className="space-y-4">
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-black uppercase">Cash Amount</label>
                      <input
                        ref={cashInputRef}
                        type="number"
                        min="0"
                        step="0.01"
                        inputMode="decimal"
                        className="w-full bg-slate-50 border-2 rounded-2xl p-4 text-2xl font-black outline-none focus:border-primary-500"
                        value={paymentAmounts.Cash || ''}
                        onChange={(e) => updatePaymentAmount('Cash', e.target.value)}
                        onClick={() => {
                          if (isTouchMode) {
                            openKeypad("Enter Cash Amount", paymentAmounts.Cash, (val) => updatePaymentAmount('Cash', val));
                          }
                        }}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-black uppercase">UPI / Digital</label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        inputMode="decimal"
                        className="w-full bg-slate-50 border-2 rounded-2xl p-4 text-2xl font-black outline-none focus:border-blue-500"
                        value={paymentAmounts.UPI || ''}
                        onChange={(e) => updatePaymentAmount('UPI', e.target.value)}
                        onClick={() => {
                          if (isTouchMode) {
                            openKeypad("Enter UPI Amount", paymentAmounts.UPI, (val) => updatePaymentAmount('UPI', val));
                          }
                        }}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-black uppercase">Card Payment</label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        inputMode="decimal"
                        className="w-full bg-slate-50 border-2 rounded-2xl p-4 text-2xl font-black outline-none focus:border-indigo-500"
                        value={paymentAmounts.Card || ''}
                        onChange={(e) => updatePaymentAmount('Card', e.target.value)}
                        onClick={() => {
                          if (isTouchMode) {
                            openKeypad("Enter Card Amount", paymentAmounts.Card, (val) => updatePaymentAmount('Card', val));
                          }
                        }}
                      />
                    </div>
                    {['upi','card'].filter(k=>Number(paymentAmounts[k==='upi'?'UPI':'Card']||0)>0).map(k=>
                      <label key={k} className="block space-y-1 text-sm font-bold">
                        {k.toUpperCase()} transaction reference
                        <input className="block w-full rounded-xl border bg-slate-50 p-3" maxLength={100}
                          value={paymentReferences[k]||''} onChange={e=>setPaymentReferences(r=>({...r,[k]:e.target.value}))}
                          placeholder="Enter reference from payment receipt"/>
                      </label>)}
                    {(Number(paymentAmounts.UPI||0)>0 || Number(paymentAmounts.Card||0)>0) &&
                      <p className="text-xs text-slate-600">Manual reference entry does not verify bank settlement.</p>}
                    {selectedUser?.id&&<details className="rounded-xl border p-3">
                      <summary className="cursor-pointer font-bold">Customer wallet</summary>
                      <button type="button" className="mt-2 rounded border px-3 py-2 font-bold" disabled={isProcessing} onClick={()=>void checkWallet()}>Check balance</button>
                      {walletStatus&&<p role="status">{walletStatus}</p>}
                      {walletQuote!=null&&<div className="mt-2 space-y-2">
                        <p>Available wallet ₹{walletQuote.toFixed(2)}</p>
                        <button type="button" className="rounded border px-3 py-2 font-bold"
                          disabled={isProcessing||walletQuote<Number(finalTotal)||Number(finalTotal)<=0}
                          onClick={()=>{setPartialMode(false);setReturnCredit(null);
                            setPaymentAmounts({Cash:0,UPI:0,Card:0,Credit:0,ReturnCredit:0,Wallet:finalTotal});setPaymentError('');}}>
                          Pay full bill from wallet
                        </button>
                        {Number(paymentAmounts.Wallet||0)>0&&<p role="status">Wallet payment selected.</p>}
                      </div>}
                    </details>}
                    {selectedUser?.id && <details className="rounded-xl border p-3">
                      <summary className="cursor-pointer font-bold">Customer udhaar</summary>
                      {accountStatus && <p role="status" className="mt-2 text-sm">{accountStatus}</p>}
                      {accountQuote && <div className="mt-3 space-y-2 text-sm">
                        <p>Available credit ₹{Number(accountQuote.available).toFixed(2)}</p>
                        <button type="button" className="rounded-lg border px-3 py-2 font-bold"
                          disabled={isProcessing || Number(finalTotal)<=0 || Number(accountQuote.available)<Number(finalTotal)}
                          onClick={()=>{setPartialMode(false);setReturnCredit(null);setPaymentAmounts({Cash:0,UPI:0,Card:0,Credit:finalTotal});setPaymentError('');}}>
                          Charge full bill to customer
                        </button>
                        {accountQuote.partial_supported && <button type="button" className="ml-2 rounded-lg border px-3 py-2 font-bold"
                          disabled={isProcessing || Number(finalTotal)<=0}
                          onClick={()=>{setPartialMode(true);setReturnCredit(null);
                            setPaymentAmounts({Cash:0,UPI:0,Card:0,Credit:finalTotal});setPaymentError('');}}>
                          Part payment + udhaar
                        </button>}
                        {partialMode && <p>Enter collected amounts above. Remaining amount becomes customer udhaar.
                          {' '}<button type="button" className="underline" onClick={()=>{setPartialMode(false);setPaymentAmounts({Cash:0,UPI:0,Card:0});}}>Cancel</button>
                        </p>}
                        {Number(paymentAmounts.Credit||0)>0 && <p role="status">Udhaar selected. No payment collected.</p>}
                      </div>}
                    </details>}
                    {selectedUser?.id && <details className="rounded-xl border p-3">
                      <summary className="cursor-pointer font-bold">Use return store credit</summary>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <input aria-label="Store credit code" placeholder="Store credit code" className="min-h-10 flex-1 rounded border px-2"
                          value={codeInput} onChange={e=>{setCodeInput(e.target.value);clearCredit();setCreditStatus('');}} />
                        <button type="button" className="min-h-10 rounded border px-3 font-bold" disabled={checking||isProcessing} onClick={lookupCredit}>{checking?'Checking…':'Verify code'}</button>
                      </div>
                      {creditStatus&&<p role="status" className="mt-2 text-sm">{creditStatus}</p>}
                      {creditForCustomer&&<label className="mt-2 block text-sm">Credit to apply (balance ₹{creditForCustomer.balance.toFixed(2)})
                        <input type="number" min="0" max={creditForCustomer.balance} step="0.01" className="ml-2 min-h-10 w-28 rounded border px-2"
                          value={paymentAmounts.ReturnCredit||''} onChange={e=>updatePaymentAmount('ReturnCredit',e.target.value)} />
                      </label>}
                    </details>}
                  </div>
                  <div className="flex flex-col gap-4">
                    <p className="text-center text-xs font-semibold text-slate-500">
                      Tender: {paidTotal > 0 ? getPaymentMethod(paymentAmounts) : 'Not entered'}
                    </p>
                    {(billError || paymentError || (!isPaymentValid && paymentValidationError)) && (
                      <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
                        {billError || paymentError || paymentMessages[paymentValidationError] || 'Check payment amounts before completing the sale.'}
                      </p>
                    )}
                    <div className={cn("rounded-3xl text-center", changeReturn > 0 ? "bg-emerald-50 text-emerald-600" : "bg-slate-50 text-slate-400", isTouchMode ? "p-10" : "p-6")}>
                      <p className="text-[10px] uppercase">Change Return</p>
                      <p className={cn("font-black transition-all", isTouchMode ? "text-7xl" : "text-5xl")}>₹{changeReturn.toFixed(2)}</p>
                    </div>
                    <button
                      onClick={handleCompletePayment}
                      disabled={isProcessing || !isPaymentValid ||
                        (Number(paymentAmounts.UPI||0)>0 && !paymentReferences.upi?.trim()) ||
                        (Number(paymentAmounts.Card||0)>0 && !paymentReferences.card?.trim()) ||
                        (Number(paymentAmounts.Credit)>0 && (!accountQuote || Number(paymentAmounts.Credit)>Number(accountQuote.available) ||
                          (Number(paymentAmounts.Credit)<Number(finalTotal) && !accountQuote.partial_supported))) ||
                        (Number(paymentAmounts.ReturnCredit)>0 && (!creditForCustomer || Number(paymentAmounts.ReturnCredit)>creditForCustomer.balance))}
                      className={cn(
                        "w-full bg-primary-600 text-white rounded-2xl font-black uppercase shadow-xl hover:bg-primary-700 disabled:bg-slate-200 transition-all",
                        isTouchMode ? "py-8 text-xl" : "py-5"
                      )}
                    >
                      {isProcessing ? 'Processing...' : 'Complete Sale (Enter)'}
                    </button>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {checkoutStep === 'processing' && (
          <div className="fixed inset-0 z-[2000] flex items-center justify-center bg-slate-900/80 backdrop-blur-md">
            <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.9, opacity: 0 }} className="flex flex-col items-center gap-6 text-center">
              <RefreshCw size={80} className="text-primary-500 animate-spin" />
              <div className="space-y-2">
                <h3 className="text-2xl font-black text-white uppercase tracking-widest">Processing...</h3>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
});

PaymentDialog.displayName = 'PaymentDialog';

export default PaymentDialog;
