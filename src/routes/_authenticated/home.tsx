import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Search, Plus } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { StatusChip } from "@/components/ops/StatusChip";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { useQueryClient } from "@tanstack/react-query";
import {
  ROLE_LABEL, timeAgo, useAccounts, useAccountStatuses, useAdsStatuses, useMe, usePeople,
  resolveAccountStatus, resolveAdsStatus, canCreateAccounts,
} from "@/lib/ops";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/home")({
  head: () => ({
    meta: [{ title: "Accounts — InstaOps Manager" }, { name: "description", content: "Instagram account inventory for InstaOps." }],
  }),
  component: HomePage,
});

const ALL = "__all";

function HomePage() {
  const me = useMe();
  const people = usePeople();
  const accounts = useAccounts(false);
  const accStatuses = useAccountStatuses();
  const adsStatuses = useAdsStatuses();
  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [employeeFilter, setEmployeeFilter] = useState(ALL);
  const [showArchived, setShowArchived] = useState(false);
  const archived = useAccounts(true);

  const all = showArchived ? (archived.data ?? []) : (accounts.data ?? []);

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return all.filter((a) => {
      if (statusFilter !== "all" && a.account_status_id !== statusFilter) return false;
      if (employeeFilter !== ALL && (a.employee_id ?? NONE) !== employeeFilter) return false;
      if (!s) return true;
      const st = resolveAccountStatus(a, accStatuses.data);
      const assignee = people.data?.name(a.employee_id) ?? "";
      return (
        a.username.toLowerCase().includes(s) ||
        a.internal_id.toLowerCase().includes(s) ||
        assignee.toLowerCase().includes(s) ||
        st.name.toLowerCase().includes(s)
      );
    });
  }, [all, q, statusFilter, employeeFilter, people.data, accStatuses.data]);

  const firstName = (me.data?.profile?.full_name || me.data?.email || "").split(/[ @]/)[0];
  const canAdd = me.data && canCreateAccounts(me.data);

  return (
    <div>
      <header className="hero-glow px-4 pt-6 pb-4">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs text-muted-foreground">
              {(me.data?.roles ?? []).map((r) => ROLE_LABEL[r]).join(" · ") || "…"}
            </p>
            <h1 className="text-2xl font-semibold">Hi, {firstName || "there"}</h1>
            <p className="text-xs text-muted-foreground">InstaOps · {all.length} accounts</p>
          </div>
          {canAdd && (
            <AddAccount statuses={accStatuses.data ?? []} ads={adsStatuses.data ?? []} employees={people.data?.employees ?? []} />
          )}
        </div>
        <div className="mt-3 flex items-center gap-2">
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
            Include archived
          </label>
        </div>
      </header>

      <div className="sticky top-0 z-30 bg-background/95 px-4 pt-2 pb-2 backdrop-blur">
        <div className="relative">
          <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search code, username, assignee…" className="h-11 rounded-xl bg-surface pl-9" />
        </div>
        {(me.data?.isAdmin || me.data?.isManager) && (
          <div className="mt-2">
            <Select value={employeeFilter} onValueChange={setEmployeeFilter}>
              <SelectTrigger className="h-10 rounded-xl"><SelectValue placeholder="Filter by employee" /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All assignees</SelectItem>
                <SelectItem value={NONE}>Unassigned</SelectItem>
                {(people.data?.employees ?? []).map((e) => (
                  <SelectItem key={e.id} value={e.id}>{e.full_name || e.email}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        <div className="-mx-4 mt-2 flex gap-1.5 overflow-x-auto px-4 pb-1">
          <FilterChip active={statusFilter === "all"} onClick={() => setStatusFilter("all")} label="All" />
          {(accStatuses.data ?? []).filter((s) => s.is_active).map((s) => (
            <FilterChip key={s.id} active={statusFilter === s.id} onClick={() => setStatusFilter(s.id)} label={s.name} />
          ))}
        </div>
      </div>

      <ul className="space-y-2 px-4 pt-2">
        {accounts.isLoading && <li className="py-10 text-center text-sm text-muted-foreground">Loading accounts…</li>}
        {!accounts.isLoading && list.length === 0 && (
          <li className="py-10 text-center text-sm text-muted-foreground">
            {all.length === 0
              ? me.data?.isAdmin
                ? "No accounts yet. Create statuses under Profile, then add an account."
                : "No active accounts assigned to you."
              : "No matches."}
          </li>
        )}
        {list.map((a) => {
          const ast = resolveAccountStatus(a, accStatuses.data);
          const ads = resolveAdsStatus(a, adsStatuses.data);
          return (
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
                    {a.archived_at ? " · archived" : ""}
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    <StatusChip name={ast.name} slug={ast.slug} color={ast.color} />
                    <StatusChip name={ads.name} slug={ads.slug} color={ads.color} />
                  </div>
                </div>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const NONE = "__none";

function FilterChip({ active, label, onClick }: { active: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "shrink-0 rounded-full border px-3 py-1 text-xs font-medium",
        active ? "border-primary bg-primary text-primary-foreground" : "bg-surface text-muted-foreground",
      )}
    >
      {label}
    </button>
  );
}

function AddAccount({
  statuses,
  ads,
  employees,
}: {
  statuses: { id: string; name: string; is_active: boolean }[];
  ads: { id: string; name: string; is_active: boolean }[];
  employees: { id: string; full_name: string; email?: string | null }[];
}) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [user, setUser] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [accountStatusId, setAccountStatusId] = useState("");
  const [adsStatusId, setAdsStatusId] = useState("");
  const activeStatuses = statuses.filter((s) => s.is_active);
  const activeAds = ads.filter((s) => s.is_active);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const username = user.trim().replace(/^@/, "");
    if (!/^[A-Za-z0-9._]{1,30}$/.test(username)) return toast.error("Invalid username (max 30, letters/numbers/._)");
    if (!accountStatusId || !adsStatusId) return toast.error("Select active account and ads statuses first (Profile → Admin).");
    const { data: code, error: codeErr } = await supabase.rpc("next_account_code");
    if (codeErr) return toast.error(codeErr.message);
    const { error } = await supabase.from("ig_accounts").insert({
      internal_id: code as string,
      username,
      profile_url: `https://instagram.com/${username}`,
      account_status_id: accountStatusId,
      ads_status_id: adsStatusId,
      employee_id: employeeId || null,
    });
    if (error) return toast.error(error.message);
    toast.success("Account added");
    qc.invalidateQueries({ queryKey: ["accounts"] });
    setOpen(false);
    setUser("");
    setEmployeeId("");
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="icon" className="h-11 w-11 rounded-full" aria-label="Add account"><Plus /></Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>New Instagram account</DialogTitle></DialogHeader>
        <form onSubmit={save} className="space-y-3">
          <div className="space-y-1">
            <Label>Account code</Label>
            <p className="text-xs text-muted-foreground">Assigned automatically (IG-####) on save.</p>
          </div>
          <Input required maxLength={30} placeholder="Instagram username" value={user} onChange={(e) => setUser(e.target.value)} className="h-11" />
          <div className="space-y-1">
            <Label>Account status</Label>
            <Select value={accountStatusId} onValueChange={setAccountStatusId}>
              <SelectTrigger className="h-11"><SelectValue placeholder="Select status" /></SelectTrigger>
              <SelectContent>
                {activeStatuses.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label>Ads status</Label>
            <Select value={adsStatusId} onValueChange={setAdsStatusId}>
              <SelectTrigger className="h-11"><SelectValue placeholder="Select ads status" /></SelectTrigger>
              <SelectContent>
                {activeAds.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label>Assigned employee (optional)</Label>
            <Select value={employeeId || NONE} onValueChange={(v) => setEmployeeId(v === NONE ? "" : v)}>
              <SelectTrigger className="h-11"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Unassigned</SelectItem>
                {employees.map((e) => <SelectItem key={e.id} value={e.id}>{e.full_name || e.email}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <Button type="submit" className="h-11 w-full" disabled={!activeStatuses.length || !activeAds.length}>Add account</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
