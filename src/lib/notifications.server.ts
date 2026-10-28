import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/require-supabase-auth.server";
import type { DatabaseWithNotifications, NotificationAudience } from "@/lib/notifications-db";
import { deliverNotifications, notifySignupRequestReviewers } from "@/lib/notifications-dispatch.server";
import type { SupabaseClient } from "@supabase/supabase-js";

async function adminClient(): Promise<SupabaseClient<DatabaseWithNotifications>> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as SupabaseClient<DatabaseWithNotifications>;
}

async function assertAdmin(supabase: SupabaseClient<DatabaseWithNotifications>, userId: string) {
  const { data, error } = await supabase.rpc("has_role", { _user_id: userId, _role: "admin" });
  if (error || !data) throw new Error("Forbidden");
}

export const registerPushDeviceTokenFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: { token: string; platform: "android" | "ios" | "web"; deviceKey?: string }) => {
    if (!data?.token?.trim()) throw new Error("token is required");
    if (!["android", "ios", "web"].includes(data.platform)) throw new Error("Invalid platform");
    return data;
  })
  .handler(async ({ context, data }) => {
    const supabase = context.supabase as SupabaseClient<DatabaseWithNotifications>;
    const { data: id, error } = await supabase.rpc("register_push_device_token", {
      _token: data.token.trim(),
      _platform: data.platform,
      _device_key: data.deviceKey?.trim() || "default",
    });
    if (error) throw new Error(error.message);
    return { id };
  });

export const unregisterPushDeviceTokenFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: { token?: string; deviceKey?: string }) => data ?? {})
  .handler(async ({ context, data }) => {
    const supabase = context.supabase as SupabaseClient<DatabaseWithNotifications>;
    const args: { _token?: string; _device_key?: string } = {};
    if (data.token?.trim()) args._token = data.token.trim();
    if (data.deviceKey?.trim()) args._device_key = data.deviceKey.trim();
    const { error } = await supabase.rpc("unregister_push_device_token", args);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export type SendBroadcastInput = {
  title: string;
  body: string;
  audience: NotificationAudience;
  userIds?: string[];
};

export const sendAdminNotificationFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: SendBroadcastInput) => {
    if (!data?.title?.trim()) throw new Error("title is required");
    if (!data?.body?.trim()) throw new Error("body is required");
    if (!["all_active", "admins", "managers", "individual"].includes(data.audience)) {
      throw new Error("Invalid audience");
    }
    if (data.audience === "individual" && (!data.userIds || data.userIds.length === 0)) {
      throw new Error("Select at least one user");
    }
    return data;
  })
  .handler(async ({ context, data }) => {
    const supabase = context.supabase as SupabaseClient<DatabaseWithNotifications>;
    await assertAdmin(supabase, context.userId);

    const broadcastArgs: {
      _title: string;
      _body: string;
      _audience: NotificationAudience;
      _user_ids?: string[] | null;
    } = {
      _title: data.title.trim(),
      _body: data.body.trim(),
      _audience: data.audience,
    };
    if (data.audience === "individual") broadcastArgs._user_ids = data.userIds ?? [];
    const { data: rows, error } = await supabase.rpc("create_admin_notification_broadcast", broadcastArgs);
    if (error) throw new Error(error.message);

    const row = Array.isArray(rows) ? rows[0] : rows;
    const broadcastId = (row as { broadcast_id?: string })?.broadcast_id;
    const recipientIds = (row as { recipient_ids?: string[] })?.recipient_ids ?? [];
    if (!broadcastId) throw new Error("Broadcast not created");

    const admin = await adminClient();
    const summary = await deliverNotifications(admin, {
      recipientUserIds: recipientIds,
      title: data.title.trim(),
      body: data.body.trim(),
      kind: "admin_broadcast",
      deepLink: "/notifications",
      broadcastId,
      dedupeKey: `broadcast:${broadcastId}`,
    });

    return {
      broadcastId,
      recipientCount: recipientIds.length,
      ...summary,
      pushDiagnostics: {
        fcmConfigured: summary.fcmConfigured,
        activeDeviceTokens: summary.activeDeviceTokens,
        recipientsWithDeviceTokens: summary.recipientsWithDeviceTokens,
        pushSkippedNotConfigured: summary.pushSkippedNotConfigured,
      },
    };
  });

/** Internal webhook for new signup requests (configure Supabase Database Webhook). */
export const signupRequestNotifyWebhookFn = createServerFn({ method: "POST" })
  .validator((data: { secret: string; signupRequestId: string; fullName?: string }) => {
    if (!data?.secret || !data.signupRequestId) throw new Error("Invalid payload");
    return data;
  })
  .handler(async ({ data }) => {
    const expected = process.env["NOTIFICATION_WEBHOOK_SECRET"];
    if (!expected || data.secret !== expected) throw new Error("Forbidden");

    const admin = await adminClient();
    const summary = await notifySignupRequestReviewers(
      admin,
      data.signupRequestId,
      data.fullName?.trim() || "Applicant",
    );
    return { ok: true, ...summary };
  });

export async function dispatchSignupOutcomeNotification(options: {
  userId: string;
  outcome: "approved" | "rejected";
  rejectionReason?: string | null;
}) {
  const admin = await adminClient();
  const title = options.outcome === "approved" ? "Signup approved" : "Signup not approved";
  const body =
    options.outcome === "approved"
      ? "Your InstaOps access was approved. Sign in to continue."
      : options.rejectionReason?.trim()
        ? `Your signup request was not approved. ${options.rejectionReason.trim()}`
        : "Your signup request was not approved.";

  return deliverNotifications(admin, {
    recipientUserIds: [options.userId],
    title,
    body,
    kind: options.outcome === "approved" ? "signup_approved" : "signup_rejected",
    deepLink: options.outcome === "approved" ? "/home" : "/onboarding/pending",
    dedupeKey: `signup_outcome:${options.userId}:${options.outcome}`,
  });
}
