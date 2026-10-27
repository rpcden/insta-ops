import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { authRedirectBase, validateEmail, validateFullName, validatePasswordPair } from "@/lib/auth-password";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/auth/signup")({
  head: () => ({
    meta: [{ title: "Sign up — InstaOps Manager" }],
  }),
  component: SignUpPage,
});

function SignUpPage() {
  const navigate = useNavigate();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const nameErr = validateFullName(fullName);
    if (nameErr) return toast.error(nameErr);
    const emailErr = validateEmail(email);
    if (emailErr) return toast.error(emailErr);
    const pwErr = validatePasswordPair(password, confirm);
    if (pwErr) return toast.error(pwErr);

    setBusy(true);
    try {
      const redirectTo = `${authRedirectBase()}/auth/confirm`;
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          emailRedirectTo: redirectTo,
          data: {
            full_name: fullName.trim(),
            signup_intent: "pending_approval",
          },
        },
      });
      if (error) throw error;
      if (data.user?.identities?.length === 0) {
        toast.error("An account with this email may already exist. Try signing in or reset your password.");
        return;
      }
      setDone(true);
      await supabase.auth.signOut();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="hero-glow flex min-h-screen flex-col justify-center px-6 py-10">
        <div className="mx-auto w-full max-w-sm text-center">
          <h1 className="text-2xl font-semibold">Check your email</h1>
          <p className="mt-3 text-sm text-muted-foreground">
            We sent a verification link to <span className="font-medium text-foreground">{email.trim()}</span>.
            Verifying your email does not grant InstaOps access — an Admin must approve your request after you verify.
          </p>
          <Button className="mt-8 h-12 w-full rounded-xl" onClick={() => navigate({ to: "/auth" })}>
            Back to sign in
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="hero-glow flex min-h-screen flex-col justify-center px-6 py-10">
      <div className="mx-auto w-full max-w-sm">
        <img src="/icon-192.png" alt="InstaOps" width={56} height={56} className="mb-6 rounded-2xl" />
        <h1 className="text-3xl font-semibold">Sign up</h1>
        <p className="mt-1 text-sm text-muted-foreground">Request access to InstaOps as an Employee.</p>

        <form onSubmit={submit} className="mt-8 space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="name">Full name</Label>
            <Input
              id="name"
              required
              autoComplete="name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="h-12 rounded-xl"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="h-12 rounded-xl"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pw">Password</Label>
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
            {busy ? "Creating account…" : "Create account"}
          </Button>
        </form>
        <p className="mt-6 text-center text-sm text-muted-foreground">
          Already have an account?{" "}
          <Link to="/auth" className="font-medium text-primary">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
