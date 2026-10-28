type ServiceAccount = {
  project_id: string;
  client_email: string;
  private_key: string;
};

let cachedToken: { accessToken: string; expiresAt: number } | undefined;

function parseServiceAccount(): ServiceAccount | null {
  const raw = process.env["FIREBASE_SERVICE_ACCOUNT_JSON"];
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as ServiceAccount;
    if (!parsed.project_id || !parsed.client_email || !parsed.private_key) return null;
    return parsed;
  } catch {
    console.error("[fcm] Invalid FIREBASE_SERVICE_ACCOUNT_JSON");
    return null;
  }
}

async function getAccessToken(sa: ServiceAccount): Promise<string | null> {
  const now = Date.now();
  if (cachedToken && cachedToken.expiresAt > now + 60_000) {
    return cachedToken.accessToken;
  }

  const header = btoa(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const iat = Math.floor(now / 1000);
  const claim = {
    iss: sa.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token",
    iat,
    exp: iat + 3600,
  };
  const payload = btoa(JSON.stringify(claim));
  const unsigned = `${header}.${payload}`;

  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToArrayBuffer(sa.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned));
  const jwt = `${unsigned}.${base64UrlEncode(sig)}`;

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt,
    }),
  });
  if (!res.ok) {
    console.error("[fcm] OAuth token error:", res.status, await res.text());
    return null;
  }
  const json = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!json.access_token) return null;
  cachedToken = {
    accessToken: json.access_token,
    expiresAt: now + (json.expires_in ?? 3600) * 1000,
  };
  return json.access_token;
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const b64 = pem.replace(/-----BEGIN PRIVATE KEY-----/, "").replace(/-----END PRIVATE KEY-----/, "").replace(/\s/g, "");
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

function base64UrlEncode(bytes: ArrayBuffer): string {
  const u8 = new Uint8Array(bytes);
  let binary = "";
  for (let i = 0; i < u8.length; i++) binary += String.fromCharCode(u8[i]!);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export type FcmSendResult = {
  status: "accepted" | "error" | "skipped";
  messageId?: string;
  errorCode?: string;
  errorMessage?: string;
  invalidToken?: boolean;
};

export async function sendFcmToDevice(options: {
  token: string;
  title: string;
  body: string;
  data?: Record<string, string>;
}): Promise<FcmSendResult> {
  const sa = parseServiceAccount();
  if (!sa) {
    return { status: "skipped", errorMessage: "FIREBASE_SERVICE_ACCOUNT_JSON not configured" };
  }

  const accessToken = await getAccessToken(sa);
  if (!accessToken) {
    return { status: "error", errorMessage: "Could not obtain FCM access token" };
  }

  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      message: {
        token: options.token,
        notification: { title: options.title, body: options.body },
        data: options.data ?? {},
        android: { priority: "HIGH" },
      },
    }),
  });

  const text = await res.text();
  if (res.ok) {
    try {
      const json = JSON.parse(text) as { name?: string };
      const messageId = json.name?.split("/").pop();
      return messageId ? { status: "accepted", messageId } : { status: "accepted" };
    } catch {
      return { status: "accepted" };
    }
  }

  let errorCode: string | undefined;
  let errorMessage = text;
  try {
    const err = JSON.parse(text) as { error?: { status?: string; message?: string } };
    errorCode = err.error?.status;
    errorMessage = err.error?.message ?? text;
  } catch {
    /* keep raw text */
  }

  const invalidToken =
    /NOT_FOUND|UNREGISTERED|INVALID_ARGUMENT|registration-token-not-registered/i.test(errorMessage) ||
    errorCode === "NOT_FOUND";

  return {
    status: "error",
    ...(errorCode ? { errorCode } : {}),
    errorMessage,
    invalidToken,
  };
}

export function isFcmConfigured(): boolean {
  return parseServiceAccount() !== null;
}
