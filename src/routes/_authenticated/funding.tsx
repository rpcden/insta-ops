import { createFileRoute, Link } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { Check, X, BadgeDollarSign } from "lucide-react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ops/Chip";
import { REQUEST_STATUS, timeAgo, useAccounts, useFunding, useMe, usePeople, type FundingRequest, type RequestStatus } from "@/lib/ops";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/funding")({
  head: () => ({
    meta: [
      { title: "Funding — InstaOps Manager" },
      { name: "description", content: "Funding request queue: approve, reject and mark requests funded." },
      { property: "og:title", content: "Funding — InstaOps Manager" },
      { property: "og:description", content: "Funding request queue: approve, reject and mark requests funded." },
    ],
  }),
  component: FundingPage,
});

type Tab = "pending" | "approved" | "closed" | "mine";

function FundingPage() {
  const me = useMe();
  const funding = useFunding();
  const canHandle = !!(me.data?.isAdmin || me.data?.has("funding_manager"));
  const [tab, setTab] = useState<Tab>(canHandle ? "pending" : "mine");
  const all = funding.data ?? [];
  const list = all.filter((r) =>
    tab === "pending" ? r.status === "pending"
      : tab === "approved" ? r.status === "approved"
      : tab === "closed" ? r.status === "completed" || r.status === "rejected"
      : r.requested_by === me.data?.id,
  );
  const tabs: [Tab, string, number][] = [
    ["pending", "Pending", all.filter((r) => r.status === "pending").length],
    ["approved", "Approved", all.filter((r) => r.status === "approved").length],
    ["closed", "Closed", 0],
    ["mine", "Mine", 0],
  ];
  return (
    <div>
      <header className="hero-glow px-4 pt-6 pb-3">
        <h1 className="text-2xl font-semibold">Funding</h1>
        <p className="text-xs text-muted-foreground">
          {canHandle ? "Swipe right to approve / fund, left to reject — or use the buttons." : "Request funds from an account's page. Track them here."}
        </p>
        <div className="mt-4 flex gap-1.5 overflow-x-auto">
          {tabs.map(([k, l, n]) => (
            <button key={k} onClick={() => setTab(k)} className={cn("shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium", tab === k ? "border-primary bg-primary text-primary-foreground" : "bg-surface text-muted-foreground")}>
              {l}{n > 0 && ` · ${n}`}
            </button>
          ))}
        </div>
      </header>
      <ul className="space-y-2 px-4 pt-2">
        {funding.isLoading && <li className="py-10 text-center text-sm text-muted-foreground">Loading…</li>}
        {!funding.isLoading && list.length === 0 && <li className="py-10 text-center text-sm text-muted-foreground">Nothing here.</li>}
        {list.map((r) => <RequestCard key={r.id} r={r} canHandle={canHandle} />)}
      </ul>
    </div>
  );
}

function RequestCard({ r, canHandle }: { r: FundingRequest; canHandle: boolean }) {
  const qc = useQueryClient();
  const people = usePeople();
  const accounts = useAccounts();
  const acc = accounts.data?.find((a) => a.id === r.account_id);
  const [dx, setDx] = useState(0);
  const start = useRef<number | null>(null);
  const [busy, setBusy] = useState(false);
  const open = r.status === "pending" || r.status === "approved";
  const positive: RequestStatus = r.status === "pending" ? "approved" : "completed";

  async function act(status: RequestStatus) {
    setBusy(true);
    const { error } = await supabase.from("funding_requests").update({ status }).eq("id", r.id);
    setBusy(false);
    setDx(0);
    if (error) return toast.error(error.message);
    toast.success(`Request ${REQUEST_STATUS[status][0].toLowerCase()}`);
    qc.invalidateQueries({ queryKey: ["funding"] });
    qc.invalidateQueries({ queryKey: ["accounts"] });
  }

  const swipeable = canHandle && open && !busy;
  return (
    <li className="relative overflow-hidden rounded-2xl">
      {swipeable && (
        <div className="absolute inset-0 flex items-center justify-between px-5 text-sm font-semibold">
          <span className="chip-good rounded-full px-3 py-1">{positive === "approved" ? "Approve" : "Mark funded"}</span>
          <span className="chip-bad rounded-full px-3 py-1">Reject</span>
        </div>
      )}
      <div
        className="card-surface relative p-4 transition-transform"
        style={{ transform: `translateX(${dx}px)`, transitionDuration: start.current === null ? "200ms" : "0ms" }}
        onTouchStart={(e) => swipeable && (start.current = e.touches[0]!.clientX)}
        onTouchMove={(e) => start.current !== null && setDx(Math.max(-140, Math.min(140, e.touches[0]!.clientX - start.current)))}
        onTouchEnd={() => {
          start.current = null;
          if (dx > 100) act(positive);
          else if (dx < -100) act("rejected");
          else setDx(0);
        }}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="font-display text-xl font-semibold">${Number(r.amount).toFixed(2)}</p>
            {acc ? (
              <Link to="/accounts/$id" params={{ id: acc.id }} className="text-sm text-primary">@{acc.username} · {acc.internal_id}</Link>
            ) : <p className="text-sm text-muted-foreground">Account</p>}
          </div>
          <Chip tone={REQUEST_STATUS[r.status][1]}>{REQUEST_STATUS[r.status][0]}</Chip>
        </div>
        <p className="mt-2 text-sm">{r.reason}</p>
        <p className="mt-2 text-[11px] text-muted-foreground">
          By {people.data?.name(r.requested_by)} · {timeAgo(r.created_at)}
          {r.handled_by && ` · handled by ${people.data?.name(r.handled_by)} ${timeAgo(r.handled_at)}`}
        </p>
        {canHandle && open && (
          <div className="mt-3 flex gap-2">
            <Button size="sm" variant="secondary" disabled={busy} className="flex-1 rounded-xl" onClick={() => act("rejected")}><X className="h-4 w-4" /> Reject</Button>
            {r.status === "pending" && (
              <Button size="sm" variant="secondary" disabled={busy} className="flex-1 rounded-xl" onClick={() => act("approved")}><Check className="h-4 w-4" /> Approve</Button>
            )}
            <Button size="sm" disabled={busy} className="flex-1 rounded-xl" onClick={() => act("completed")}><BadgeDollarSign className="h-4 w-4" /> Funded</Button>
          </div>
        )}
      </div>
    </li>
  );
}
