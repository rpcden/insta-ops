import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { useActionLock } from "@/lib/use-action-lock";
import { unregisterPushOnSignOut } from "@/hooks/use-push-notifications";

export const Route = createFileRoute("/_authenticated/onboarding/pending")({
  head: () => ({
    meta: [{ title: "Pending approval — InstaOps Manager" }],
  }),
  component: PendingPage,
});

function PendingPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { busy: resubmitting, run: runResubmit } = useActionLock();

  const request = useQuery({
    queryKey: ["my-signup-request"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_my_signup_request");
      if (error) throw error;
      return (data ?? [])[0] ?? null;
    },
    refetchInterval: 20_000,
  });

  async function signOut() {
    await unregisterPushOnSignOut();
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  async function resubmit() {
    await runResubmit(async () => {
      const { error } = await supabase.rpc("resubmit_signup_request");
      if (error) {
        toast.error(error.message);
        return;
      }
      toast.success("Request submitted again for review.");
      await qc.invalidateQueries({ queryKey: ["my-signup-request"] });
    });
  }

  const row = request.data;
  const status = row?.status ?? "pending";
  const verified = row?.email_confirmed || !!row?.email_verified_at;

  useEffect(() => {
    if (status === "approved") {
      navigate({ to: "/home", replace: true });
    }
  }, [status, navigate]);

  return (
    <div className="hero-glow flex min-h-screen flex-col justify-center px-6 py-10">
      <div className="mx-auto w-full max-w-md space-y-4 text-center">
        <img src="/icon-192.png" alt="" width={56} height={56} className="mx-auto rounded-2xl" />
        {status === "pending" && (
          <>
            <h1 className="text-2xl font-semibold">Awaiting approval</h1>
            <p className="text-sm text-muted-foreground">
              {verified
                ? "Your email is verified. An Admin or authorized Manager will review your signup request."
                : "Verify your email from the message we sent you, then wait for an Admin to approve your access."}
            </p>
          </>
        )}
        {status === "rejected" && (
          <>
            <h1 className="text-2xl font-semibold">Request not approved</h1>
            <p className="text-sm text-muted-foreground">
              {row?.rejection_reason
                ? row.rejection_reason
                : "Your signup request was declined. You can submit a new request for review."}
            </p>
            <Button className="mt-2 h-11 rounded-xl" disabled={resubmitting} onClick={() => void resubmit()}>
              {resubmitting ? "Submitting…" : "Request again"}
            </Button>
          </>
        )}
        {status === "approved" && (
          <p className="text-sm text-muted-foreground">Your request was approved — loading your workspace…</p>
        )}
        <Button variant="secondary" className="h-11 w-full rounded-xl" onClick={() => void signOut()}>
          Sign out
        </Button>
      </div>
    </div>
  );
}
