import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { LogOut, Download, Plus } from "lucide-react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useQuery } from "@tanstack/react-query";
import {
  DEFAULT_EMPLOYEE_PERMISSIONS,
  EMPTY_MANAGER_PERMISSIONS,
  EMPLOYEE_PERMISSION_LABELS,
  MANAGER_PERMISSION_DESCRIPTIONS,
  MANAGER_PERMISSION_LABELS,
  ROLES,
  ROLE_LABEL,
  canManageAccountStatuses,
  canManageAdsStatuses,
  canManageSignupRequests,
  useMe,
  usePeople,
  useAccountStatuses,
  useAdsStatuses,
  type EmployeePermissions,
  type InstopsMe,
  type ManagerPermissions,
  type Role,
} from "@/lib/ops";
import { isSupportedAppRole, primaryAppRole } from "@/lib/roles";
import { StatusChip } from "@/components/ops/StatusChip";
import { SignupRequestsPanel } from "@/components/ops/SignupRequestsPanel";
import { AdminNotificationsPanel } from "@/components/ops/AdminNotificationsPanel";
import { unregisterPushOnSignOut } from "@/hooks/use-push-notifications";
import { cn } from "@/lib/utils";
import { useActionLock } from "@/lib/use-action-lock";

export const Route = createFileRoute("/_authenticated/profile")({
  head: () => ({ meta: [{ title: "Profile — InstaOps Manager" }] }),
  component: ProfilePage,
});

type BIP = Event & { prompt: () => Promise<void> };
const NONE = "__none";

function ProfilePage() {
  const me = useMe();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [install, setInstall] = useState<BIP | null>(null);
  const { busy: savingName, run: runSaveName } = useActionLock();

  useEffect(() => { if (me.data?.profile) setName(me.data.profile.full_name); }, [me.data?.profile]);
  useEffect(() => {
    const h = (e: Event) => { e.preventDefault(); setInstall(e as BIP); };
    window.addEventListener("beforeinstallprompt", h);
    return () => window.removeEventListener("beforeinstallprompt", h);
  }, []);

  async function saveName() {
    await runSaveName(async () => {
      const { error } = await supabase.from("profiles").update({ full_name: name.trim().slice(0, 100) }).eq("id", me.data!.id);
      if (error) {
        toast.error(error.message);
        return;
      }
      toast.success("Profile updated");
      void qc.invalidateQueries({ queryKey: ["me"] });
      void qc.invalidateQueries({ queryKey: ["people"] });
    });
  }
  async function signOut() {
    await unregisterPushOnSignOut();
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  return (
    <div>
      <header className="hero-glow px-4 pt-6 pb-4">
        <h1 className="text-2xl font-semibold">Profile</h1>
        <p className="text-xs text-muted-foreground">{me.data?.email}</p>
        <div className="mt-2 flex flex-wrap gap-1">
          {me.data?.roles.map((r) => <span key={r} className="chip-info rounded-full px-2 py-0.5 text-[11px] font-semibold">{ROLE_LABEL[r]}</span>)}
        </div>
      </header>
      <div className="space-y-4 px-4">
        <section className="card-surface space-y-2 p-4">
          <h2 className="text-sm font-semibold text-muted-foreground">Display name</h2>
          <div className="flex gap-2">
            <Input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} className="h-11 rounded-xl" />
            <Button className="h-11 rounded-xl" disabled={savingName} onClick={() => void saveName()}>{savingName ? "Saving…" : "Save"}</Button>
          </div>
        </section>

        <section className="card-surface space-y-2 p-4">
          <h2 className="text-sm font-semibold text-muted-foreground">Install app</h2>
          {install ? (
            <Button className="w-full rounded-xl" onClick={() => install.prompt()}><Download className="h-4 w-4" /> Add to home screen</Button>
          ) : (
            <p className="text-sm text-muted-foreground">Use your browser menu to add InstaOps to your home screen.</p>
          )}
        </section>

        {me.data?.isAdmin && <AdminPanel selfId={me.data.id} />}
        {me.data && canManageSignupRequests(me.data) && !me.data.isAdmin && (
          <SignupRequestsPanel selfId={me.data.id} />
        )}
        {me.data && !me.data.isAdmin && <ManagerStatusCatalogPanels me={me.data} />}

        <Button variant="secondary" className="h-12 w-full rounded-xl" onClick={signOut}><LogOut className="h-4 w-4" /> Sign out</Button>
      </div>
    </div>
  );
}

function slugify(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 64);
}

type ManagerPermissionsRow = Database["public"]["Tables"]["manager_permissions"]["Row"];

