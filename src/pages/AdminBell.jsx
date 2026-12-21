import React, { useState, useEffect } from 'react';
import { supabase } from '../supabase';
import {Bell,X} from 'lucide-react';
import {createPortal} from 'react-dom';
const getCurrentBrowserName = () => {
  const userAgent = navigator.userAgent || '';
  if (/EdgA?\/|EdgiOS\//.test(userAgent)) return 'Edge';
  if (/OPR\/|OPiOS\//.test(userAgent)) return 'Opera';
  if (/CriOS\/|Chrome\//.test(userAgent)) return 'Chrome';
  if (/FxiOS\/|Firefox\//.test(userAgent)) return 'Firefox';
  if (/Safari\//.test(userAgent)) return 'Safari';
  return 'Unknown';
};

const ALLOWED_PUSH_ROLES = new Set(['super_admin', 'admin', 'manager']);

const isValidPushAdminProfile = (adminProfile, authUserId) => {
  const role = String(adminProfile?.role || '').trim().toLowerCase();
  const profileStatus = String(adminProfile?.status || '').trim().toLowerCase();

  return Boolean(
    adminProfile &&
    adminProfile.auth_user_id === authUserId &&
    ALLOWED_PUSH_ROLES.has(role) &&
    adminProfile.is_active === true &&
    profileStatus === 'active' &&
    adminProfile.tenant_id != null &&
    adminProfile.company_code
  );
};


const labels={new_order:'New order',cancelled:'Order cancellation',low_stock:'Low stock',test:'Test notification'};
function Center({user,onOpen,close}){
  const isAuthenticated=Boolean(user);
  const [device,setDevice]=useState(null);
  const [isGeneratingFcmToken, setIsGeneratingFcmToken] = useState(false);
  const [fcmTokenStatus, setFcmTokenStatus] = useState('');
  const [isFcmTokenEnabled, setIsFcmTokenEnabled] = useState(false);
  const [isCheckingFcmToken, setIsCheckingFcmToken] = useState(true);

  useEffect(() => {
    let isActive = true;

    const checkFcmTokenRegistration = async () => {
      if (!isAuthenticated) {
        setIsCheckingFcmToken(false);
        return;
      }

      if (
        typeof Notification === 'undefined' ||
        !window.isSecureContext ||
        !navigator.serviceWorker
      ) {
        setFcmTokenStatus('This browser or connection does not support FCM Web Push.');
        setIsCheckingFcmToken(false);
        return;
      }

      if (Notification.permission !== 'granted') {
        setFcmTokenStatus(Notification.permission === 'denied'
          ? 'Notifications are blocked in this browser.'
          : 'Not enabled yet. Enable order alerts once on this device.');
        setIsCheckingFcmToken(false);
        return;
      }

      setIsCheckingFcmToken(true);
      let registrationToken = '';
      try {
        const { data: authData, error: authError } = await supabase.auth.getUser();
        if (authError) throw authError;
        const authUser = authData?.user;
        if (!authUser?.id) throw new Error('An authenticated Supabase user is required.');

        const { data: adminProfile, error: profileError } = await supabase
          .from('admin_users')
          .select('auth_user_id, role, tenant_id, company_code, is_active, status')
          .eq('auth_user_id', authUser.id)
          .maybeSingle();
        if (profileError) throw profileError;
        if (!isValidPushAdminProfile(adminProfile, authUser.id)) {
          throw new Error('An active authorized admin profile is required.');
        }

        const { requestAdminFcmToken } = await import('../utils/firebaseMessaging.js');
        const response = await requestAdminFcmToken();
        registrationToken = typeof response?.token === 'string' ? response.token : '';
        if (response?.status !== 'granted' || !registrationToken) {
          throw new Error("Could not verify this device's notification token.");
        }

        const { data: registration, error: registrationError } = await supabase
          .from('admin_device_tokens')
          .select('id')
          .eq('auth_user_id', authUser.id)
          .eq('tenant_id', adminProfile.tenant_id)
          .eq('company_code', adminProfile.company_code)
          .eq('device_token', registrationToken)
          .eq('platform', 'web')
          .eq('is_active', true)
          .maybeSingle();
        if (registrationError) throw registrationError;

        if (!isActive) return;
        const isEnabled = Boolean(registration?.id);
        setDevice(registration?.id);setIsFcmTokenEnabled(isEnabled);
        setFcmTokenStatus(isEnabled
          ? 'Browser push is enabled on this device.'
          : 'This device is not registered for order alerts yet. Enable it once below.');
      } catch (error) {
        if (isActive) {
          const message = String(error?.message || 'Unknown verification error.');
          const safeMessage = registrationToken
            ? message.replaceAll(registrationToken, '[redacted]')
            : message;
          setIsFcmTokenEnabled(false);
          setFcmTokenStatus(`Could not verify saved order alerts: ${safeMessage}`);
        }
      } finally {
        registrationToken = '';
        if (isActive) setIsCheckingFcmToken(false);
      }
    };

    checkFcmTokenRegistration();
    return () => {
      isActive = false;
    };
  }, [isAuthenticated]);

  const handleGenerateFcmToken = async () => {
    setIsGeneratingFcmToken(true);
    setFcmTokenStatus('');

    const diagnostics = {
      tokenGenerated: false,
      currentAuthUserExists: false,
      adminProfileFound: false,
      role: null,
      tenant_id: null,
      company_code: null,
      registrationAttempted: false,
      supabaseErrorCode: null,
      supabaseErrorMessage: null,
      registrationSuccess: false
    };
    let generatedToken = '';
    const recordSupabaseError = (error) => {
      diagnostics.supabaseErrorCode = error?.code || null;
      const message = String(error?.message || '');
      diagnostics.supabaseErrorMessage = generatedToken
        ? message.replaceAll(generatedToken, '[redacted]')
        : message;
    };

    try {
      if (
        typeof Notification === 'undefined' ||
        !window.isSecureContext ||
        !navigator.serviceWorker
      ) {
        throw new Error('This browser or connection does not support FCM Web Push.');
      }

      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError) {
        recordSupabaseError(authError);
        throw authError;
      }
      const authUser = authData?.user;
      diagnostics.currentAuthUserExists = Boolean(authUser?.id);
      if (!authUser?.id) {
        throw new Error('An authenticated Supabase user is required to register browser push.');
      }

      if (!isAuthenticated) {
        throw new Error('The admin session is not authenticated. Please sign in again.');
      }

      const { data: adminProfile, error: profileError } = await supabase
        .from('admin_users')
        .select('auth_user_id, role, tenant_id, company_code, is_active, status')
        .eq('auth_user_id', authUser.id)
        .maybeSingle();

      if (profileError) {
        recordSupabaseError(profileError);
        throw profileError;
      }

      diagnostics.adminProfileFound = Boolean(adminProfile);
      diagnostics.role = adminProfile?.role ?? null;
      diagnostics.tenant_id = adminProfile?.tenant_id ?? null;
      diagnostics.company_code = adminProfile?.company_code ?? null;

      const tenantId = adminProfile?.tenant_id;
      const companyCode = adminProfile?.company_code;

      if (!isValidPushAdminProfile(adminProfile, authUser.id)) {
        throw new Error('An active authorized admin profile with tenant and company scope is required.');
      }

      if (Notification.permission === 'denied') {
        throw new Error('Notification permission is blocked in browser settings.');
      }
      if (Notification.permission === 'default') {
        const permission = await Notification.requestPermission();
        if (permission !== 'granted') {
          throw new Error('Notification permission was not granted.');
        }
      }

      const { requestAdminFcmToken } = await import('../utils/firebaseMessaging.js');
      const response = await requestAdminFcmToken();
      generatedToken = typeof response?.token === 'string' ? response.token : '';
      diagnostics.tokenGenerated = Boolean(generatedToken);

      if (response?.status !== 'granted' || !generatedToken) {
        const messages = {
          unsupported: 'This browser or connection does not support FCM Web Push.',
          'permission-denied': 'Notification permission is blocked in browser settings.',
          'permission-not-granted': 'Notification permission was not granted.',
          'token-unavailable': 'Firebase did not return a registration token.'
        };
        setFcmTokenStatus(messages[response.status] || 'FCM token generation did not complete.');
        return;
      }

      setFcmTokenStatus('Token generated. It was not saved.');

      const now = new Date().toISOString();
      diagnostics.registrationAttempted = true;
      const { data: registration, error: registrationError } = await supabase
        .from('admin_device_tokens')
        .upsert({
          auth_user_id: authUser.id,
          tenant_id: tenantId,
          company_code: companyCode,
          device_token: generatedToken,
          platform: 'web',
          browser: getCurrentBrowserName(),
          is_active: true,
          last_seen_at: now,
          updated_at: now
        }, { onConflict: 'device_token' })
        .select('id')
        .single();

      if (registrationError) {
        recordSupabaseError(registrationError);
        throw registrationError;
      }
      if (!registration?.id) {
        throw new Error('Supabase did not confirm the browser device registration.');
      }
      diagnostics.registrationSuccess = true;
      setDevice(registration.id);
      window.dispatchEvent(new Event('nm-push-ready'));
      setIsFcmTokenEnabled(true);
      setFcmTokenStatus('Browser push enabled successfully.');
    } catch (error) {
      const message = String(error?.message || 'FCM token registration failed.');
      const safeMessage = generatedToken ? message.replaceAll(generatedToken, '[redacted]') : message;
      setFcmTokenStatus(`Browser push registration failed: ${safeMessage}`);
    } finally {
      if (import.meta.env.DEV) {
        console.info('[FCM registration diagnostics]', diagnostics);
      }
      generatedToken = '';
      setIsGeneratingFcmToken(false);
    }
  };
  const [data,setData]=useState(null);
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const {tenant_id:tenant,company_code:company}=user;
  const inFlight=React.useRef(false);
  const dialog=React.useRef(null);
  const sync=React.useCallback(async (patch=null,test=null)=>{
    if(inFlight.current)return;
    inFlight.current=true;
    if(patch||test)setBusy(true);
    try {
      const result=await supabase.rpc('bell_center',{p_tenant:tenant,p_company:company,p_patch:patch,p_test:test});
      if(result.error)throw result.error;
      setData(result.data);
      if(patch||test)setMessage(test?'Test queued. Check history for Firebase status.':'Preferences saved.');
    }catch(error){
      setMessage(error.message?.includes('Wait 30')?'Wait 30 seconds before testing again.':
        error.message?.includes('Reload')?'Preferences changed. Refresh before editing.':'Sync failed. Check connection and refresh.');
    }finally{
      setBusy(false);
      inFlight.current=false;
    }
  },[tenant,company]);
  useEffect(()=>{
    const el=dialog.current;
    el.showModal();
    sync();
    const timer=setInterval(()=>{if(!document.hidden)sync();},10000);
    return ()=>{clearInterval(timer);el.close();};
  },[sync]);
  const prefs=data?.preferences;
  return createPortal(<dialog ref={dialog} onCancel={close} aria-label="Notification center"
    className="m-auto rounded-2xl shadow-2xl p-0 bg-white text-slate-900 backdrop:bg-slate-950/40"
    style={{width:'min(94vw,440px)',maxHeight:'90dvh',overflowY:'auto'}}>
    <div className="sticky top-0 bg-white border-b flex items-center justify-between gap-3 p-4">
      <div><h2 className="font-bold text-lg">Notification center</h2>
        <p className="text-xs text-slate-500">{company} · Admin alerts</p></div>
      <button type="button" aria-label="Close notifications" onClick={close} className="p-2"><X size={20}/></button>
    </div>
    <div className="space-y-4 p-4 text-sm">
      <div className="space-y-2 bg-slate-50 rounded-xl p-3">
        <strong>This browser</strong>
        <p className="text-xs">{isCheckingFcmToken?'Checking device…':fcmTokenStatus}</p>
        {!isFcmTokenEnabled && <button type="button" className="rounded-lg bg-blue-700 text-white px-3 py-2 disabled:opacity-50"
          disabled={isCheckingFcmToken||isGeneratingFcmToken} onClick={handleGenerateFcmToken}>{isGeneratingFcmToken?'Connecting…':'Enable browser alerts'}</button>}
      </div>
      {prefs && <fieldset disabled={busy} className="divide-y">
        <legend className="text-xs text-slate-500 pb-2">Your registered devices for this store</legend>
        {Object.entries({enabled:'Notifications',sound:'Notification sound',...labels}).map(([key,label])=>
          key!=='test' && <label key={key} className="flex justify-between items-center py-2.5">
            {label}<input type="checkbox" role="switch" aria-label={label} checked={prefs[key]}
              disabled={key!=='enabled'&&!prefs.enabled} className="w-5 h-5 accent-blue-700"
              onChange={e=>sync({...prefs,[key]:e.target.checked})}/>
          </label>)}
        <button type="button" className="bg-blue-700 text-white rounded-xl p-3 w-full disabled:opacity-50"
          disabled={!prefs.enabled||!device} onClick={()=>sync(null,device)}>Test notification</button>
      </fieldset>}
      <p role="status" className="text-xs text-blue-800">{message}</p>
      <div className="flex items-center justify-between"><strong>Notification history</strong>
        <button type="button" className="text-blue-700" disabled={busy} onClick={()=>{setMessage('');sync();}}>Refresh</button></div>
      <p className="text-xs text-slate-500">Latest 50 store events, including muted alerts. Firebase acceptance does not confirm device delivery.</p>
      {data && !data.events.length && <p>No events yet.</p>}
      <ol className="divide-y">{data?.events.map(item=><li key={item.id} className="py-3 break-words">
        <strong>{labels[item.kind]}</strong><p>{item.body}</p>
        <small>{new Date(item.created).toLocaleString()} {item.delivery && ' · '+item.delivery}</small>
      </li>)}</ol>
      <button type="button" className="text-blue-700 font-semibold" onClick={()=>{close();onOpen();}}>Open Push Notifications →</button>
    </div>
  </dialog>,document.body);
}

export default function AdminBell({user,onOpen,unread}){
  const [open,setOpen]=useState(false);
  return <>
    <button type="button" className="relative p-2 text-slate-600 dark:text-slate-200" aria-label="Notifications"
      aria-haspopup="dialog" onClick={()=>setOpen(true)}>
      <Bell size={20}/>
      {unread>0 && <span className="absolute top-0 right-0 rounded-full bg-red-600 text-white px-1 text-[10px]">{Math.min(unread,99)}</span>}
    </button>
    {open && <Center user={user} onOpen={onOpen} close={()=>setOpen(false)}/>}
  </>;
}
