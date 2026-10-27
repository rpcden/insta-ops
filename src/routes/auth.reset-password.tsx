import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { resolvePostAuthPath } from "@/lib/app-access";
import {
  clearPasswordRecoveryPending,
  markPasswordRecoveryPending,
  urlIndicatesPasswordRecovery,
} from "@/lib/auth-flow";
import { validatePasswordPair } from "@/lib/auth-password";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/auth/reset-password")({
  head: () => ({
    meta: [{ title: "Reset password — InstaOps Manager" }],
  }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const navigate = useNavigate();
  const [ready, setReady] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    markPasswordRecoveryPending();

    let cancelled = false;

    async function establishRecoverySession() {
      const href = window.location.href;
      if (urlIndicatesPasswordRecovery(href) || href.includes("code=") || href.includes("access_token")) {
        if (urlIndicatesPasswordRecovery(href)) {
          markPasswordRecoveryPending();
        }
        if (href.includes("code=") || href.includes("access_token")) {
          const { error } = await supabase.auth.exchangeCodeForSession(href);
          if (error) {
            toast.error(error.message);
            return;
          }
        }
      }

      const { data, error } = await supabase.auth.getSession();
      if (error) toast.error(error.message);
      if (!cancelled) setReady(!!data.session);
    }

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") {
        markPasswordRecoveryPending();
      }
      if (session && (event === "PASSWORD_RECOVERY" || event === "SIGNED_IN" || event === "INITIAL_SESSION")) {
        setReady(true);
      }
    });

    void establishRecoverySession();

    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const pwErr = validatePasswordPair(password, confirm);
    if (pwErr) return toast.error(pwErr);
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      clearPasswordRecoveryPending();
      setDone(true);
      const dest = await resolvePostAuthPath();
      toast.success("Password updated.");
      navigate({ to: dest, replace: true });
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!ready) {
    return (
      <div className="hero-glow flex min-h-screen flex-col items-center justify-center px-6 text-center">
        <p className="text-sm text-muted-foreground">Open this page from the link in your reset email.</p>
        <Link to="/auth/forgot-password" className="mt-4 text-sm text-primary">
          Request a new link
        </Link>
      </div>
    );
  }

  if (done) {
    return null;
  }

  return (
    <div className="hero-glow flex min-h-screen flex-col justify-center px-6 py-10" data-testid="reset-password-form">
      <div className="mx-auto w-full max-w-sm">
        <h1 className="text-3xl font-semibold">New password</h1>
        <p className="mt-1 text-sm text-muted-foreground">Choose a strong password for your account.</p>
        <form onSubmit={submit} className="mt-8 space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="pw">New password</Label>
            <Input
              id="pw"
              type="password"
              required
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="h-12 rounded-xl"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="confirm">Confirm password</Label>
            <Input
              id="confirm"
              type="password"
              required
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              className="h-12 rounded-xl"
            />
          </div>
          <Button type="submit" disabled={busy} className="h-12 w-full rounded-xl text-base font-semibold">
            {busy ? "Saving…" : "Update password"}
          </Button>
        </form>
      </div>
    </div>
  );
}
