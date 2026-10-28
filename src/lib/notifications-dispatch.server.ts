import type { SupabaseClient } from "@supabase/supabase-js";
import type { DatabaseWithNotifications } from "@/lib/notifications-db";
import { isFcmConfigured, sendFcmToDevice } from "@/lib/fcm.server";

export type NotificationKind = "admin_broadcast" | "signup_request" | "signup_approved" | "signup_rejected";

type AdminSupabase = SupabaseClient<DatabaseWithNotifications>;

type DeliverInput = {
  recipientUserIds: string[];
  title: string;
  body: string;
  kind: NotificationKind;
  deepLink?: string | null;
  broadcastId?: string | null;
  dedupeKey?: string | null;
};

export type DeliverSummary = {
  inboxCreated: number;
  pushAttempted: number;
  pushAccepted: number;
  pushErrors: number;
  pushSkippedNotConfigured: number;
  invalidTokens: number;
  /** Active (non-invalidated) device tokens among recipients before send. */
  activeDeviceTokens: number;
  /** Recipients with at least one active token. */
  recipientsWithDeviceTokens: number;
  fcmConfigured: boolean;
  lastError?: string;
};

/** Creates inbox rows (with dedupe) and attempts FCM delivery. Uses service-role client. */
export async function deliverNotifications(
  supabaseAdmin: AdminSupabase,
  input: DeliverInput,
): Promise<DeliverSummary> {
  const fcmConfigured = isFcmConfigured();
  const summary: DeliverSummary = {
    inboxCreated: 0,
    pushAttempted: 0,
    pushAccepted: 0,
    pushErrors: 0,
    pushSkippedNotConfigured: 0,
    invalidTokens: 0,
    activeDeviceTokens: 0,
    recipientsWithDeviceTokens: 0,
    fcmConfigured,
  };

  const uniqueRecipients = [...new Set(input.recipientUserIds.filter(Boolean))];
  if (uniqueRecipients.length === 0) return summary;

  const { data: recipientTokens, error: recipientTokenErr } = await supabaseAdmin
    .from("push_device_tokens")
    .select("id, user_id")
    .in("user_id", uniqueRecipients)
    .is("invalidated_at", null);

  if (recipientTokenErr) {
    summary.lastError = recipientTokenErr.message;
  } else if (recipientTokens?.length) {
    summary.activeDeviceTokens = recipientTokens.length;
    summary.recipientsWithDeviceTokens = new Set(recipientTokens.map((t) => t.user_id)).size;
  }

  if (!fcmConfigured && summary.activeDeviceTokens > 0) {
    summary.lastError = "FIREBASE_SERVICE_ACCOUNT_JSON not configured on server";
    console.warn(
      `[notifications] FCM skipped: ${summary.activeDeviceTokens} device token(s) but Firebase sender not configured`,
    );
  } else if (summary.activeDeviceTokens === 0) {
    console.info(
      `[notifications] FCM: 0 active device tokens for ${uniqueRecipients.length} recipient(s) — inbox only`,
    );
  }

  const notificationIds: { userId: string; notificationId: string }[] = [];

  for (const userId of uniqueRecipients) {
    if (input.dedupeKey) {
      const { data: existing } = await supabaseAdmin
        .from("user_notifications")
        .select("id")
        .eq("user_id", userId)
        .eq("dedupe_key", input.dedupeKey)
        .maybeSingle();
      if (existing?.id) {
        notificationIds.push({ userId, notificationId: existing.id });
        continue;
      }
    }

    const { data: inserted, error } = await supabaseAdmin
      .from("user_notifications")
      .insert({
        user_id: userId,
        broadcast_id: input.broadcastId ?? null,
        kind: input.kind,
        title: input.title,
        body: input.body,
        deep_link: input.deepLink ?? null,
        dedupe_key: input.dedupeKey ?? null,
      })
      .select("id")
      .single();

    if (error) {
      if (/duplicate|unique/i.test(error.message) && input.dedupeKey) {
        const { data: row } = await supabaseAdmin
          .from("user_notifications")
          .select("id")
          .eq("user_id", userId)
          .eq("dedupe_key", input.dedupeKey)
          .maybeSingle();
        if (row?.id) notificationIds.push({ userId, notificationId: row.id });
        continue;
      }
      summary.lastError = error.message;
      summary.pushErrors++;
      continue;
    }
    summary.inboxCreated++;
    notificationIds.push({ userId, notificationId: inserted.id });
  }

  for (const { userId, notificationId } of notificationIds) {
    const { data: tokens, error: tokenErr } = await supabaseAdmin
      .from("push_device_tokens")
      .select("id, token")
      .eq("user_id", userId)
      .is("invalidated_at", null);

    if (tokenErr) {
      summary.lastError = tokenErr.message;
      continue;
    }
    if (!tokens?.length) continue;

    for (const row of tokens) {
      summary.pushAttempted++;
      const result = await sendFcmToDevice({
        token: row.token,
        title: input.title,
        body: input.body,
        data: {
          kind: input.kind,
          notificationId,
          deepLink: input.deepLink ?? "/notifications",
        },
      });

      const fcmStatus =
        result.status === "accepted"
          ? "accepted"
          : result.status === "skipped"
            ? "skipped"
            : result.invalidToken
              ? "invalid_token"
              : "error";

      if (result.status === "accepted") summary.pushAccepted++;
      else if (result.status === "skipped") {
        summary.pushSkippedNotConfigured++;
        if (result.errorMessage) summary.lastError = result.errorMessage;
      } else summary.pushErrors++;
      if (result.invalidToken) {
        summary.invalidTokens++;
        await supabaseAdmin
          .from("push_device_tokens")
          .update({ invalidated_at: new Date().toISOString() })
          .eq("id", row.id);
      }
      if (result.errorMessage) summary.lastError = result.errorMessage;

      await supabaseAdmin.from("notification_push_attempts").insert({
        user_notification_id: notificationId,
        broadcast_id: input.broadcastId ?? null,
        device_token_id: row.id,
        user_id: userId,
        fcm_status: fcmStatus,
        fcm_message_id: result.messageId ?? null,
        error_code: result.errorCode ?? null,
        error_message: result.errorMessage ?? null,
      });
    }
  }

  if (input.broadcastId) {
    await supabaseAdmin
      .from("notification_broadcasts")
      .update({
        inbox_created_count: summary.inboxCreated,
        push_attempted_count: summary.pushAttempted,
        push_accepted_count: summary.pushAccepted,
        push_error_count: summary.pushErrors,
        last_error: summary.lastError ?? null,
      })
      .eq("id", input.broadcastId);
  }

  return summary;
}

export async function notifySignupRequestReviewers(
  supabaseAdmin: AdminSupabase,
  signupRequestId: string,
  applicantName: string,
): Promise<DeliverSummary> {
  const { data: reviewerIds, error } = await supabaseAdmin.rpc("signup_request_reviewer_ids");
  if (error) throw new Error(error.message);
  const ids = (reviewerIds as string[] | null) ?? [];
  return deliverNotifications(supabaseAdmin, {
    recipientUserIds: ids,
    title: "New signup request",
    body: `${applicantName || "Someone"} requested access to InstaOps.`,
    kind: "signup_request",
    deepLink: "/profile",
    dedupeKey: `signup_request:${signupRequestId}`,
  });
}
