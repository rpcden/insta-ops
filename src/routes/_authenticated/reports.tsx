import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  ACCOUNT_STATUS, ADS_STATUS, FUNDING_STATUS, FIELD_LABEL, statusLabel, downloadCsv,
  useAccounts, useLogs, usePeople, type Tone,
} from "@/lib/ops";

export const Route = createFileRoute("/_authenticated/reports")({
  head: () => ({
    meta: [
      { title: "Reports — InstaOps Manager" },
      { name: "description", content: "Status breakdowns, team summaries and the daily activity log with CSV export." },
      { property: "og:title", content: "Reports — InstaOps Manager" },
      { property: "og:description", content: "Status breakdowns, team summaries and the daily activity log with CSV export." },
    ],
  }),
  component: Reports,
});

const ALL = "__all";
const today = () => new Date().toISOString().slice(0, 10);
const barTone: Record<Tone, string> = { good: "bg-good", warn: "bg-warn", bad: "bg-bad", info: "bg-info", neutral: "bg-neutral" };

function Reports() {
  const people = usePeople();
  const accounts = useAccounts();
  const logs = useLogs();
  const [from, setFrom] = useState(() => new Date(Date.now() - 6 * 864e5).toISOString().slice(0, 10));
  const [to, setTo] = useState(today);
  const [emp, setEmp] = useState(ALL);
  const [team, setTeam] = useState(ALL);
  const [status, setStatus] = useState(ALL);

  const accs = useMemo(() => (accounts.data ?? []).filter((a) =>
    (emp === ALL || a.employee_id === emp) && (team === ALL || a.team_id === team) && (status === ALL || a.account_status === status),
  ), [accounts.data, emp, team, status]);
  const accIds = new Set(accs.map((a) => a.id));
  const accById = new Map((accounts.data ?? []).map((a) => [a.id, a]));

  const fLogs = (logs.data ?? []).filter((l) => {
    const d = l.created_at.slice(0, 10);
    return d >= from && d <= to && l.account_id && accIds.has(l.account_id);
  });

  const count = <T extends string>(key: "account_status" | "ads_status" | "funding_status", map: Record<T, [string, Tone]>) =>
    (Object.keys(map) as T[]).map((k) => ({ k, label: map[k][0], tone: map[k][1], n: accs.filter((a) => a[key] === k).length }));

  const group = (key: "employee_id" | "team_id", name: (id: string | null) => string) => {
    const m = new Map<string, { name: string; total: number; ok: number; issues: number }>();
    for (const a of accs) {
      const id = a[key] ?? "none";
      const g = m.get(id) ?? { name: name(a[key]), total: 0, ok: 0, issues: 0 };
      g.total++;
      if (a.account_status === "perfect" || a.account_status === "working") g.ok++; else g.issues++;
      m.set(id, g);
    }
    return [...m.values()].sort((a, b) => b.total - a.total);
  };

  const p = people.data;
  function exportAccounts() {
    downloadCsv(`accounts-${today()}.csv`, [
      ["Internal ID", "Username", "Profile URL", "Team", "Employee", "Team leader", "Account manager", "Ads manager", "Account status", "Ads status", "Funding status", "Notes", "Error", "Updated", "Updated by"],
      ...accs.map((a) => [a.internal_id, a.username, a.profile_url, p?.teamName(a.team_id) ?? "", p?.name(a.employee_id) ?? "", p?.name(a.team_leader_id) ?? "", p?.name(a.account_manager_id) ?? "", p?.name(a.ads_manager_id) ?? "", ACCOUNT_STATUS[a.account_status][0], ADS_STATUS[a.ads_status][0], FUNDING_STATUS[a.funding_status][0], a.notes, a.error_description, a.updated_at, p?.name(a.updated_by) ?? ""]),
    ]);
  }
  function exportLogs() {
    downloadCsv(`activity-${from}-to-${to}.csv`, [
      ["Timestamp", "Account", "Field", "Old", "New", "Changed by"],
      ...fLogs.map((l) => [l.created_at, accById.get(l.account_id!)?.username ?? "", FIELD_LABEL[l.field] ?? l.field, statusLabel(l.field, l.old_value), statusLabel(l.field, l.new_value), p?.name(l.changed_by) ?? ""]),
    ]);
  }

  return (
    <div>
      <header className="hero-glow px-4 pt-6 pb-3">
        <h1 className="text-2xl font-semibold">Reports</h1>
        <p className="text-xs text-muted-foreground">{accs.length} accounts in view · live</p>
      </header>
      <div className="space-y-4 px-4">
        <section className="card-surface grid grid-cols-2 gap-2 p-3">
          <Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="h-10 rounded-xl" aria-label="From date" />
          <Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className="h-10 rounded-xl" aria-label="To date" />
          <Pick value={emp} onChange={setEmp} label="All employees" items={(p?.profiles ?? []).map((x) => [x.id, x.full_name || x.email || ""])} />
          <Pick value={team} onChange={setTeam} label="All teams" items={(p?.teams ?? []).map((x) => [x.id, x.name])} />
          <div className="col-span-2">
            <Pick value={status} onChange={setStatus} label="All account statuses" items={Object.entries(ACCOUNT_STATUS).map(([k, v]) => [k, v[0]])} />
          </div>
        </section>

        <div className="flex gap-2">
          <Button variant="secondary" className="flex-1 rounded-xl" onClick={exportAccounts}><Download className="h-4 w-4" /> Accounts CSV</Button>
          <Button variant="secondary" className="flex-1 rounded-xl" onClick={exportLogs}><Download className="h-4 w-4" /> Activity CSV</Button>
        </div>

        <Bars title="Account status" rows={count("account_status", ACCOUNT_STATUS)} total={accs.length} />
        <Bars title="Ads status" rows={count("ads_status", ADS_STATUS)} total={accs.length} />
        <Bars title="Funding status" rows={count("funding_status", FUNDING_STATUS)} total={accs.length} />

        <Summary title="By employee" rows={group("employee_id", (id) => p?.name(id) ?? "")} />
        <Summary title="By team" rows={group("team_id", (id) => p?.teamName(id) ?? "")} />

        <section className="card-surface p-4">
          <h2 className="mb-3 text-sm font-semibold text-muted-foreground">Activity log · {fLogs.length}</h2>
          {fLogs.length === 0 && <p className="text-sm text-muted-foreground">No changes in this range.</p>}
          <ul className="space-y-3">
            {fLogs.slice(0, 100).map((l) => (
              <li key={l.id} className="text-sm">
                <p><span className="font-semibold">@{accById.get(l.account_id!)?.username}</span> <span className="text-muted-foreground">{FIELD_LABEL[l.field] ?? l.field}</span></p>
                <p>{l.field === "employee" ? p?.name(l.old_value) : statusLabel(l.field, l.old_value)} → <span className="text-primary">{l.field === "employee" ? p?.name(l.new_value) : statusLabel(l.field, l.new_value)}</span></p>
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

function Summary({ title, rows }: { title: string; rows: { name: string; total: number; ok: number; issues: number }[] }) {
  return (
    <section className="card-surface p-4">
      <h2 className="mb-3 text-sm font-semibold text-muted-foreground">{title}</h2>
      <ul className="divide-y">
        {rows.map((r) => (
          <li key={r.name} className="flex items-center justify-between py-2 text-sm">
            <span className="truncate">{r.name}</span>
            <span className="flex gap-3 text-xs">
              <span>{r.total} total</span>
              <span className="text-good">{r.ok} ok</span>
              <span className="text-bad">{r.issues} issues</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
