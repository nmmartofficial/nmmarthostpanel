export async function markNotificationsRead(ids, update) {
  const seen=new Set();
  const unique=ids.filter(id=>{if(id==null||seen.has(String(id)))return false;seen.add(String(id));return true;});
  const confirmed=[],failed=[];
  for(const id of unique){
    try {
      const result=await update(id);
      const row=Array.isArray(result?.data)?result.data[0]:result?.data;
      if(result?.success===true && String(row?.id)===String(id) && row?.is_read===true)confirmed.push(id);
      else failed.push(id);
    }catch{failed.push(id);}
  }
  return {confirmed,failed};
}
