import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowLeft, Archive, ArchiveRestore, Copy, Eye, EyeOff } from "lucide-react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Chip } from "@/components/ops/Chip";
import { StatusChip } from "@/components/ops/StatusChip";
import {
  FIELD_LABEL, timeAgo, useAccount, useAccountLogs, useAccountStatuses, useAdsStatuses, useCredentialFlags, useMe, usePeople,
  canEditAccountFields, canRevealCredentials, canChangeAccountStatus, canChangeAdsStatus, canViewActivity, canViewAccount,
  pickAccountUpdatePatch,
  resolveAccountStatus, resolveAdsStatus, type Account,
} from "@/lib/ops";
import { useActionLock } from "@/lib/use-action-lock";

export const Route = createFileRoute("/_authenticated/accounts/$id")({
  head: () => ({ meta: [{ title: "Account — InstaOps Manager" }] }),
  component: Details,
});

const NONE = "__none";

function Details() {
  const { id } = Route.useParams();
  const qc = useQueryClient();
  const me = useMe();
  const people = usePeople();
  const accountQuery = useAccount(id);
  const accStatuses = useAccountStatuses();
  const adsStatuses = useAdsStatuses();
  const credFlags = useCredentialFlags(id);
  const showActivity = me.data ? canViewActivity(me.data) : false;
  const accountLogs = useAccountLogs(id, 20, showActivity);
  const acc = accountQuery.data;
  const [form, setForm] = useState<Account | null>(null);
  const { busy: saving, run: runSave } = useActionLock();
  const { busy: archiving, run: runArchiveAction } = useActionLock();
  const [newPassword, setNewPassword] = useState("");
  const [newTwoFactor, setNewTwoFactor] = useState("");
  const [revealed, setRevealed] = useState<{ password?: string; twoFactor?: string | null } | null>(null);

  useEffect(() => {
    if (acc) setForm(acc);
    setRevealed(null);
  }, [acc]);

  if (accountQuery.isLoading || me.isLoading) return <p className="p-6 text-sm text-muted-foreground">Loading…</p>;
  if (!acc || !form || !me.data || !canViewAccount(me.data, acc)) {
    return (
      <div className="p-6">
        <Link to="/home" className="text-sm text-primary">← Back</Link>
        <p className="mt-6 text-muted-foreground">Account not found or not visible for your role.</p>
      </div>
    );
  }

  const perms = canEditAccountFields(me.data, acc);
  const canAccStatus = canChangeAccountStatus(me.data, acc);
  const canAdsStatus = canChangeAdsStatus(me.data, acc);
  const readOnlyBanner = !perms.notes && !canAccStatus && !canAdsStatus && !perms.username && !me.data.isAdmin;
  const ast = resolveAccountStatus(acc, accStatuses.data);
  const ads = resolveAdsStatus(acc, adsStatuses.data);
  const set = <K extends keyof Account>(k: K, v: Account[K]) => setForm({ ...form, [k]: v });

  const keys: (keyof Account)[] = ["username", "account_status_id", "ads_status_id", "notes", "employee_id"];
  const changes = Object.fromEntries(keys.filter((k) => form[k] !== acc[k]).map((k) => [k, form[k]]));
  const dirty = Object.keys(changes).length > 0 || newPassword.length > 0 || newTwoFactor.length > 0;

  async function save() {
    await runSave(async () => {
      if (form!.username && !/^[a-zA-Z0-9._]{1,30}$/.test(form!.username.replace(/^@/, ""))) {
        toast.error("Invalid username");
        return;
      }
      if ((form!.notes ?? "").length > 10000) {
        toast.error("Notes max 10,000 characters");
        return;
      }
      const patch = pickAccountUpdatePatch(me.data!, acc!, changes as Partial<Account>);
      if (Object.keys(changes).length > 0 && Object.keys(patch).length === 0) {
        toast.error("You do not have permission to change those fields.");
        return;
      }
      if (Object.keys(patch).length > 0) {
        const { error } = await supabase.from("ig_accounts").update(patch).eq("id", id);
        if (error) {
          if (/employee_can|Forbidden|permission denied/i.test(error.message)) {
            toast.error(
              "Save blocked by database rules. Apply drizzle/migrations/0010_employee_permissions.sql (or 0011) in Supabase SQL Editor, then retry.",
            );
          } else {
            toast.error(error.message);
          }
          return;
        }
      }
      if ((newPassword || newTwoFactor) && perms.credentials) {
        const credArgs: { _account_id: string; _password?: string; _two_factor?: string } = { _account_id: id };
        if (newPassword) credArgs._password = newPassword;
        if (newTwoFactor) credArgs._two_factor = newTwoFactor;
        const { error } = await supabase.rpc("set_account_credentials", credArgs);
        if (error) {
          toast.error(error.message);
          return;
        }
        setNewPassword("");
        setNewTwoFactor("");
        void qc.invalidateQueries({ queryKey: ["cred-flags", id] });
      }
      toast.success("Saved");
      void qc.invalidateQueries({ queryKey: ["accounts"] });
      void qc.invalidateQueries({ queryKey: ["account", id] });
      void qc.invalidateQueries({ queryKey: ["logs"] });
      void qc.invalidateQueries({ queryKey: ["logs", "account", id] });
    });
  }

  async function reveal(fields: ("password" | "twoFactor")[]) {
    if (!canRevealCredentials(me.data!, acc!)) return toast.error("Not authorized");
    if (!confirm("Reveal credentials? This action is audited.")) return;
    const { data, error } = await supabase.rpc("reveal_account_credentials", { _account_id: id, _fields: fields });
    if (error) {
      if (/employee_can|reveal_credentials|Forbidden|Account not found/i.test(error.message)) {
        return toast.error(
          "Reveal blocked by database rules. Apply drizzle/migrations/0014_employee_reveal_credentials.sql and ensure Admin enabled “View and copy password / 2FA” for this employee.",
        );
      }
      return toast.error(error.message);
    }
    const obj = (data ?? {}) as { password?: string; twoFactor?: string | null };
    setRevealed((r) => ({ ...r, ...obj }));
    void qc.invalidateQueries({ queryKey: ["logs"] });
    void qc.invalidateQueries({ queryKey: ["logs", "account", id] });
  }

  async function copyCredential(label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`${label} copied`);
    } catch {
      toast.error("Could not copy to clipboard");
    }
  }

  async function archive() {
    await runArchiveAction(async () => {
      if (!confirm(`Archive @${acc!.username}?`)) return;
      const { error } = await supabase.rpc("archive_account", { _account_id: id });
      if (error) {
        toast.error(error.message);
        return;
      }
      void qc.invalidateQueries({ queryKey: ["accounts"] });
      void qc.invalidateQueries({ queryKey: ["account", id] });
      toast.success("Archived");
    });
  }

  async function restore() {
    await runArchiveAction(async () => {
      const { error } = await supabase.rpc("restore_account", { _account_id: id });
      if (error) {
        toast.error(error.message);
        return;
      }
      void qc.invalidateQueries({ queryKey: ["accounts"] });
      void qc.invalidateQueries({ queryKey: ["account", id] });
      toast.success("Restored");
    });
  }

  const accLogs = accountLogs.data ?? [];

  return (
    <div className="pb-28">
      <header className="hero-glow px-4 pt-4 pb-5">
        <div className="flex items-center justify-between">
          <Link to="/home" className="flex h-10 w-10 items-center justify-center rounded-full bg-surface" aria-label="Back"><ArrowLeft className="h-5 w-5" /></Link>
          {me.data.isAdmin && (
            acc.archived_at ? (
              <Button variant="secondary" size="sm" disabled={archiving} onClick={() => void restore()}><ArchiveRestore className="h-4 w-4" /> Restore</Button>
            ) : (
              <Button variant="ghost" size="sm" disabled={archiving} onClick={() => void archive()}><Archive className="h-4 w-4 text-destructive" /> Archive</Button>
            )
          )}
        </div>
        {readOnlyBanner && (
          <p className="mt-3 rounded-xl bg-muted px-3 py-2 text-xs text-muted-foreground">Read-only for your role.</p>
        )}
        <div className="mt-4 flex items-center gap-3">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-accent font-display text-lg font-semibold text-primary">
            {acc.username.slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-semibold">@{acc.username}</h1>
            <p className="text-xs text-muted-foreground">
              {acc.internal_id} · {people.data?.name(acc.employee_id)} · updated {timeAgo(acc.updated_at)}
            </p>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          <StatusChip name={ast.name} slug={ast.slug} color={ast.color} />
          <StatusChip name={ads.name} slug={ads.slug} color={ads.color} />
          {acc.archived_at && <Chip tone="neutral">Archived</Chip>}
        </div>
      </header>

      <div className="space-y-4 px-4">
        <Section title="Statuses">
          <Field label="Account status">
            <Select disabled={!canAccStatus} value={form.account_status_id ?? NONE} onValueChange={(v) => set("account_status_id", v === NONE ? null : v)}>
              <SelectTrigger className="h-11 rounded-xl"><SelectValue /></SelectTrigger>
              <SelectContent>
                {(accStatuses.data ?? []).filter((s) => s.is_active).map((s) => (
                  <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Ads status">
            <Select disabled={!canAdsStatus} value={form.ads_status_id ?? NONE} onValueChange={(v) => set("ads_status_id", v === NONE ? null : v)}>
              <SelectTrigger className="h-11 rounded-xl"><SelectValue /></SelectTrigger>
              <SelectContent>
                {(adsStatuses.data ?? []).filter((s) => s.is_active).map((s) => (
                  <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </Section>

        <Section title="Notes">
          <Textarea maxLength={10000} disabled={!perms.notes} value={form.notes ?? ""} onChange={(e) => set("notes", e.target.value)} className="rounded-xl min-h-[100px]" />
        </Section>

        <Section title="Profile">
          <Field label="Instagram username">
            <Input maxLength={30} disabled={!perms.username} value={form.username} onChange={(e) => set("username", e.target.value.replace(/^@/, ""))} className="h-11 rounded-xl" />
          </Field>
          {(me.data.isAdmin || perms.employee) && (
            <Field label="Assigned employee">
              <Select disabled={!perms.employee} value={form.employee_id ?? NONE} onValueChange={(v) => set("employee_id", v === NONE ? null : v)}>
                <SelectTrigger className="h-11 rounded-xl"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Unassigned</SelectItem>
                  {(people.data?.employees ?? []).map((e) => (
                    <SelectItem key={e.id} value={e.id}>{e.full_name || e.email}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
        </Section>

        <Section title="Credentials">
          <p className="text-xs text-muted-foreground">Secrets are encrypted at rest. Never shown in lists or exports.</p>
          <div className="flex flex-wrap gap-2 text-sm">
            <span className="text-muted-foreground">Password: {credFlags.data?.hasPassword ? "••••••••" : "—"}</span>
            <span className="text-muted-foreground">2FA: {credFlags.data?.hasTwoFactor ? "••••••••" : "—"}</span>
          </div>
          {canRevealCredentials(me.data, acc!) && (
            <div className="flex flex-wrap gap-2">
              {credFlags.data?.hasPassword && (
                <Button type="button" variant="secondary" size="sm" className="rounded-xl" onClick={() => reveal(["password"])}>
                  <Eye className="h-4 w-4" /> Reveal password
                </Button>
              )}
              {credFlags.data?.hasTwoFactor && (
                <Button type="button" variant="secondary" size="sm" className="rounded-xl" onClick={() => reveal(["twoFactor"])}>
                  <Eye className="h-4 w-4" /> Reveal 2FA
                </Button>
              )}
              {revealed && (
                <Button type="button" variant="ghost" size="sm" onClick={() => setRevealed(null)}><EyeOff className="h-4 w-4" /> Hide</Button>
              )}
            </div>
          )}
          {revealed?.password && (
            <div className="flex flex-wrap items-start gap-2">
              <p className="min-w-0 flex-1 rounded-xl bg-muted p-2 font-mono text-sm break-all">{revealed.password}</p>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="rounded-xl shrink-0"
                onClick={() => copyCredential("Password", revealed.password!)}
              >
                <Copy className="h-4 w-4" /> Copy
              </Button>
            </div>
          )}
          {revealed?.twoFactor && (
            <div className="flex flex-wrap items-start gap-2">
              <p className="min-w-0 flex-1 rounded-xl bg-muted p-2 font-mono text-sm whitespace-pre-wrap break-all">{revealed.twoFactor}</p>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="rounded-xl shrink-0"
                onClick={() => copyCredential("2FA", revealed.twoFactor!)}
              >
                <Copy className="h-4 w-4" /> Copy
              </Button>
            </div>
          )}
          {perms.credentials && (
            <div className="space-y-2 pt-2">
              <Field label="Set / rotate password">
                <Input type="password" autoComplete="off" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="h-11 rounded-xl" placeholder="Leave blank to keep unchanged" />
              </Field>
              <Field label="Set / update 2FA or backup codes">
                <Textarea value={newTwoFactor} onChange={(e) => setNewTwoFactor(e.target.value)} className="rounded-xl" placeholder="Leave blank to keep unchanged" />
              </Field>
            </div>
          )}
        </Section>

        {showActivity && (
        <Section title="Activity">
          {accLogs.length === 0 && <p className="text-sm text-muted-foreground">No changes yet.</p>}
          {accLogs.map((l) => (
            <div key={l.id} className="text-sm">
              <p>
                <span className="text-muted-foreground">{FIELD_LABEL[l.field] ?? l.field}:</span>{" "}
                {l.field === "credential_reveal" ? l.new_value : l.old_value ?? "—"} →{" "}
                <span className="font-semibold">{l.field === "credential_reveal" ? "revealed" : l.new_value ?? "—"}</span>
              </p>
              <p className="text-[11px] text-muted-foreground">{people.data?.name(l.changed_by)} · {new Date(l.created_at).toLocaleString()}</p>
            </div>
          ))}
        </Section>
        )}
      </div>

      {dirty && (perms.notes || canAccStatus || canAdsStatus || perms.username || perms.credentials || perms.employee) && (
        <div className="fixed inset-x-0 bottom-20 z-40 px-4">
          <div className="mx-auto flex max-w-2xl gap-2">
            <Button variant="secondary" className="h-12 flex-1 rounded-xl" onClick={() => { setForm(acc); setNewPassword(""); setNewTwoFactor(""); }}>Discard</Button>
            <Button className="h-12 flex-[2] rounded-xl text-base font-semibold" disabled={saving} onClick={() => void save()}>{saving ? "Saving…" : "Save changes"}</Button>
          </div>
        </div>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="card-surface space-y-3 p-4">
      <h2 className="text-sm font-semibold text-muted-foreground">{title}</h2>
      {children}
    </section>
  );
}
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="space-y-1.5"><Label className="text-xs">{label}</Label>{children}</div>;
}