function managerPermissionsFromRow(row: ManagerPermissionsRow | undefined): ManagerPermissions {
  if (!row) return { ...EMPTY_MANAGER_PERMISSIONS };
  return {
    can_view_inventory: row.can_view_inventory,
    can_view_account_details: row.can_view_account_details,
    can_create_accounts: row.can_create_accounts,
    can_bulk_create_accounts: row.can_bulk_create_accounts,
    can_edit_account_fields: row.can_edit_account_fields,
    can_edit_notes: row.can_edit_notes,
    can_change_account_status: row.can_change_account_status,
    can_change_ads_status: row.can_change_ads_status,
    can_assign_employees: row.can_assign_employees,
    can_bulk_edit: row.can_bulk_edit,
    can_view_reports: row.can_view_reports,
    can_export_data: row.can_export_data,
    can_reveal_credentials: row.can_reveal_credentials,
    can_view_activity: row.can_view_activity,
    can_set_credentials: row.can_set_credentials,
    can_manage_account_statuses: row.can_manage_account_statuses,
    can_manage_ads_statuses: row.can_manage_ads_statuses,
    can_manage_signup_requests: row.can_manage_signup_requests ?? false,
  };
}

function useStatusCatalogActions() {
  const accStatuses = useAccountStatuses();
  const adsStatuses = useAdsStatuses();
  const qc = useQueryClient();
  const [statusName, setStatusName] = useState("");
  const [statusColor, setStatusColor] = useState("#6366f1");
  const [adsName, setAdsName] = useState("");
  const [adsColor, setAdsColor] = useState("#22c55e");

  const refreshCatalogues = () => {
    qc.invalidateQueries({ queryKey: ["account-statuses"] });
    qc.invalidateQueries({ queryKey: ["ads-statuses"] });
  };

  async function addAccountStatus(e: React.FormEvent) {
    e.preventDefault();
    const name = statusName.trim();
    if (!name) return;
    const { error } = await supabase.from("account_statuses").insert({
      name: name.slice(0, 64),
      slug: slugify(name),
      color: statusColor,
      sort_order: (accStatuses.data?.length ?? 0) * 10,
    });
    if (error) return toast.error(error.message);
    setStatusName("");
    refreshCatalogues();
  }

  async function addAdsStatus(e: React.FormEvent) {
    e.preventDefault();
    const name = adsName.trim();
    if (!name) return;
    const { error } = await supabase.from("ads_statuses").insert({
      name: name.slice(0, 64),
      slug: slugify(name),
      color: adsColor,
      sort_order: (adsStatuses.data?.length ?? 0) * 10,
    });
    if (error) return toast.error(error.message);
    setAdsName("");
    refreshCatalogues();
  }

  async function updateAccountStatus(id: string, patch: { name?: string; color?: string }) {
    const { error } = await supabase.from("account_statuses").update(patch).eq("id", id);
    if (error) return toast.error(error.message);
    refreshCatalogues();
  }

  async function updateAdsStatus(id: string, patch: { name?: string; color?: string }) {
    const { error } = await supabase.from("ads_statuses").update(patch).eq("id", id);
    if (error) return toast.error(error.message);
    refreshCatalogues();
  }

  async function removeAccountStatus(id: string, replacement: string) {
    const args = replacement === NONE ? { _id: id } : { _id: id, _replacement_id: replacement };
    const { error } = await supabase.rpc("delete_account_status", args);
    if (error) return toast.error(error.message);
    refreshCatalogues();
  }

  async function removeAdsStatus(id: string, replacement: string) {
    const args = replacement === NONE ? { _id: id } : { _id: id, _replacement_id: replacement };
    const { error } = await supabase.rpc("delete_ads_status", args);
    if (error) return toast.error(error.message);
    refreshCatalogues();
  }

  return {
    accStatuses,
    adsStatuses,
    statusName,
    statusColor,
    adsName,
    adsColor,
    setStatusName,
    setStatusColor,
    setAdsName,
    setAdsColor,
    addAccountStatus,
    addAdsStatus,
    updateAccountStatus,
    updateAdsStatus,
    removeAccountStatus,
    removeAdsStatus,
  };
}

