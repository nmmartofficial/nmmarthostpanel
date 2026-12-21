import { createClient } from "npm:@supabase/supabase-js@2";

export const pushCorsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export function pushJson(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...pushCorsHeaders, "Content-Type": "application/json" },
  });
}

export function createPushAdminClient() {
  const url = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceRoleKey) throw new Error("Supabase server credentials are unavailable.");

  return createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}


export function constantTimeSecretMatch(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}


type FirebaseServiceAccount = {
  project_id: string;
  client_email: string;
  private_key: string;
};

type DeviceToken = {
  id: string;
  user_id: string;
  fcm_token: string;
};

let cachedAccessToken: { value: string; expiresAt: number } | null = null;

function encodeBase64Url(value: Uint8Array): string {
  let binary = "";
  for (const byte of value) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
}

function encodeJsonBase64Url(value: unknown): string {
  return encodeBase64Url(new TextEncoder().encode(JSON.stringify(value)));
}

async function getFirebaseServiceAccount(): Promise<FirebaseServiceAccount> {
  const raw = Deno.env.get("FIREBASE_SERVICE_ACCOUNT_JSON");
  if (!raw) throw new Error("FIREBASE_CREDENTIALS_MISSING");
  let account: FirebaseServiceAccount;
  try {
    account = JSON.parse(raw) as FirebaseServiceAccount;
  } catch {
    throw new Error("FIREBASE_CREDENTIALS_INVALID");
  }
  if (!account.project_id || !account.client_email || !account.private_key) {
    throw new Error("FIREBASE_CREDENTIALS_INVALID");
  }
  return account;
}

async function getFirebaseAccessToken(account: FirebaseServiceAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cachedAccessToken && cachedAccessToken.expiresAt > now + 60) return cachedAccessToken.value;

  const unsignedJwt = `${encodeJsonBase64Url({ alg: "RS256", typ: "JWT" })}.${encodeJsonBase64Url({
    iss: account.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  })}`;
  const pem = account.private_key
    .replace("-----BEGIN PRIVATE KEY-----", "")
    .replace("-----END PRIVATE KEY-----", "")
    .replace(/\s/gu, "");
  const privateKey = await crypto.subtle.importKey(
    "pkcs8",
    Uint8Array.from(atob(pem), (character) => character.charCodeAt(0)),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    privateKey,
    new TextEncoder().encode(unsignedJwt),
  );
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${unsignedJwt}.${encodeBase64Url(new Uint8Array(signature))}`,
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`GOOGLE_OAUTH_HTTP_${response.status}`);
  const body = await response.json().catch(() => null);
  if (!body || typeof body.access_token !== "string" || typeof body.expires_in !== "number") {
    throw new Error("GOOGLE_OAUTH_RESPONSE_INVALID");
  }
  cachedAccessToken = { value: body.access_token, expiresAt: now + body.expires_in };
  return body.access_token;
}

async function sendFcm(
  account: FirebaseServiceAccount,
  device: DeviceToken,
  title: string,
  body: string,
  route: string,
  image?: string,
): Promise<"sent" | "invalid"> {
  const accessToken = await getFirebaseAccessToken(account);
  const response = await fetch(
    `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(account.project_id)}/messages:send`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        message: {
          token: device.fcm_token,
          notification: { title, body, ...(image ? { image } : {}) },
          data: { type: "offer", route },
          android: {
            priority: "HIGH",
            notification: { channel_id: "order_updates" },
          },
        },
      }),
      signal: AbortSignal.timeout(12000),
    },
  );
  if (response.ok) return "sent";
  const responseBody = await response.json().catch(() => null);
  const unregistered = responseBody?.error?.status === "UNREGISTERED" ||
    responseBody?.error?.details?.some?.((detail: { errorCode?: string }) => detail?.errorCode === "UNREGISTERED");
  if (unregistered) return "invalid";
  throw new Error(`FCM_HTTP_${response.status}`);
}


Deno.serve(async (req) => {
  const expected = Deno.env.get("STUDIO_NOTIFICATION_WORKER_SECRET");
  if (req.method !== "POST" || !expected || expected.length < 32 ||
    !constantTimeSecretMatch(req.headers.get("x-studio-worker") ?? "", expected)) {
    return pushJson({ error: "Access denied." }, 403);
  }
  try {
    const account = await getFirebaseServiceAccount();
    const admin = createPushAdminClient();
    const { data: job, error } = await admin.rpc("claim_studio_notification");
    if (error) throw new Error("CLAIM_FAILED");
    if (!job) return pushJson({ claimed: false });
    let sent = 0;
    let failed = 0;
    const devices = job.devices as DeviceToken[];
    if (devices.length) await getFirebaseAccessToken(account);
    for (let i = 0; i < devices.length; i += 25) {
      const outcomes = await Promise.allSettled(devices.slice(i, i+25).map((d) =>
        sendFcm(account,d,job.title,job.body,job.route,job.image ?? undefined)));
      for (const result of outcomes) {
        if (result.status === "fulfilled" && result.value === "sent") sent++;
        else failed++;
      }
    }
    const status = failed ? (sent ? "partial" : "failed") : "completed";
    const { error: finishError } = await admin.from("studio_notification_campaigns")
      .update({ status, sent_count: sent, failed_count: failed, finished_at: new Date().toISOString() })
      .eq("id",job.id).eq("status","sending");
    if (finishError) throw new Error("RESULT_NOT_RECORDED");
    return pushJson({ claimed: true });
  } catch (error) {
    console.error("[studio-notifications] Job could not be completed.",error instanceof Error ? error.message : "unknown");
    return pushJson({ error: "Worker failed." },500);
  }
});
