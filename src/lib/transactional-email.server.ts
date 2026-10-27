type SendResult = { sent: boolean; skipped?: boolean; error?: string };

function emailFromAddress(): string | undefined {
  return process.env["INSTAOPS_EMAIL_FROM"] ?? process.env["SMTP_FROM"] ?? process.env["RESEND_FROM"];
}

/** Sends transactional mail via Resend when RESEND_API_KEY is configured (typical Supabase SMTP setup). */
export async function sendTransactionalEmail(to: string, subject: string, text: string): Promise<SendResult> {
  const apiKey = process.env["RESEND_API_KEY"];
  const from = emailFromAddress();
  if (!apiKey || !from) {
    console.warn("[email] Skipped send (missing RESEND_API_KEY or INSTAOPS_EMAIL_FROM):", subject, to);
    return { sent: false, skipped: true };
  }

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from, to: [to], subject, text }),
    });
    if (!res.ok) {
      const body = await res.text();
      console.error("[email] Resend error:", res.status, body);
      return { sent: false, error: body || res.statusText };
    }
    return { sent: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[email] Send failed:", message);
    return { sent: false, error: message };
  }
}

export function signupApprovalEmailText(): string {
  return "Your InstaOps signup request has been approved. You can now sign in.";
}

export function signupRejectionEmailText(reason?: string | null): string {
  const base =
    "Thank you for your interest in InstaOps. Your signup request was not approved at this time.";
  if (reason?.trim()) {
    return `${base}\n\nReason: ${reason.trim()}`;
  }
  return base;
}