function StatusCatalogPanels({
  showAccount,
  showAds,
  catalog,
}: {
  showAccount: boolean;
  showAds: boolean;
  catalog: ReturnType<typeof useStatusCatalogActions>;
}) {
  if (!showAccount && !showAds) return null;
  return (
    <>
      {showAccount && (
        <StatusCatalog
          title="Account statuses"
          rows={catalog.accStatuses.data ?? []}
          newName={catalog.statusName}
          newColor={catalog.statusColor}
          onNewName={catalog.setStatusName}
          onNewColor={catalog.setStatusColor}
          onAdd={catalog.addAccountStatus}
          onUpdate={catalog.updateAccountStatus}
          onDelete={catalog.removeAccountStatus}
        />
      )}
      {showAds && (
        <StatusCatalog
          title="Ads statuses"
          rows={catalog.adsStatuses.data ?? []}
          newName={catalog.adsName}
          newColor={catalog.adsColor}
          onNewName={catalog.setAdsName}
          onNewColor={catalog.setAdsColor}
          onAdd={catalog.addAdsStatus}
          onUpdate={catalog.updateAdsStatus}
          onDelete={catalog.removeAdsStatus}
        />
      )}
    </>
  );
}

function ManagerStatusCatalogPanels({ me }: { me: InstopsMe & { email?: string } }) {
  const catalog = useStatusCatalogActions();
  const showAccount = canManageAccountStatuses(me);
  const showAds = canManageAdsStatuses(me);
  return <StatusCatalogPanels showAccount={showAccount} showAds={showAds} catalog={catalog} />;
}

