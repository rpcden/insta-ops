import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/require-supabase-auth.server";
import {
  sendTransactionalEmail,
  signupApprovalEmailText,
  signupRejectionEmailText,
} from "@/lib/transactional-email.server";
import { dispatchSignupOutcomeNotification } from "@/lib/notifications.server";

type DecideInput = {
  requestId: string;
  decision: "approve" | "reject";
  rejectionReason?: string | null;
};

export const decideSignupRequestFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: DecideInput) => {
    if (!data?.requestId || typeof data.requestId !== "string") {
      throw new Error("requestId is required");
    }
    if (data.decision !== "approve" && data.decision !== "reject") {
      throw new Error("Invalid decision");
    }
    return data;
  })
  .handler(async ({ context, data }) => {
    const { supabase } = context;
    const { data: rows, error } = await supabase.rpc("decide_signup_request", {
      _request_id: data.requestId,
      _decision: data.decision,
      _rejection_reason: data.rejectionReason ?? null,
    });
    if (error) throw new Error(error.message);

    const row = Array.isArray(rows) ? rows[0] : rows;
    const outcome = (row as { outcome?: string })?.outcome;
    const email = (row as { recipient_email?: string })?.recipient_email;
    const name = (row as { recipient_name?: string })?.recipient_name;

    let emailSent = false;
    let emailSkipped = true;
    if (email && outcome === "approved") {
      const emailResult = await sendTransactionalEmail(
        email,
        "InstaOps signup approved",
        signupApprovalEmailText(),
      );
      emailSent = emailResult.sent;
      emailSkipped = emailResult.skipped ?? !emailResult.sent;
    } else if (email && outcome === "rejected") {
      const emailResult = await sendTransactionalEmail(
        email,
        "InstaOps signup update",
        signupRejectionEmailText(data.rejectionReason),
      );
      emailSent = emailResult.sent;
      emailSkipped = emailResult.skipped ?? !emailResult.sent;
    }

    let recipientUserId: string | undefined;
    const { data: reqRow } = await supabase
      .from("signup_requests")
      .select("user_id")
      .eq("id", data.requestId)
      .maybeSingle();
    recipientUserId = reqRow?.user_id;
    if (recipientUserId && (outcome === "approved" || outcome === "rejected")) {
      try {
        const notifyPayload: {
          userId: string;
          outcome: "approved" | "rejected";
          rejectionReason?: string | null;
        } = { userId: recipientUserId, outcome };
        if (data.decision === "reject") notifyPayload.rejectionReason = data.rejectionReason ?? null;
        await dispatchSignupOutcomeNotification(notifyPayload);
      } catch (notifyErr) {
        console.error("[notifications] signup outcome push failed:", notifyErr);
      }
    }

    return {
      outcome,
      recipientName: name ?? null,
      emailSent,
      emailSkipped,
    };
  });
