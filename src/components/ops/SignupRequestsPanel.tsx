import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { decideSignupRequestFn } from "@/lib/signup-requests.server";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";

type SignupRequestRow = {
  id: string;
  user_id: string;
  email: string;
  full_name: string;
  status: string;
  email_verified_at: string | null;
  email_confirmed: boolean;
  created_at: string;
  reviewed_at: string | null;
  rejection_reason: string | null;
};

function statusChip(status: string) {
  if (status === "approved") return "chip-good";
  if (status === "rejected") return "chip-bad";
  return "chip-warn";
}

export function SignupRequestsPanel({ selfId }: { selfId: string }) {
  const qc = useQueryClient();
  const [pendingDecision, setPendingDecision] = useState<{
    id: string;
    decision: "approve" | "reject";
    label: string;
  } | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const deciding = useRef(false);

  const requests = useQuery({
    queryKey: ["signup-requests"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("list_signup_requests_for_reviewer");
      if (error) throw error;
      return (data ?? []) as SignupRequestRow[];
    },
    refetchInterval: 30_000,
  });

  async function confirmDecision() {
    if (!pendingDecision || deciding.current) return;
    deciding.current = true;
    const { id, decision } = pendingDecision;
    setBusyId(id);
    try {
      const result = await decideSignupRequestFn({
        data: {
          requestId: id,
          decision,
          rejectionReason: decision === "reject" ? rejectReason.trim() || null : null,
        },
      });
      toast.success(
        decision === "approve"
          ? `Approved${result.emailSent ? " and notified by email" : ""}.`
          : `Rejected${result.emailSent ? " and notified by email" : ""}.`,
      );
      setPendingDecision(null);
      setRejectReason("");
      await qc.invalidateQueries({ queryKey: ["signup-requests"] });
      await qc.invalidateQueries({ queryKey: ["people"] });
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      deciding.current = false;
      setBusyId(null);
    }
  }

  const rows = requests.data ?? [];

  return (
    <section className="card-surface space-y-3 p-4">
      <h2 className="text-sm font-semibold text-muted-foreground">Signup requests</h2>
      <p className="text-[11px] text-muted-foreground">
        Approve verified signups to grant Employee access. Rejections stay blocked from app data.
      </p>
      {requests.isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
      {requests.error && (
        <p className="text-sm text-destructive">{(requests.error as Error).message}</p>
      )}
      {!requests.isLoading && rows.length === 0 && (
        <p className="text-sm text-muted-foreground">No signup requests yet.</p>
      )}
      <ul className="space-y-3">
        {rows.map((r) => {
          const isPending = r.status === "pending";
          const isSelf = r.user_id === selfId;
          const verified = r.email_confirmed || !!r.email_verified_at;
          return (
            <li key={r.id} className="space-y-2 border-b pb-3 last:border-0 last:pb-0">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{r.full_name || "—"}</p>
                  <p className="truncate text-[11px] text-muted-foreground">{r.email}</p>
                  <p className="mt-1 text-[10px] text-muted-foreground">
                    Requested {new Date(r.created_at).toLocaleString()}
                  </p>
                </div>
                <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize", statusChip(r.status))}>
                  {r.status}
                </span>
              </div>
              <p className="text-[11px]">
                Email verified:{" "}
                <span className={verified ? "text-emerald-400" : "text-amber-400"}>
                  {verified ? "Yes" : "No"}
                </span>
              </p>
              {r.rejection_reason && (
                <p className="text-[11px] text-muted-foreground">Reason: {r.rejection_reason}</p>
              )}
              {isPending && (
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    className="rounded-xl"
                    disabled={!verified || isSelf || busyId === r.id}
                    onClick={() =>
                      setPendingDecision({
                        id: r.id,
                        decision: "approve",
                        label: r.full_name || r.email,
                      })
                    }
                  >
                    Approve
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="rounded-xl"
                    disabled={isSelf || busyId === r.id}
                    onClick={() => {
                      setRejectReason("");
                      setPendingDecision({
                        id: r.id,
                        decision: "reject",
                        label: r.full_name || r.email,
                      });
                    }}
                  >
                    Reject
                  </Button>
                  {isSelf && (
                    <span className="text-[10px] text-muted-foreground">You cannot review your own request.</span>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <AlertDialog open={!!pendingDecision} onOpenChange={(open) => !open && setPendingDecision(null)}>
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingDecision?.decision === "approve" ? "Approve signup?" : "Reject signup?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDecision?.decision === "approve"
                ? `Grant Employee access to ${pendingDecision.label}. This cannot be undone from this screen except by changing their role.`
                : `Decline access for ${pendingDecision?.label}. They will remain unable to use InstaOps.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {pendingDecision?.decision === "reject" && (
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">Rejection reason (optional)</label>
              <Textarea
                value={rejectReason}
                maxLength={1000}
                onChange={(e) => setRejectReason(e.target.value)}
                className="min-h-[80px] rounded-xl"
                placeholder="Optional message included in the rejection email"
              />
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl">Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="rounded-xl"
              onClick={(e) => {
                e.preventDefault();
                void confirmDecision();
              }}
              disabled={!!busyId}
            >
              {busyId ? "Submitting…" : "Confirm"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
