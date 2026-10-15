import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowLeft, ExternalLink, Wallet, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Chip } from "@/components/ops/Chip";
import {
  ACCOUNT_STATUS, ADS_STATUS, FUNDING_STATUS, FIELD_LABEL, REQUEST_STATUS, statusLabel, timeAgo,
  useAccounts, useFunding, useLogs, useMe, usePeople, type Account,
} from "@/lib/ops";

export const Route = createFileRoute("/_authenticated/accounts/$id")({
  head: () => ({
    meta: [
      { title: "Account details — InstaOps Manager" },
      { name: "description", content: "View and update an Instagram account's statuses and assignments." },
      { property: "og:title", content: "Account details — InstaOps Manager" },
      { property: "og:description", content: "View and update an Instagram account's statuses and assignments." },
    ],
  }),
  component: Details,
});

const NONE = "__none";

function Details() {
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const me = useMe();
  const people = usePeople();
  const accounts = useAccounts();
  const logs = useLogs();
  const funding = useFunding();
  const acc = accounts.data?.find((a) => a.id === id);
  const [form, setForm] = useState<Account | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (acc) setForm(acc);
  }, [acc]);

  if (accounts.isLoading || me.isLoading) return <p className="p-6 text-sm text-muted-foreground">Loading…</p>;
  if (!acc || !form || !me.data) {
    return (
      <div className="p-6">
        <Link to="/home" className="text-sm text-primary">← Back</Link>
        <p className="mt-6 text-muted-foreground">Account not found or you don't have access.</p>
      </div>
    );
  }

  const uid = me.data.id;
  const admin = me.data.isAdmin;
  const leaderOfTeam = people.data?.teams.find((t) => t.id === acc.team_id)?.leader_id === uid;
  const mgr = admin || uid === acc.account_manager_id || uid === acc.team_leader_id || leaderOfTeam;
  const emp = uid === acc.employee_id;
  const ads = uid === acc.ads_manager_id;
  const fm = me.data.has("funding_manager");
  const can = {
    basic: mgr,
    account: mgr || emp,
    ads: mgr || ads,
    funding: mgr || fm,
    notes: mgr || emp || ads,
    assign: admin,
  };
  const anyEdit = Object.values(can).some(Boolean);
  const set = <K extends keyof Account>(k: K, v: Account[K]) => setForm({ ...form, [k]: v });

  const keys: (keyof Account)[] = [
    "username", "profile_url", "account_status", "ads_status", "funding_status", "notes", "error_description",
    "team_id", "employee_id", "team_leader_id", "account_manager_id", "ads_manager_id",
  ];
  const changes = Object.fromEntries(keys.filter((k) => form[k] !== acc[k]).map((k) => [k, form[k]]));
  const dirty = Object.keys(changes).length > 0;

  async function save() {
    if (form!.profile_url && !/^https?:\/\//i.test(form!.profile_url)) return toast.error("Profile URL must start with https://");
    setSaving(true);
    const { error } = await supabase.from("ig_accounts").update(changes as Partial<Account>).eq("id", id);
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success("Saved");
    qc.invalidateQueries({ queryKey: ["accounts"] });
    qc.invalidateQueries({ queryKey: ["logs"] });
  }

  async function remove() {
    if (!confirm(`Delete @${acc!.username}? This cannot be undone.`)) return;
    const { error } = await supabase.from("ig_accounts").delete().eq("id", id);
    if (error) return toast.error(error.message);
    qc.invalidateQueries({ queryKey: ["accounts"] });
    navigate({ to: "/home" });
  }

  const accLogs = (logs.data ?? []).filter((l) => l.account_id === id).slice(0, 15);
  const accReqs = (funding.data ?? []).filter((r) => r.account_id === id).slice(0, 5);
  const ppl = people.data?.profiles ?? [];

  return (
    <div className="pb-28">
      <header className="hero-glow px-4 pt-4 pb-5">
        <div className="flex items-center justify-between">
          <Link to="/home" className="flex h-10 w-10 items-center justify-center rounded-full bg-surface" aria-label="Back"><ArrowLeft className="h-5 w-5" /></Link>
          {admin && <Button variant="ghost" size="icon" onClick={remove} aria-label="Delete account"><Trash2 className="h-5 w-5 text-destructive" /></Button>}
        </div>
        <div className="mt-4 flex items-center gap-3">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-accent font-display text-lg font-semibold text-primary">
            {acc.username.slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-semibold">@{acc.username}</h1>
            <p className="text-xs text-muted-foreground">{acc.internal_id} · updated {timeAgo(acc.updated_at)} by {people.data?.name(acc.updated_by) ?? "—"}</p>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          <Chip tone={ACCOUNT_STATUS[acc.account_status][1]}>{ACCOUNT_STATUS[acc.account_status][0]}</Chip>
          <Chip tone={ADS_STATUS[acc.ads_status][1]}>{ADS_STATUS[acc.ads_status][0]}</Chip>
          <Chip tone={FUNDING_STATUS[acc.funding_status][1]}>{FUNDING_STATUS[acc.funding_status][0]}</Chip>
        </div>
        <div className="mt-4 flex gap-2">
          {acc.profile_url && (
            <Button asChild variant="secondary" className="h-10 flex-1 rounded-xl">
              <a href={acc.profile_url} target="_blank" rel="noreferrer"><ExternalLink className="h-4 w-4" /> Open profile</a>
            </Button>
          )}
          <RequestFunds accountId={id} />
        </div>
      </header>

      <div className="space-y-4 px-4">
        <Section title="Statuses">
          <EnumField label="Account status" value={form.account_status} map={ACCOUNT_STATUS} disabled={!can.account} onChange={(v) => set("account_status", v as Account["account_status"])} />
          <EnumField label="Ads status" value={form.ads_status} map={ADS_STATUS} disabled={!can.ads} onChange={(v) => set("ads_status", v as Account["ads_status"])} />
          <EnumField label="Funding status" value={form.funding_status} map={FUNDING_STATUS} disabled={!can.funding} onChange={(v) => set("funding_status", v as Account["funding_status"])} />
        </Section>

        <Section title="Notes">
          <Field label="Notes">
            <Textarea maxLength={2000} disabled={!can.notes} value={form.notes} onChange={(e) => set("notes", e.target.value)} className="rounded-xl" />
          </Field>
          <Field label="Error description">
            <Textarea maxLength={2000} disabled={!can.notes} value={form.error_description} onChange={(e) => set("error_description", e.target.value)} className="rounded-xl" />
          </Field>
        </Section>

        <Section title="Profile">
          <Field label="Username">
            <Input maxLength={60} disabled={!can.basic} value={form.username} onChange={(e) => set("username", e.target.value.replace(/^@/, ""))} className="h-11 rounded-xl" />
          </Field>
          <Field label="Profile URL">
            <Input maxLength={300} disabled={!can.basic} value={form.profile_url ?? ""} onChange={(e) => set("profile_url", e.target.value || null)} className="h-11 rounded-xl" />
          </Field>
        </Section>

        <Section title="Assignments">
          <Field label="Team">
            <Select disabled={!can.assign} value={form.team_id ?? NONE} onValueChange={(v) => set("team_id", v === NONE ? null : v)}>
              <SelectTrigger className="h-11 rounded-xl"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>No team</SelectItem>
                {people.data?.teams.map((t) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
          {([
            ["employee_id", "Assigned employee"],
            ["team_leader_id", "Team leader"],
            ["account_manager_id", "Account manager"],
            ["ads_manager_id", "Ads manager"],
          ] as const).map(([k, label]) => (
            <Field key={k} label={label}>
              <Select disabled={!can.assign} value={form[k] ?? NONE} onValueChange={(v) => set(k, v === NONE ? null : v)}>
                <SelectTrigger className="h-11 rounded-xl"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Unassigned</SelectItem>
                  {ppl.map((p) => <SelectItem key={p.id} value={p.id}>{p.full_name || p.email}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
          ))}
        </Section>

        {accReqs.length > 0 && (
          <Section title="Funding requests">
            {accReqs.map((r) => (
              <div key={r.id} className="flex items-center justify-between text-sm">
                <span>${Number(r.amount).toFixed(2)} · <span className="text-muted-foreground">{timeAgo(r.created_at)}</span></span>
                <Chip tone={REQUEST_STATUS[r.status][1]}>{REQUEST_STATUS[r.status][0]}</Chip>
              </div>
            ))}
          </Section>
        )}

        <Section title="Activity">
          {accLogs.length === 0 && <p className="text-sm text-muted-foreground">No changes yet.</p>}
          {accLogs.map((l) => (
            <div key={l.id} className="text-sm">
              <p><span className="text-muted-foreground">{FIELD_LABEL[l.field] ?? l.field}:</span> {l.field === "employee" ? people.data?.name(l.old_value) : statusLabel(l.field, l.old_value)} → <span className="font-semibold">{l.field === "employee" ? people.data?.name(l.new_value) : statusLabel(l.field, l.new_value)}</span></p>
              <p className="text-[11px] text-muted-foreground">{people.data?.name(l.changed_by)} · {new Date(l.created_at).toLocaleString()}</p>
            </div>
          ))}
        </Section>
      </div>

      {anyEdit && dirty && (
        <div className="fixed inset-x-0 bottom-20 z-40 px-4">
          <div className="mx-auto flex max-w-2xl gap-2">
            <Button variant="secondary" className="h-12 flex-1 rounded-xl" onClick={() => setForm(acc)}>Discard</Button>
            <Button className="h-12 flex-[2] rounded-xl text-base font-semibold" disabled={saving} onClick={save}>{saving ? "Saving…" : "Save changes"}</Button>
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
function EnumField({ label, value, map, disabled, onChange }: {
  label: string; value: string; map: Record<string, [string, import("@/lib/ops").Tone]>; disabled: boolean; onChange: (v: string) => void;
}) {
  return (
    <Field label={label}>
      <div className="flex flex-wrap gap-1.5">
        {Object.entries(map).map(([k, [l, tone]]) => (
          <button
            key={k}
            type="button"
            disabled={disabled}
            onClick={() => onChange(k)}
            className={`rounded-full transition disabled:cursor-not-allowed ${value === k ? "ring-2 ring-ring" : disabled ? "opacity-30" : "opacity-60"}`}
          >
            <Chip tone={tone} className="px-2.5 py-1 text-xs">{l}</Chip>
          </button>
        ))}
      </div>
    </Field>
  );
}

function RequestFunds({ accountId }: { accountId: string }) {
  const qc = useQueryClient();
  const me = useMe();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const n = Number(amount);
    if (!(n > 0 && n < 1_000_000)) return toast.error("Enter a valid amount");
    if (!reason.trim()) return toast.error("Reason required");
    const { error } = await supabase.from("funding_requests").insert({
      account_id: accountId, amount: n, reason: reason.trim().slice(0, 1000), requested_by: me.data!.id,
    });
    if (error) return toast.error(error.message);
    toast.success("Funding request submitted");
    qc.invalidateQueries({ queryKey: ["funding"] });
    qc.invalidateQueries({ queryKey: ["accounts"] });
    setOpen(false); setAmount(""); setReason("");
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button className="h-10 flex-1 rounded-xl"><Wallet className="h-4 w-4" /> Request funds</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Request funds</DialogTitle></DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          <Input type="number" inputMode="decimal" step="0.01" min="1" required placeholder="Amount (USD)" value={amount} onChange={(e) => setAmount(e.target.value)} className="h-11" />
          <Textarea required maxLength={1000} placeholder="Reason" value={reason} onChange={(e) => setReason(e.target.value)} />
          <Button type="submit" className="h-11 w-full">Submit request</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
