import React,{useId,useState} from 'react';
import {downloadAdminReportCsv} from '../../../utils/adminReportCsv';

const button='rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-bold disabled:opacity-50';
const scalar=value=>value==null||typeof value==='string'||(typeof value==='number'&&Number.isFinite(value));

export function useCounterPrintRegion(){
  return 'counter-report-'+useId().replace(/[^a-zA-Z0-9_-]/g,'');
}
export default function CounterReportExport({title,filename,headers,rows,from,to,region,allowPrint=true}){
  const [busy,setBusy]=useState(false),[error,setError]=useState(false);
  const run=async format=>{
    if(busy||!rows.length)return;
    setBusy(true);setError(false);
    try{
      if(!/^[a-zA-Z0-9_-]+$/.test(filename)||!headers.every(h=>typeof h==='string')||
        !rows.every(r=>r.length===headers.length&&r.every(scalar)))throw new Error('Invalid export.');
      if(format==='csv')downloadAdminReportCsv(filename+'.csv',headers,rows);
      if(format==='json'){
        const blob=new Blob([JSON.stringify({schema:'nmmart.internal-report.v1',title,from,to,timezone:'Asia/Kolkata',columns:headers,rows},null,2)],
          {type:'application/json'});
        const url=URL.createObjectURL(blob);const a=document.createElement('a');
        a.href=url;a.download=filename+'.json';document.body.append(a);a.click();a.remove();
        setTimeout(()=>URL.revokeObjectURL(url),30000);
      }
      if(format==='xlsx'){
        const XLSX=await import('xlsx');
        const book=XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([headers,...rows]),'Report');
        XLSX.writeFile(book,filename+'.xlsx');
      }
      if(format==='pdf'){
        const [{jsPDF},{default:autoTable}]=await Promise.all([import('jspdf'),import('jspdf-autotable')]);
        const pdf=new jsPDF({orientation:'landscape'});
        pdf.text(title.replaceAll('₹','INR '),14,14);
        autoTable(pdf,{startY:20,head:[headers],body:rows.map(r=>r.map(x=>x==null?'Unavailable':String(x).replaceAll('₹','INR ')))});
        pdf.save(filename+'.pdf');
      }
    }catch{setError(true);}
    finally{setBusy(false);}
  };
  return <div>
    {allowPrint&&region&&<style>{'@media print {body *{visibility:hidden!important} #'+region+', #'+region+' *{visibility:visible!important} #'+region+'{position:absolute;top:0;left:0;width:100%}}'}</style>}
    <div className="flex flex-wrap gap-2">{['csv','xlsx','pdf','json'].map(f=><button type="button" key={f} className={button}
      disabled={busy||!rows.length} onClick={()=>void run(f)}>Export {f.toUpperCase()}</button>)}
      {allowPrint&&region&&<button type="button" className={button} disabled={!rows.length} onClick={()=>window.print()}>Print</button>}
    </div>
    {error&&<p role="alert">Export could not be completed. Please try again.</p>}
  </div>;
}
