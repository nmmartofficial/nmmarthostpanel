import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

type JsonObject = Record<string, unknown>;

type ServiceAccount = {
  project_id: string;
  client_email: string;
  private_key: string;
};

type Device = {
  id: string;
  device_token: string;
  sound: boolean;
};

const JSON_HEADERS = { "Content-Type": "application/json" };
const FIREBASE_MESSAGING_SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const ADMIN_ORDERS_URL = "https://nmmarthostpanel.vercel.app/nm-mart/orders";

function jsonResponse(body: JsonObject, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requiredString(value: unknown): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const normalized = String(value).trim();
  return normalized.length > 0 ? normalized : null;
}

function encodeBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function encodeJsonBase64Url(value: JsonObject): string {
  return encodeBase64Url(new TextEncoder().encode(JSON.stringify(value)));
}

async function createFirebaseAccessToken(serviceAccount: ServiceAccount): Promise<string> {
  try {
    const issuedAt = Math.floor(Date.now() / 1000);
    const header = encodeJsonBase64Url({ alg: "RS256", typ: "JWT" });
    const claims = encodeJsonBase64Url({
      iss: serviceAccount.client_email,
      scope: FIREBASE_MESSAGING_SCOPE,
      aud: GOOGLE_TOKEN_URL,
      iat: issuedAt,
      exp: issuedAt + 3600,
    });
    const signingInput = `${header}.${claims}`;
    const privateKeyBody = serviceAccount.private_key
      .replace(/\\n/g, "\n")
      .replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, "");
    const privateKeyBytes = Uint8Array.from(atob(privateKeyBody), character => character.charCodeAt(0));
    const signingKey = await crypto.subtle.importKey(
      "pkcs8",
      privateKeyBytes,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const signature = new Uint8Array(await crypto.subtle.sign(
      "RSASSA-PKCS1-v1_5",
      signingKey,
      new TextEncoder().encode(signingInput),
    ));
    const assertion = `${signingInput}.${encodeBase64Url(signature)}`;
    const response = await fetch(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }),
    });

    if (!response.ok) throw new Error("Google OAuth rejected the service-account assertion.");
    const result = await response.json();
    if (typeof result.access_token !== "string" || !result.access_token) {
      throw new Error("Google OAuth response did not include an access token.");
    }
    return result.access_token;
  } catch {
    throw new Error("Firebase authentication failed.");
  }
}