function AdminPanel({ selfId }: { selfId: string }) {
  const people = usePeople();
  const catalog = useStatusCatalogActions();
  const qc = useQueryClient();
  const [expandedManager, setExpandedManager] = useState<string | null>(null);
  const [expandedEmployee, setExpandedEmployee] = useState<string | null>(null);

  const mgrPerms = useQuery({
    queryKey: ["manager-permissions"],
    queryFn: async () => {
      const { data, error } = await supabase.from("manager_permissions").select("*");
      if (error) throw error;
      return data ?? [];
    },
  });

  const empPerms = useQuery({
    queryKey: ["employee-permissions"],
    queryFn: async () => {
      const { data, error } = await supabase.from("employee_permissions").select("*");
      if (error) {
        if (/employee_permissions/i.test(error.message)) return [];
        throw error;
      }
      return data ?? [];
    },
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["people"] });
    qc.invalidateQueries({ queryKey: ["me"] });
    qc.invalidateQueries({ queryKey: ["account-statuses"] });
    qc.invalidateQueries({ queryKey: ["ads-statuses"] });
    qc.invalidateQueries({ queryKey: ["manager-permissions"] });
    qc.invalidateQueries({ queryKey: ["employee-permissions"] });
  };

  async function setUserRole(uid: string, role: Role) {
    if (!isSupportedAppRole(role)) return toast.error("Unsupported role");
    if (uid === selfId && role !== "admin") return toast.error("You cannot remove your own admin access here.");
    const { error: delErr } = await supabase.from("user_roles").delete().eq("user_id", uid);
    if (delErr) return toast.error(delErr.message);
    const { error } = await supabase.from("user_roles").insert({ user_id: uid, role });
    if (error) {
      if (/enum app_role/i.test(error.message) && role === "manager") {
        return toast.error(
          "Database enum app_role does not include manager yet. Apply drizzle/migrations/0006_app_role_manager_enum_safe.sql in Supabase SQL Editor, then retry.",
        );
      }
      return toast.error(error.message);
    }
    toast.success(`Role set to ${ROLE_LABEL[role]}`);
    refresh();
  }

  async function saveManagerPermissions(uid: string, perms: ManagerPermissions) {
    const { error } = await supabase.rpc("set_manager_permissions", { _user_id: uid, _permissions: perms });
    if (error) {
      if (/can_bulk_create_accounts/i.test(error.message)) {
        return toast.error(
          "Bulk create permission is not in the database yet. Apply drizzle/migrations/0017_manager_bulk_create_accounts.sql in Supabase SQL Editor, then retry.",
        );
      }
      if (/can_manage_signup_requests/i.test(error.message)) {
        return toast.error(
          "Signup request permission is not in the database yet. Apply drizzle/migrations/0024_signup_requests_onboarding.sql in Supabase SQL Editor, then retry.",
        );
      }
      if (/can_manage_account_statuses|can_manage_ads_statuses|manager_permissions/i.test(error.message)) {
        return toast.error(
          "Status catalogue permissions are not in the database yet. Apply drizzle/migrations/0012_manager_status_catalogue_permissions.sql in Supabase SQL Editor, then retry.",
        );
      }
      return toast.error(error.message);
    }
    toast.success("Manager permissions updated");
    refresh();
  }

  async function saveEmployeePermissions(uid: string, perms: EmployeePermissions) {
    const { error } = await supabase.rpc("set_employee_permissions", { _user_id: uid, _permissions: perms });
    if (error) {
      if (/can_reveal_credentials/i.test(error.message)) {
        return toast.error(
          "Employee credential permission is not in the database yet. Apply drizzle/migrations/0014_employee_reveal_credentials.sql in Supabase SQL Editor, then retry.",
        );
      }
      if (/set_employee_permissions|employee_permissions/i.test(error.message)) {
        return toast.error(
          "Employee permissions are not in the database yet. Apply drizzle/migrations/0010_employee_permissions.sql in Supabase SQL Editor, then retry.",
        );
      }
      return toast.error(error.message);
    }
    toast.success("Employee permissions updated");
    refresh();
  }

  const d = people.data;
  const permByUser = new Map((mgrPerms.data ?? []).map((r) => [r.user_id, r]));
  const empPermByUser = new Map((empPerms.data ?? []).map((r) => [r.user_id, r]));

  return (
    <>
      <AdminNotificationsPanel />
      <StatusCatalogPanels showAccount showAds catalog={catalog} />

      <section className="card-surface space-y-4 p-4">
        <h2 className="text-sm font-semibold text-muted-foreground">Users & roles</h2>
        <p className="text-[11px] text-muted-foreground">
          InstaOps uses Admin, Manager, and Employee. Managers have no privileges until you grant them below.
        </p>
        {d?.profiles.map((p) => {
          const roles = d.rolesOf(p.id);
          const current = primaryAppRole(roles);
          const isMgr = current === "manager";
          const isEmp = current === "employee";
          const row = permByUser.get(p.id);
          const empRow = empPermByUser.get(p.id);
          const empPerms: EmployeePermissions = empRow
            ? {
                can_edit_notes: empRow.can_edit_notes,
                can_change_account_status: empRow.can_change_account_status,
                can_change_ads_status: empRow.can_change_ads_status,
                can_reveal_credentials: empRow.can_reveal_credentials ?? false,
              }
            : { ...DEFAULT_EMPLOYEE_PERMISSIONS };
          const perms = managerPermissionsFromRow(row);
          return (
            <div key={p.id} className="space-y-2 border-b pb-4 last:border-0 last:pb-0">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{p.full_name || "—"}</p>
                <p className="truncate text-[11px] text-muted-foreground">{p.email}</p>
              </div>
              <div className="flex flex-wrap gap-1">
                {ROLES.map((r) => (
                  <button
                    key={r}
                    type="button"
                    disabled={p.id === selfId && r !== "admin"}
                    onClick={() => setUserRole(p.id, r)}
                    className={cn(
                      "rounded-full border px-2.5 py-1 text-[11px] font-medium disabled:opacity-50",
                      current === r ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground",
                    )}
                  >
                    {ROLE_LABEL[r]}
                  </button>
                ))}
              </div>
              {isEmp && (
                <div className="space-y-2 rounded-xl bg-muted/40 p-3">
                  <button
                    type="button"
                    className="text-xs font-semibold text-primary"
                    onClick={() => setExpandedEmployee(expandedEmployee === p.id ? null : p.id)}
                  >
                    {expandedEmployee === p.id ? "Hide" : "Edit"} employee permissions
                  </button>
                  {expandedEmployee === p.id && (
                    <EmployeePermissionEditor
                      perms={empPerms}
                      onSave={(next) => saveEmployeePermissions(p.id, next)}
                    />
                  )}
                </div>
              )}
              {isMgr && (
                <div className="space-y-2 rounded-xl bg-muted/40 p-3">
                  <button
                    type="button"
                    className="text-xs font-semibold text-primary"
                    onClick={() => setExpandedManager(expandedManager === p.id ? null : p.id)}
                  >
                    {expandedManager === p.id ? "Hide" : "Edit"} manager permissions
                  </button>
                  {expandedManager === p.id && (
                    <ManagerPermissionEditor
                      perms={perms}
                      onSave={(next) => saveManagerPermissions(p.id, next)}
                    />
                  )}
                </div>
              )}
            </div>
          );
        })}
        <p className="text-[11px] text-muted-foreground">Create users in Supabase Auth (Dashboard → Users). They appear here after first sign-in.</p>
      </section>

      <SignupRequestsPanel selfId={selfId} />
    </>
  );
}

function EmployeePermissionEditor({
  perms,
  onSave,
}: {
  perms: EmployeePermissions;
  onSave: (p: EmployeePermissions) => void;
}) {
  const [local, setLocal] = useState(perms);
  useEffect(() => setLocal(perms), [perms]);
  const keys = Object.keys(EMPLOYEE_PERMISSION_LABELS) as (keyof EmployeePermissions)[];
  return (
    <div className="space-y-2">
      {keys.map((k) => (
        <label key={k} className="flex items-center gap-2 text-[11px]">
          <input
            type="checkbox"
            checked={local[k]}
            onChange={(e) => setLocal({ ...local, [k]: e.target.checked })}
          />
          {EMPLOYEE_PERMISSION_LABELS[k]}
        </label>
      ))}
      <Button type="button" size="sm" className="rounded-xl" onClick={() => onSave(local)}>
        Save permissions
      </Button>
    </div>
  );
}

