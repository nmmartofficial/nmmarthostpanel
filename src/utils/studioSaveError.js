export function studioSaveError(error){
  if(error?.code==='23514'||error?.code==='22023')return 'Settings were rejected by the database. Your edits are still here. Check the highlighted settings and retry.';
  if(error?.code==='42501')return 'Your account cannot save these settings. Your edits are still here.';
  if(error?.code==='P0001'&&/reload|changed|conflict|revision|sequence/i.test(error.message||''))
    return 'Settings changed elsewhere. Keep a copy of your edits before reloading.';
  return 'Save unconfirmed. Your edits are still here. Retry or verify the live settings before reloading.';
}