function isUnregisteredToken(errorBody: unknown): boolean {
  if (!isObject(errorBody) || !isObject(errorBody.error)) return false;
  const details = Array.isArray(errorBody.error.details) ? errorBody.error.details : [];
  return details.some(detail =>
    isObject(detail) && detail.errorCode === "UNREGISTERED"
  );
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return jsonResponse({success:false},405);
  const deny = () => jsonResponse({success:false},401);
  let payload: unknown;
  try { payload = await req.json(); } catch { return deny(); }
  if (!isObject(payload)) return deny();
  let record: JsonObject;
  const bell = typeof payload.bell === 'string' && /^[a-f0-9-]{36}$/.test(payload.bell);
  if (bell) {
    const db = createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
      {auth:{persistSession:false,autoRefreshToken:false}});
    const {data,error}=await db.rpc('bell_claim',{p_ticket:payload.bell});
    if(error || !isObject(data)) return deny();
    record=data;
  } else if (typeof payload.ticket === 'string' && /^[a-f0-9]{64}$/.test(payload.ticket)) {
    const url = Deno.env.get('SUPABASE_URL');
    const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !key) return jsonResponse({success:false},503);
    const db = createClient(url,key,{ auth: { persistSession:false, autoRefreshToken:false } });
    const {data,error} = await db.rpc('nm_claim_admin_push',{p_ticket:payload.ticket});
    if (error) return jsonResponse({success:false},503);
    if (!isObject(data)) return deny();
    if (data.probe === true) return jsonResponse({probe:true},202);
    record = data;
  } else return deny();
  const orderId = requiredString(record.id);
  const kind=bell ? String(record.kind) : 'new_order';
  const orderNumber = bell ? orderId : requiredString(record.order_number);
  const totalAmount = bell ? "0" : requiredString(record.total_amount);
  const tenantId = requiredString(record.tenant_id);
  const companyCode = requiredString(record.company_code);

  if (
    !orderId || !orderNumber || !totalAmount || !tenantId || !companyCode ||
    !Number.isFinite(Number(totalAmount))
  ) {
    return jsonResponse({ success: false, error: "Order record is missing required fields." }, 400);
  }

  const firebaseServiceAccountJson = Deno.env.get("FIREBASE_SERVICE_ACCOUNT_JSON");
  if (!firebaseServiceAccountJson) {
    return jsonResponse({ success: false, error: "Firebase server credential is not configured." }, 500);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ success: false, error: "Supabase server environment is not configured." }, 500);
  }

  let serviceAccount: ServiceAccount;
  try {
    const parsed: unknown = JSON.parse(firebaseServiceAccountJson);
    if (
      !isObject(parsed) ||
      typeof parsed.project_id !== "string" ||
      typeof parsed.client_email !== "string" ||
      typeof parsed.private_key !== "string"
    ) {
      throw new Error("Invalid service-account fields.");
    }
    serviceAccount = parsed as ServiceAccount;
  } catch {
    return jsonResponse({ success: false, error: "Firebase server credential is invalid." }, 500);
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  async function report(delivery:string) {
    if (bell) await supabase.from('bell_events').update({delivery}).eq('id',orderId);
  }
  let devices: Device[];
  try {
    const {data,error}=await supabase.rpc('bell_targets',{
      t:tenantId,c:companyCode,k:kind,d:bell?record.device:null,u:bell?record.member:null
    });

    if (error) throw error;
    devices = (data || []) as Device[];
  } catch (error) {
    console.error("new-order-notification: device query failed", {
      order_id: orderId,
      tenant_id: tenantId,
      company_code: companyCode,
      error_code: isObject(error) && typeof error.code === "string" ? error.code : "UNKNOWN",
    });
    return jsonResponse({ success: false, error: "Device registration query failed." }, 500);
  }

  if (devices.length === 0) {
    await report("No eligible devices");
    console.info("new-order-notification: processed", {
      order_id: orderId,
      tenant_id: tenantId,
      company_code: companyCode,
      devices_found: 0,
      notifications_sent: 0,
      failed_count: 0,
      devices_deactivated: 0,
    });
    return jsonResponse({
      success: true,
      devices_found: 0,
      notifications_sent: 0,
      failed_count: 0,
      devices_deactivated: 0,
    });
  }

  let firebaseAccessToken: string;
  try {
    firebaseAccessToken = await createFirebaseAccessToken(serviceAccount);
  } catch {
    console.error("new-order-notification: Firebase authentication failed", {
      order_id: orderId,
      tenant_id: tenantId,
      company_code: companyCode,
      devices_found: devices.length,
    });
    return jsonResponse({ success: false, error: "Firebase authentication failed." }, 500);
  }

  const endpoint = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(serviceAccount.project_id)}/messages:send`;
  const messageData = {
    order_id: orderId,
    order_number: orderNumber,
    notification_type: kind,
    tenant_id: tenantId,
    company_code: companyCode,
  };
  const notificationTitle = kind==="test" ? "Notification test" : kind==="low_stock" ? "Low stock" :
    kind==="cancelled" ? "Order cancelled" : "🔔 New Order Received";
  const notificationBody = bell ? String(record.body) : `Dear NM Mart, you have received a new order.\nOrder #${orderNumber} • ₹${totalAmount}`;

  const sendResults = await Promise.all(devices.map(async (device) => {
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${firebaseAccessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: {
            token: device.device_token,
            notification: {
              title: notificationTitle,
              body: notificationBody,
            },
            webpush: {
              notification: {
                tag: bell ? `nm-bell-${orderId}` : `nm-order-${orderId}`,
                renotify: false,
                silent: !device.sound,
              },
              fcm_options: {
                link: ADMIN_ORDERS_URL,
              },
            },
            data: {...messageData, sound:String(device.sound)},
          },
        }),
      });

      if (response.ok) return { status: "sent", device };
      const errorBody: unknown = await response.json().catch(() => null);
      if (isUnregisteredToken(errorBody)) return { status: "unregistered", device };

      console.warn("new-order-notification: FCM send failed", {
        order_id: orderId,
        tenant_id: tenantId,
        company_code: companyCode,
        device_id: device.id,
        http_status: response.status,
      });
      return { status: "failed", device };
    } catch {
      console.warn("new-order-notification: FCM request failed", {
        order_id: orderId,
        tenant_id: tenantId,
        company_code: companyCode,
        device_id: device.id,
      });
      return { status: "failed", device };
    }
  }));

  const notificationsSent = sendResults.filter(result => result.status === "sent").length;
  let failedCount = sendResults.filter(result => result.status === "failed").length;
  let devicesDeactivated = 0;

  for (const result of sendResults) {
    if (result.status !== "unregistered") continue;
    const { data, error } = await supabase
      .from("admin_device_tokens")
      .update({ is_active: false, updated_at: new Date().toISOString() })
      .eq("id", result.device.id)
      .eq("device_token", result.device.device_token)
      .eq("tenant_id", tenantId)
      .eq("company_code", companyCode)
      .eq("platform", "web")
      .eq("is_active", true)
      .select("id");

    if (error) {
      failedCount += 1;
      console.error("new-order-notification: invalid token deactivation failed", {
        order_id: orderId,
        tenant_id: tenantId,
        company_code: companyCode,
        device_id: result.device.id,
        error_code: error.code || "UNKNOWN",
      });
      continue;
    }
    devicesDeactivated += data?.length || 0;
  }

  console.info("new-order-notification: processed", {
    order_id: orderId,
    tenant_id: tenantId,
    company_code: companyCode,
    devices_found: devices.length,
    notifications_sent: notificationsSent,
    failed_count: failedCount,
    devices_deactivated: devicesDeactivated,
  });

  await report(notificationsSent ? "Accepted by Firebase" : "Failed");
  return jsonResponse({
    success: failedCount === 0,
    devices_found: devices.length,
    notifications_sent: notificationsSent,
    failed_count: failedCount,
    devices_deactivated: devicesDeactivated,
  });
});