function ManagerPermissionEditor({
  perms,
  onSave,
}: {
  perms: ManagerPermissions;
  onSave: (p: ManagerPermissions) => void;
}) {
  const [local, setLocal] = useState(perms);
  useEffect(() => setLocal(perms), [perms]);
  const keys = Object.keys(MANAGER_PERMISSION_LABELS) as (keyof ManagerPermissions)[];
  return (
    <div className="space-y-2">
      {keys.map((k) => (
        <label key={k} className="flex items-start gap-2 text-[11px]">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={local[k]}
            onChange={(e) => setLocal({ ...local, [k]: e.target.checked })}
          />
          <span>
            {MANAGER_PERMISSION_LABELS[k]}
            {MANAGER_PERMISSION_DESCRIPTIONS[k] ? (
              <span className="mt-0.5 block text-[10px] font-normal text-muted-foreground">
                {MANAGER_PERMISSION_DESCRIPTIONS[k]}
              </span>
            ) : null}
          </span>
        </label>
      ))}
      <Button type="button" size="sm" className="rounded-xl" onClick={() => onSave(local)}>
        Save permissions
      </Button>
    </div>
  );
}

type StatusRow = { id: string; name: string; slug: string; color: string | null; is_active: boolean };

/** Circular native colour pickers (WebKit + standard). */
const statusColorInputClass =
  "size-9 shrink-0 cursor-pointer appearance-none rounded-full border-0 bg-transparent p-0 " +
  "[&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-full [&::-webkit-color-swatch]:border-0";

function StatusCatalog({
  title,
  rows,
  newName,
  newColor,
  onNewName,
  onNewColor,
  onAdd,
  onUpdate,
  onDelete,
}: {
  title: string;
  rows: StatusRow[];
  newName: string;
  newColor: string;
  onNewName: (v: string) => void;
  onNewColor: (v: string) => void;
  onAdd: (e: React.FormEvent) => void;
  onUpdate: (id: string, patch: { name?: string; color?: string }) => void;
  onDelete: (id: string, replacement: string) => void;
}) {
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [replacement, setReplacement] = useState(NONE);
  return (
    <section className="card-surface space-y-3 p-4">
      <h2 className="text-sm font-semibold text-muted-foreground">{title}</h2>
      <ul className="space-y-3 text-sm">
        {rows.map((s) => (
          <li key={s.id} className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <StatusChip name={s.name} slug={s.slug} color={s.color} />
              <Input
                defaultValue={s.name}
                className="h-9 max-w-[140px] rounded-xl text-xs"
                onBlur={(e) => {
                  const v = e.target.value.trim();
                  if (v && v !== s.name) onUpdate(s.id, { name: v.slice(0, 64) });
                }}
              />
              <input
                type="color"
                defaultValue={s.color ?? "#6366f1"}
                className={statusColorInputClass}
                onChange={(e) => onUpdate(s.id, { color: e.target.value })}
                aria-label={`Colour for ${s.name}`}
              />
              <Button type="button" variant="ghost" size="sm" className="text-destructive" onClick={() => setDeleteId(s.id)}>
                Delete
              </Button>
            </div>
            {deleteId === s.id && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-muted-foreground">Replacement if in use:</span>
                <Select value={replacement} onValueChange={setReplacement}>
                  <SelectTrigger className="h-9 w-40 rounded-xl"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>None (block if used)</SelectItem>
                    {rows.filter((x) => x.id !== s.id && x.is_active).map((x) => (
                      <SelectItem key={x.id} value={x.id}>{x.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button type="button" size="sm" variant="secondary" onClick={() => { onDelete(s.id, replacement); setDeleteId(null); }}>
                  Confirm delete
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <form onSubmit={onAdd} className="flex flex-wrap gap-2">
        <Input placeholder={`New ${title.toLowerCase()}`} value={newName} onChange={(e) => onNewName(e.target.value)} className="h-10 min-w-[140px] flex-1 rounded-xl" />
        <input
          type="color"
          value={newColor}
          onChange={(e) => onNewColor(e.target.value)}
          className={cn(statusColorInputClass, "size-10")}
          aria-label="New status colour"
        />
        <Button size="icon" className="h-10 w-10 rounded-xl" aria-label="Add"><Plus /></Button>
      </form>
    </section>
  );
}
