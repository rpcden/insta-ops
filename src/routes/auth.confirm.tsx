import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/auth/confirm")({
  head: () => ({
    meta: [{ title: "Email confirmed — InstaOps Manager" }],
  }),
  component: ConfirmPage,
});

function ConfirmPage() {
  const [status, setStatus] = useState<"working" | "ok" | "error">("working");

  useEffect(() => {
    void (async () => {
      try {
        const href = window.location.href;
        if (href.includes("access_token") || href.includes("code=")) {
          const { error } = await supabase.auth.exchangeCodeForSession(href);
          if (error) throw error;
        }
        setStatus("ok");
      } catch {
        setStatus("error");
      }
    })();
  }, []);

  return (
    <div className="hero-glow flex min-h-screen flex-col items-center justify-center px-6 text-center">
      {status === "working" && <p className="text-sm text-muted-foreground">Confirming your email…</p>}
      {status === "ok" && (
        <>
          <h1 className="text-2xl font-semibold">Email verified</h1>
          <p className="mt-2 max-w-sm text-sm text-muted-foreground">
            Thanks for verifying. An Admin still needs to approve your InstaOps access before you can use the app.
          </p>
          <Link to="/auth" className="mt-6 text-sm font-medium text-primary">
            Sign in
          </Link>
        </>
      )}
      {status === "error" && (
        <>
          <h1 className="text-2xl font-semibold">Link expired or invalid</h1>
          <p className="mt-2 text-sm text-muted-foreground">Request a new confirmation email by signing in again.</p>
          <Link to="/auth" className="mt-6 text-sm font-medium text-primary">
            Sign in
          </Link>
        </>
      )}
    </div>
  );
}
