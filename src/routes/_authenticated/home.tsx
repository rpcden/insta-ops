import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Search, Plus, Bell, ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Chip } from "@/components/ops/Chip";
import { supabase } from "@/integrations/supabase/client";
import { useQueryClient } from "@tanstack/react-query";
import {
  ACCOUNT_STATUS, ADS_STATUS, FUNDING_STATUS, ROLE_LABEL, timeAgo,
  useAccounts, useFunding, useMe, usePeople, type AccountStatus,
} from "@/lib/ops";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/home")({
  head: () => ({
    meta: [
      { title: "Accounts — InstaOps Manager" },
      { name: "description", content: "Your assigned Instagram accounts and their live statuses." },
      { property: "og:title", content: "Accounts — InstaOps Manager" },
      { property: "og:description", content: "Your assigned Instagram accounts and their live statuses." },
    ],
  }),
  component: HomePage,
});

function HomePage() {
  const me = useMe();
  const people = usePeople();
  const accounts = useAccounts();
  const funding = useFunding();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<AccountStatus | "all" | "issues">("all");

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (accounts.data ?? []).filter((a) => {
      if (filter === "issues" && ["perfect", "working"].includes(a.account_status)) return false;
      if (filter !== "all" && filter !== "issues" && a.account_status !== filter) return false;
      if (!s) return true;
      return (
        a.username.toLowerCase().includes(s) ||
        a.internal_id.toLowerCase().includes(s) ||
        (people.data?.name(a.employee_id).toLowerCase().includes(s) ?? false)
      );
    });
  }, [accounts.data, q, filter, people.data]);

  const all = accounts.data ?? [];
  const issues = all.filter((a) => !["perfect", "working"].includes(a.account_status)).length;
  const canHandle = me.data?.isAdmin || me.data?.has("funding_manager");
  const pending = (funding.data ?? []).filter((r) => r.status === "pending");
  const firstName = (me.data?.profile?.full_name || me.data?.email || "").split(/[ @]/)[0];

  return (
    <div>
      <header className="hero-glow px-4 pt-6 pb-4">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs text-muted-foreground">
              {(me.data?.roles ?? []).map((r) => ROLE_LABEL[r]).join(" · ") || "…"}
            </p>
            <h1 className="text-2xl font-semibold">Hi, {firstName || "there"}</h1>
          </div>
          {me.data?.isAdmin && <AddAccount />}
        </div>
        <div className="mt-4 grid grid-cols-3 gap-2">
          <Stat label="Accounts" value={all.length} />
          <Stat label="Need attention" value={issues} tone="text-warn" />
          <Stat label="Fund requests" value={pending.length} tone="text-info" />
        </div>
        {pending.length > 0 && (
          <Link to="/funding" className="card-surface mt-3 flex items-center gap-3 p-3">
            <span className="chip-warn flex h-9 w-9 items-center justify-center rounded-full"><Bell className="h-4 w-4" /></span>
            <div className="flex-1 text-sm">
              <p className="font-semibold">{pending.length} pending funding request{pending.length > 1 ? "s" : ""}</p>
              <p className="text-xs text-muted-foreground">{canHandle ? "Waiting for your review" : "Awaiting funding manager"}</p>
            </div>
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          </Link>
        )}
      </header>

      <div className="sticky top-0 z-30 bg-background/95 px-4 pt-2 pb-2 backdrop-blur">
        <div className="relative">
          <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search username, ID or employee" className="h-11 rounded-xl bg-surface pl-9" />
        </div>
        <div className="-mx-4 mt-2 flex gap-1.5 overflow-x-auto px-4 pb-1">
          {(["all", "issues", ...Object.keys(ACCOUNT_STATUS)] as const).map((k) => (
            <button
              key={k}
              onClick={() => setFilter(k as typeof filter)}
              className={cn(
                "shrink-0 rounded-full border px-3 py-1 text-xs font-medium",
                filter === k ? "border-primary bg-primary text-primary-foreground" : "bg-surface text-muted-foreground",
              )}
            >
              {k === "all" ? "All" : k === "issues" ? "Issues" : ACCOUNT_STATUS[k as AccountStatus][0]}
            </button>
          ))}
        </div>
      </div>

      <ul className="space-y-2 px-4 pt-2">
        {accounts.isLoading && <li className="py-10 text-center text-sm text-muted-foreground">Loading accounts…</li>}
        {!accounts.isLoading && list.length === 0 && (
          <li className="py-10 text-center text-sm text-muted-foreground">
            {all.length === 0 ? "No accounts assigned to you yet." : "No matches."}
          </li>
        )}
        {list.map((a) => (
          <li key={a.id}>
            <Link to="/accounts/$id" params={{ id: a.id }} className="card-surface flex items-center gap-3 p-3 active:scale-[0.99]">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent font-display text-sm font-semibold text-primary">
                {a.username.slice(0, 2).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="truncate font-semibold">@{a.username}</p>
                  <span className="shrink-0 text-[11px] text-muted-foreground">{a.internal_id}</span>
                </div>
                <p className="truncate text-xs text-muted-foreground">
                  {people.data?.name(a.employee_id)} · {timeAgo(a.updated_at)}
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  <Chip tone={ACCOUNT_STATUS[a.account_status][1]}>{ACCOUNT_STATUS[a.account_status][0]}</Chip>
                  <Chip tone={ADS_STATUS[a.ads_status][1]}>{ADS_STATUS[a.ads_status][0]}</Chip>
                  <Chip tone={FUNDING_STATUS[a.funding_status][1]}>{FUNDING_STATUS[a.funding_status][0]}</Chip>
                </div>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <div className="card-surface p-3">
      <p className={cn("font-display text-xl font-semibold", tone)}>{value}</p>
      <p className="text-[11px] text-muted-foreground">{label}</p>
    </div>
  );
}

function AddAccount() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [iid, setIid] = useState("");
  const [user, setUser] = useState("");
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const username = user.trim().replace(/^@/, "");
    if (!/^[A-Za-z0-9._]{1,60}$/.test(username)) return toast.error("Invalid username");
    const { error } = await supabase.from("ig_accounts").insert({
      internal_id: iid.trim(),
      username,
      profile_url: `https://instagram.com/${username}`,
    });
    if (error) return toast.error(error.message);
    toast.success("Account added");
    qc.invalidateQueries({ queryKey: ["accounts"] });
    setOpen(false); setIid(""); setUser("");
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="icon" className="h-11 w-11 rounded-full" aria-label="Add account"><Plus /></Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>New Instagram account</DialogTitle></DialogHeader>
        <form onSubmit={save} className="space-y-3">
          <Input required maxLength={40} placeholder="Internal ID (e.g. IG-1013)" value={iid} onChange={(e) => setIid(e.target.value)} className="h-11" />
          <Input required maxLength={60} placeholder="Instagram username" value={user} onChange={(e) => setUser(e.target.value)} className="h-11" />
          <Button type="submit" className="h-11 w-full">Add account</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
