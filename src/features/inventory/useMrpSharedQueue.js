import {useCallback,useEffect,useRef,useState} from 'react';
import {exchangeMrpQueue} from '../../utils/mrpSharedQueue.js';

const INITIAL={queue:[],revision:null,status:'loading',message:''};

export function useMrpSharedQueue(db, user) {
 const tenantId=user?.tenant_id,companyCode=user?.company_code,actor=user?.id;
 const key=JSON.stringify([tenantId,companyCode,actor]);
 const [view,setView]=useState({key,...INITIAL});
 const control=useRef(null);

 useEffect(()=>{
   const active={key,scope:{tenantId,companyCode},live:true,queue:[],revision:null,writing:false,reading:false,chain:Promise.resolve()};
   control.current=active;
   const publish=(status,message='')=>{
     if(active.live)setView({key,queue:active.queue,revision:active.revision,status,message});
   };
   active.publish=publish;
   const load=async()=>{
     if(!active.live||active.reading||active.writing)return;
     if(tenantId==null||!companyCode){publish('error','Store access is unavailable.');return;}
     active.reading=true;
     try{
       const result=await exchangeMrpQueue(db,active.scope);
       if(!active.live||active.writing || (active.revision!==null&&result.revision<active.revision))return;
       const changed=active.revision!==result.revision;
       if(changed){active.queue=result.queue;active.revision=result.revision;}
       if(!active.conflict||changed){active.conflict=false;publish('ready');}
     }catch{
       if(active.live&&!active.writing)publish('error','Shared queue unavailable. No local queue will replace it. Reconnect and refresh.');
     }finally{active.reading=false;}
   };
   void load();
   const timer=setInterval(()=>{if(!document.hidden)void load();},4000);
   const onFocus=()=>void load();
   window.addEventListener('focus',onFocus);
   document.addEventListener('visibilitychange',onFocus);
   return ()=>{
     active.live=false;
     clearInterval(timer);
     window.removeEventListener('focus',onFocus);
     document.removeEventListener('visibilitychange',onFocus);
   };
 },[db,key,tenantId,companyCode]);

 const setQueue=useCallback((change, expectedRevision=null)=>{
   const active=control.current;
   if(!active?.live||active.key!==key||active.revision===null)return Promise.resolve(false);
   // Serialize this device's edits; never automatically replay an edit rejected by another device's update.
   const generation=active.generation??0;
   const work=async()=>{
     if(!active.live||generation!==(active.generation??0) ||
       (expectedRevision!==null&&active.revision!==expectedRevision))return false;
     const next=typeof change==='function'?change(active.queue):change;
     if(next===active.queue)return false;
     active.writing=true;
     active.publish('saving');
     try{
       const result=await exchangeMrpQueue(db,active.scope,{revision:active.revision,queue:next});
       if(!active.live)return false;
       active.revision=result.revision;
       active.queue=result.conflict?result.queue:next;
       active.conflict=result.conflict;
       if(result.conflict){
         active.generation=generation+1;
         active.publish('conflict','Another device changed the queue. Latest list loaded; retry your edit if needed.');
         return false;
       }
       active.publish('ready');
       return true;
     }catch{
       active.generation=generation+1;
       active.publish('error','Save not confirmed. The shared queue will refresh before you retry.');
       return false;
     }finally{active.writing=false;}
   };
   const promise=active.chain.then(work,work);
   active.chain=promise;
   return promise;
 },[db,key]);

 return {...(view.key===key?view:INITIAL),setQueue};
}
