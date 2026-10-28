/**
 * Supabase Edge Function — invoke from a Database Webhook on public.signup_requests INSERT.
 * Forwards to the InstaOps server webhook (TanStack server function) so FCM + inbox stay in one place.
 *
 * Secrets (Supabase Dashboard → Edge Functions):
 * - NOTIFICATION_WEBHOOK_SECRET (same as host env)
 * - INSTAOPS_NOTIFICATION_WEBHOOK_URL (full POST URL for signupRequestNotifyWebhookFn)
 */
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

type WebhookPayload = {
  type: "INSERT";
  table: string;
  record: {
    id: string;
    full_name?: string;
  };
};

Deno.serve(async (req) => {
  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  const secret = Deno.env.get("NOTIFICATION_WEBHOOK_SECRET");
  const target = Deno.env.get("INSTAOPS_NOTIFICATION_WEBHOOK_URL");
  if (!secret || !target) {
    return new Response(JSON.stringify({ error: "Missing function secrets" }), { status: 500 });
  }

  let payload: WebhookPayload;
  try {
    payload = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON" }), { status: 400 });
  }

  if (payload.table !== "signup_requests" || payload.type !== "INSERT" || !payload.record?.id) {
    return new Response(JSON.stringify({ skipped: true }), { status: 200 });
  }

  const res = await fetch(target, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      secret,
      signupRequestId: payload.record.id,
      fullName: payload.record.full_name ?? "",
    }),
  });

  const text = await res.text();
  return new Response(text, { status: res.status, headers: { "Content-Type": "application/json" } });
});
