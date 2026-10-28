import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Eye, EyeOff, Search, Plus } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { StatusChip } from "@/components/ops/StatusChip";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { useQueryClient } from "@tanstack/react-query";
import {
  ROLE_LABEL, timeAgo, useAccounts, useAccountStatuses, useAdsStatuses, useMe, usePeople,
  resolveAccountStatus, resolveAdsStatus, canBulkCreateAccounts, canCreateAccounts,
} from "@/lib/ops";
import {
  normalizeInstagramUsername,
  validateNewAccountPassword,
  validateNewAccountUsername,
} from "@/lib/account-create";
import { mapCreateAccountRpcError } from "@/lib/bulk-account-import";
import { BulkAddAccounts } from "@/components/ops/BulkAddAccounts";
import { cn } from "@/lib/utils";
import { useActionLock } from "@/lib/use-action-lock";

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
  const archived = useAccounts(true, { enabled: showArchived });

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
  const canAddSingle = me.data && canCreateAccounts(me.data);
  const canAddBulk = me.data && canBulkCreateAccounts(me.data);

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
          {(canAddSingle || canAddBulk) && (
            <div className="flex shrink-0 items-center gap-2">
              {canAddSingle && <AddAccount employees={people.data?.employees ?? []} />}
              {canAddBulk && <BulkAddAccounts employees={people.data?.employees ?? []} />}
            </div>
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
                ? "No accounts yet. Tap + to add an account."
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
  employees,
}: {
  employees: { id: string; full_name: string; email?: string | null }[];
}) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [user, setUser] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [twoFactor, setTwoFactor] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const { busy: saving, run: runSave } = useActionLock();

  function resetForm() {
    setUser("");
    setPassword("");
    setShowPassword(false);
    setTwoFactor("");
    setEmployeeId("");
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    await runSave(async () => {
      const usernameErr = validateNewAccountUsername(user);
      if (usernameErr) {
        toast.error(usernameErr);
        return;
      }
      const passwordErr = validateNewAccountPassword(password);
      if (passwordErr) {
        toast.error(passwordErr);
        return;
      }

      const username = normalizeInstagramUsername(user);
      const args: {
        _username: string;
        _password: string;
        _two_factor?: string;
        _employee_id?: string;
      } = {
        _username: username,
        _password: password,
      };
      const tfa = twoFactor.trim();
      if (tfa) args._two_factor = tfa;
      if (employeeId) args._employee_id = employeeId;

      const { error } = await supabase.rpc("create_ig_account_with_credentials", args);
      if (error) {
        const msg = mapCreateAccountRpcError(error.message);
        toast.error(msg.includes("0015") || msg.includes("0013") || msg.includes("SETUP")
          ? `${msg} See SETUP.md for migration steps.`
          : msg);
        return;
      }

      toast.success("Account added");
      void qc.invalidateQueries({ queryKey: ["accounts"] });
      setOpen(false);
      resetForm();
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) resetForm();
      }}
    >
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
          <div className="space-y-1">
            <Label htmlFor="new-ig-username">Instagram username</Label>
            <Input
              id="new-ig-username"
              required
              maxLength={30}
              placeholder="Instagram username"
              value={user}
              onChange={(e) => setUser(e.target.value)}
              className="h-11 rounded-xl"
              autoComplete="off"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="new-ig-password">Password</Label>
            <div className="relative">
              <Input
                id="new-ig-password"
                required
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="h-11 rounded-xl pr-11"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="absolute top-1/2 right-1 h-9 w-9 -translate-y-1/2"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword((v) => !v)}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </Button>
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="new-ig-2fa">2FA / backup codes (optional)</Label>
            <Textarea
              id="new-ig-2fa"
              value={twoFactor}
              onChange={(e) => setTwoFactor(e.target.value)}
              className="min-h-[88px] rounded-xl"
              placeholder="Authenticator backup codes or 2FA secret"
              autoComplete="off"
            />
          </div>
          <div className="space-y-1">
            <Label>Assigned employee (optional)</Label>
            <Select value={employeeId || NONE} onValueChange={(v) => setEmployeeId(v === NONE ? "" : v)}>
              <SelectTrigger className="h-11 rounded-xl"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Unassigned</SelectItem>
                {employees.map((e) => <SelectItem key={e.id} value={e.id}>{e.full_name || e.email}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <Button type="submit" className="h-11 w-full rounded-xl" disabled={saving}>
            {saving ? "Adding…" : "Add account"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
