export function studioImageUrl(value){
  if(typeof value!=='string'||!/^https:\/\//i.test(value)||/[\s\\]/.test(value))return null;
  try{
    const u=new URL(value);
    return u.protocol==='https:'&&u.hostname&&!u.username&&!u.password?u.href:null;
  }catch{return null;}
}
