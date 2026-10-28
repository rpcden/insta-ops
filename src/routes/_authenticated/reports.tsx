import { createFileRoute, Navigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  FIELD_LABEL, downloadCsv, redactActivityLogValue, useAccounts, useAccountStatuses, useAdsStatuses, useLogs, useMe, usePeople,
  resolveAccountStatus, resolveAdsStatus, statusTone, canViewReports, canExportData, type Tone,
} from "@/lib/ops";

export const Route = createFileRoute("/_authenticated/reports")({
  head: () => ({ meta: [{ title: "Reports — InstaOps Manager" }] }),
  component: Reports,
});

const ALL = "__all";
const NONE = "__none";
const today = () => new Date().toISOString().slice(0, 10);
const barTone: Record<Tone, string> = { good: "bg-good", warn: "bg-warn", bad: "bg-bad", info: "bg-info", neutral: "bg-neutral" };

function Reports() {
  const me = useMe();
  const people = usePeople();
  const accounts = useAccounts(true, { listColumns: false });
  const accStatuses = useAccountStatuses();
  const adsStatuses = useAdsStatuses();
  const logs = useLogs();
  const [from, setFrom] = useState(() => new Date(Date.now() - 6 * 864e5).toISOString().slice(0, 10));
  const [to, setTo] = useState(today);
  const [employee, setEmployee] = useState(ALL);
  const [status, setStatus] = useState(ALL);

  if (me.isLoading) return <p className="p-6 text-sm text-muted-foreground">Loading…</p>;
  if (me.data && !canViewReports(me.data)) return <Navigate to="/home" replace />;

  const accs = useMemo(() => (accounts.data ?? []).filter((a) =>
    !a.archived_at
    && (employee === ALL || (a.employee_id ?? NONE) === employee)
    && (status === ALL || a.account_status_id === status),
  ), [accounts.data, employee, status]);
  const accIds = new Set(accs.map((a) => a.id));
  const accById = new Map((accounts.data ?? []).map((a) => [a.id, a]));

  const fLogs = (logs.data ?? []).filter((l) => {
    const d = l.created_at.slice(0, 10);
    return d >= from && d <= to && l.account_id && accIds.has(l.account_id);
  });

  const countByStatus = (catalog: { id: string; name: string; slug: string }[], key: "account_status_id" | "ads_status_id") =>
    catalog.map((s) => ({
      k: s.id,
      label: s.name,
      tone: statusTone(s.slug),
      n: accs.filter((a) => a[key] === s.id).length,
    }));

  const groupEmployees = () => {
    const m = new Map<string, { name: string; total: number }>();
    for (const a of accs) {
      const id = a.employee_id ?? "none";
      const g = m.get(id) ?? { name: people.data?.name(a.employee_id) ?? "Unassigned", total: 0 };
      g.total++;
      m.set(id, g);
    }
    return [...m.values()].sort((a, b) => b.total - a.total);
  };

  const p = people.data;
  const canExport = me.data && canExportData(me.data);

  function exportAccounts() {
    if (!canExport) return;
    downloadCsv(`instaops-accounts-${today()}.csv`, [
      ["Account code", "Username", "Account status", "Ads status", "Assigned employee", "Notes", "Updated", "Updated by"],
      ...accs.map((a) => {
        const ast = resolveAccountStatus(a, accStatuses.data);
        const ads = resolveAdsStatus(a, adsStatuses.data);
        return [a.internal_id, a.username, ast.name, ads.name, p?.name(a.employee_id) ?? "", a.notes, a.updated_at, p?.name(a.updated_by) ?? ""];
      }),
    ]);
  }
  function exportLogs() {
    if (!canExport) return;
    downloadCsv(`instaops-activity-${from}-to-${to}.csv`, [
      ["Timestamp", "Account", "Field", "Old", "New", "Changed by"],
      ...fLogs.map((l) => [
        l.created_at,
        accById.get(l.account_id!)?.username ?? "",
        FIELD_LABEL[l.field] ?? l.field,
        redactActivityLogValue(l.field, l.old_value),
        redactActivityLogValue(l.field, l.new_value),
        p?.name(l.changed_by) ?? "",
      ]),
    ]);
  }

  return (
    <div>
      <header className="hero-glow px-4 pt-6 pb-3">
        <h1 className="text-2xl font-semibold">Reports</h1>
        <p className="text-xs text-muted-foreground">{accs.length} active accounts · no credentials in exports</p>
      </header>
      <div className="space-y-4 px-4">
        <section className="card-surface grid grid-cols-2 gap-2 p-3">
          <Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="h-10 rounded-xl" aria-label="From date" />
          <Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className="h-10 rounded-xl" aria-label="To date" />
          <Pick value={employee} onChange={setEmployee} label="All assignees" items={[
            [NONE, "Unassigned"],
            ...(p?.employees ?? []).map((x) => [x.id, x.full_name || x.email || x.id] as [string, string]),
          ]} />
          <Pick value={status} onChange={setStatus} label="All account statuses" items={(accStatuses.data ?? []).map((x) => [x.id, x.name])} />
        </section>

        {canExport && (
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1 rounded-xl" onClick={exportAccounts}><Download className="h-4 w-4" /> Accounts CSV</Button>
            <Button variant="secondary" className="flex-1 rounded-xl" onClick={exportLogs}><Download className="h-4 w-4" /> Activity CSV</Button>
          </div>
        )}

        <Bars title="Account status" rows={countByStatus(accStatuses.data ?? [], "account_status_id")} total={accs.length} />
        <Bars title="Ads status" rows={countByStatus(adsStatuses.data ?? [], "ads_status_id")} total={accs.length} />

        <section className="card-surface p-4">
          <h2 className="mb-3 text-sm font-semibold text-muted-foreground">By assigned employee</h2>
          <ul className="divide-y">
            {groupEmployees().map((r) => (
              <li key={r.name} className="flex justify-between py-2 text-sm">
                <span>{r.name}</span>
                <span>{r.total}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="card-surface p-4">
          <h2 className="mb-3 text-sm font-semibold text-muted-foreground">Activity log · {fLogs.length}</h2>
          {fLogs.length === 0 && <p className="text-sm text-muted-foreground">No changes in this range.</p>}
          <ul className="space-y-3">
            {fLogs.slice(0, 100).map((l) => (
              <li key={l.id} className="text-sm">
                <p><span className="font-semibold">@{accById.get(l.account_id!)?.username}</span> <span className="text-muted-foreground">{FIELD_LABEL[l.field] ?? l.field}</span></p>
                <p className="text-[11px] text-muted-foreground">{p?.name(l.changed_by)} · {new Date(l.created_at).toLocaleString()}</p>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

function Pick({ value, onChange, label, items }: { value: string; onChange: (v: string) => void; label: string; items: [string, string][] }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="h-10 w-full rounded-xl"><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>{label}</SelectItem>
        {items.map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

function Bars({ title, rows, total }: { title: string; rows: { k: string; label: string; tone: Tone; n: number }[]; total: number }) {
  return (
    <section className="card-surface p-4">
      <h2 className="mb-3 text-sm font-semibold text-muted-foreground">{title}</h2>
      <div className="space-y-2">
        {rows.map((r) => (
          <div key={r.k} className="flex items-center gap-2 text-xs">
            <span className="w-28 shrink-0 truncate">{r.label}</span>
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
              <div className={`h-full rounded-full ${barTone[r.tone]}`} style={{ width: `${total ? (r.n / total) * 100 : 0}%` }} />
            </div>
            <span className="w-6 text-right font-semibold">{r.n}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
