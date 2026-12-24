import React,{useEffect,useState} from 'react';
import {useLocation} from 'react-router-dom';
import {supabase} from '../supabase';
import {digitalBillToken,loadPublicDigitalInvoice} from '../utils/digitalBillBackend';
import PublicInvoicePage from './PublicInvoicePage';

export default function PublicDigitalBill() {
  const {hash}=useLocation();
  const token=digitalBillToken(hash);
  const [result,setResult]=useState(null);
  useEffect(()=>{
    if(!token)return undefined;
    let active=true;
    loadPublicDigitalInvoice(supabase,token).then(
      invoice=>{if(active)setResult({token,invoice});},
      ()=>{if(active)setResult({token,invoice:null});}
    );
    return()=>{active=false;};
  },[token]);
  if(token&&result?.token!==token)return <div role="status" className="p-8 text-center">Loading bill…</div>;
  return <PublicInvoicePage invoice={token?result?.invoice:null}/>;
}
