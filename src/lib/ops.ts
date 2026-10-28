import { useCallback, useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { buildMe, EMPTY_MANAGER_PERMISSIONS, type ManagerPermissions } from "@/lib/instops-permissions";
import { normalizeAppRole, primaryAppRole, type Role as AppRole } from "@/lib/roles";

export type Role = AppRole;
export type Account = Database["public"]["Tables"]["ig_accounts"]["Row"];
export type Profile = Database["public"]["Tables"]["profiles"]["Row"];
export type Team = Database["public"]["Tables"]["teams"]["Row"];
export type ActivityLog = Database["public"]["Tables"]["activity_logs"]["Row"];
export type AccountStatusRow = Database["public"]["Tables"]["account_statuses"]["Row"];
export type AdsStatusRow = Database["public"]["Tables"]["ads_statuses"]["Row"];

export type Tone = "good" | "warn" | "bad" | "info" | "neutral";

export const ROLE_LABEL: Record<Role, string> = {
  admin: "Admin",
  manager: "Manager",
  employee: "Employee",
};
export const ROLES = Object.keys(ROLE_LABEL) as Role[];

export const MANAGER_PERMISSION_LABELS: Record<string, string> = {
  can_view_inventory: "View account inventory",
  can_view_account_details: "View account details",
  can_create_accounts: "Create accounts",
  can_bulk_create_accounts: "Bulk add accounts",
  can_edit_account_fields: "Edit account fields (username)",
  can_edit_notes: "Edit notes",
  can_change_account_status: "Change account status",
  can_change_ads_status: "Change ads status",
  can_assign_employees: "Assign accounts to employees",
  can_bulk_edit: "Bulk edit accounts",
  can_view_reports: "View reports",
  can_export_data: "Export data (CSV)",
  can_reveal_credentials: "Reveal credentials",
  can_view_activity: "View activity / audit history",
  can_set_credentials: "Set / rotate credentials",
  can_manage_account_statuses: "Manage account statuses",
  can_manage_ads_statuses: "Manage ads statuses",
  can_manage_signup_requests: "Review signup requests",
};

export const MANAGER_PERMISSION_DESCRIPTIONS: Partial<Record<keyof ManagerPermissions, string>> = {
  can_bulk_create_accounts:
    "Import multiple Instagram accounts from paste or CSV on Home (independent of single-account create).",
  can_manage_account_statuses:
    "Create, edit, and delete account status labels and colours in the catalogue (independent of changing status on accounts).",
  can_manage_ads_statuses:
    "Create, edit, and delete ads status labels and colours in the catalogue (independent of changing ads status on accounts).",
  can_manage_signup_requests:
    "Approve or reject employee signup requests (Admin always has this access).",
};

export const FIELD_LABEL: Record<string, string> = {
  account_status: "Account status",
  ads_status: "Ads status",
  notes: "Notes",
  employee: "Assigned employee",
  instagram_username: "Username",
  password: "Password",
  two_factor: "2FA / backup",
  credential_reveal: "Credential reveal",
};

export function statusTone(slug: string | null | undefined): Tone {
  if (!slug) return "neutral";
  if (["perfect", "active", "working", "funded"].includes(slug)) return "good";
  if (["checkpoint", "message-restriction", "verification-required", "review", "pending", "need-funds"].includes(slug)) return "warn";
  if (["disabled", "suspended", "error", "ad-error", "restricted", "funding-error"].includes(slug)) return "bad";
  return "info";
}

export function timeAgo(iso: string | null) {
  if (!iso) return "";
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export function useMe() {
  return useQuery({
    queryKey: ["me"],
    queryFn: async () => {
      const { data: sessionData } = await supabase.auth.getSession();
      const user = sessionData.session?.user;
      if (!user) throw new Error("Not signed in");
      const [profileRes, rolesRes, mgrPermsRes, empPermsRes] = await Promise.all([
        supabase.from("profiles").select("id, full_name, created_at").eq("id", user.id).maybeSingle(),
        supabase.from("user_roles").select("role").eq("user_id", user.id),
        supabase.from("manager_permissions").select("*").eq("user_id", user.id).maybeSingle(),
        supabase.from("employee_permissions").select("*").eq("user_id", user.id).maybeSingle(),
      ]);
      if (profileRes.error) throw profileRes.error;
      if (rolesRes.error) throw rolesRes.error;
      if (mgrPermsRes.error) throw mgrPermsRes.error;
      if (empPermsRes.error && !/employee_permissions/i.test(empPermsRes.error.message)) {
        throw empPermsRes.error;
      }

      const r = (rolesRes.data ?? []).map((x) => normalizeAppRole(x.role));
      const mgrPerms = mgrPermsRes.data;
      const isManager = r.includes("manager") && !r.includes("admin");
      const isEmployeeRole = r.includes("employee") && !r.includes("admin") && !isManager;
      const empPerms = empPermsRes.data;
      const employeePermissions = isEmployeeRole && empPerms
        ? {
            can_edit_notes: empPerms.can_edit_notes,
            can_change_account_status: empPerms.can_change_account_status,
            can_change_ads_status: empPerms.can_change_ads_status,
            can_reveal_credentials: empPerms.can_reveal_credentials ?? false,
          }
        : isEmployeeRole
          ? null
          : null;
      const managerPermissions = isManager && mgrPerms
        ? {
            can_view_inventory: mgrPerms.can_view_inventory,
            can_view_account_details: mgrPerms.can_view_account_details,
            can_create_accounts: mgrPerms.can_create_accounts,
            can_bulk_create_accounts: mgrPerms.can_bulk_create_accounts ?? false,
            can_edit_account_fields: mgrPerms.can_edit_account_fields,
            can_edit_notes: mgrPerms.can_edit_notes,
            can_change_account_status: mgrPerms.can_change_account_status,
            can_change_ads_status: mgrPerms.can_change_ads_status,
            can_assign_employees: mgrPerms.can_assign_employees,
            can_bulk_edit: mgrPerms.can_bulk_edit,
            can_view_reports: mgrPerms.can_view_reports,
            can_export_data: mgrPerms.can_export_data,
            can_reveal_credentials: mgrPerms.can_reveal_credentials,
            can_view_activity: mgrPerms.can_view_activity,
            can_set_credentials: mgrPerms.can_set_credentials,
            can_manage_account_statuses: mgrPerms.can_manage_account_statuses ?? false,
            can_manage_ads_statuses: mgrPerms.can_manage_ads_statuses ?? false,
            can_manage_signup_requests: mgrPerms.can_manage_signup_requests ?? false,
          }
        : isManager
          ? { ...EMPTY_MANAGER_PERMISSIONS }
          : null;
      const core = buildMe(r, managerPermissions, user.id, employeePermissions);
      return {
        ...core,
        email: user.email ?? "",
        profile: profileRes.data,
        role: primaryAppRole(r),
        has: (role: Role) => r.includes(role),
      };
    },
    staleTime: 120_000,
  });
}

export function usePeople() {
  return useQuery({
    queryKey: ["people"],
    queryFn: async () => {
      const [p, r, e] = await Promise.all([
        supabase.from("profiles").select("id, full_name, created_at").order("full_name"),
        supabase.from("user_roles").select("user_id, role"),
        supabase.rpc("profile_emails"),
      ]);
      const emails = new Map((e.data ?? []).map((x) => [x.id, x.email]));
      const profiles: Profile[] = (p.data ?? []).map((x) => ({
        ...x,
        team_id: null,
        email: emails.get(x.id) ?? null,
      }));
      const roles = r.data ?? [];
      const byId = new Map(profiles.map((x) => [x.id, x]));
      return {
        profiles,
        rolesOf: (id: string) =>
          roles.filter((x) => x.user_id === id).map((x) => normalizeAppRole(x.role)),
        name: (id: string | null) => (id ? byId.get(id)?.full_name || byId.get(id)?.email || "Unknown" : "Unassigned"),
        employees: profiles.filter((x) => roles.some((ur) => ur.user_id === x.id && ur.role === "employee")),
        managers: profiles.filter((x) => roles.some((ur) => ur.user_id === x.id && ur.role === "manager")),
      };
    },
    staleTime: 30_000,
  });
}

export function useAccountStatuses() {
  return useQuery({
    queryKey: ["account-statuses"],
    queryFn: async () => {
      const { data, error } = await supabase.from("account_statuses").select("*").order("sort_order");
      if (error) throw error;
      return data as AccountStatusRow[];
    },
    staleTime: 120_000,
  });
}

export function useAdsStatuses() {
  return useQuery({
    queryKey: ["ads-statuses"],
    queryFn: async () => {
      const { data, error } = await supabase.from("ads_statuses").select("*").order("sort_order");
      if (error) throw error;
      return data as AdsStatusRow[];
    },
    staleTime: 120_000,
  });
}

export function useAccounts(includeArchived = false, options?: { enabled?: boolean; listColumns?: boolean }) {
  const listColumns = options?.listColumns ?? true;
  return useQuery({
    queryKey: ["accounts", includeArchived, listColumns ? "list" : "full"],
    enabled: options?.enabled ?? true,
    queryFn: async () => {
      let q = listColumns
        ? supabase
            .from("ig_accounts")
            .select(
              "id,internal_id,username,employee_id,account_status_id,ads_status_id,account_status,ads_status,updated_at,archived_at",
            )
        : supabase.from("ig_accounts").select("*");
      if (!includeArchived) q = q.is("archived_at", null);
      const { data, error } = await q.order("internal_id");
      if (error) throw error;
      return data as Account[];
    },
    staleTime: 30_000,
  });
}

export function useAccount(accountId: string | undefined) {
  return useQuery({
    queryKey: ["account", accountId],
    enabled: !!accountId,
    queryFn: async () => {
      const { data, error } = await supabase.from("ig_accounts").select("*").eq("id", accountId!).maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("Account not found");
      return data as Account;
    },
    staleTime: 30_000,
  });
}

export function useLogs() {
  return useQuery({
    queryKey: ["logs"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("activity_logs")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(1000);
      if (error) throw error;
      return data;
    },
    staleTime: 30_000,
  });
}

export function useAccountLogs(accountId: string | undefined, limit = 20, enabled = true) {
  return useQuery({
    queryKey: ["logs", "account", accountId, limit],
    enabled: !!accountId && enabled && limit > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("activity_logs")
        .select("*")
        .eq("account_id", accountId!)
        .order("created_at", { ascending: false })
        .limit(limit);
      if (error) throw error;
      return data as ActivityLog[];
    },
    staleTime: 30_000,
  });
}

export function useCredentialFlags(accountId: string | undefined) {
  return useQuery({
    queryKey: ["cred-flags", accountId],
    enabled: !!accountId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("account_credential_flags", { _account_id: accountId! });
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      return {
        hasPassword: !!(row as { has_password?: boolean })?.has_password,
        hasTwoFactor: !!(row as { has_two_factor?: boolean })?.has_two_factor,
      };
    },
  });
}

const LIVE_SYNC_DEBOUNCE_MS = 500;

/** Live updates: debounced cache refresh when tracked tables change. */
export function useLiveSync() {
  const qc = useQueryClient();
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const debouncedInvalidate = useCallback(
    (queryKey: readonly unknown[]) => {
      const key = JSON.stringify(queryKey);
      const existing = timers.current.get(key);
      if (existing) clearTimeout(existing);
      timers.current.set(
        key,
        setTimeout(() => {
          void qc.invalidateQueries({ queryKey: [...queryKey] });
          timers.current.delete(key);
        }, LIVE_SYNC_DEBOUNCE_MS),
      );
    },
    [qc],
  );

  useEffect(() => {
    const ch = supabase
      .channel("ops-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "ig_accounts" }, () => {
        debouncedInvalidate(["accounts"]);
        debouncedInvalidate(["account"]);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "activity_logs" }, () => {
        debouncedInvalidate(["logs"]);
        debouncedInvalidate(["logs", "account"]);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "account_statuses" }, () => {
        debouncedInvalidate(["account-statuses"]);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "ads_statuses" }, () => {
        debouncedInvalidate(["ads-statuses"]);
      })
      .subscribe();
    return () => {
      for (const t of timers.current.values()) clearTimeout(t);
      timers.current.clear();
      supabase.removeChannel(ch);
    };
  }, [debouncedInvalidate]);
}

export {
  buildMe,
  canEditAccountFields,
  canRevealCredentials,
  canArchiveOrRestore,
  canCreateAccounts,
  canBulkCreateAccounts,
  canViewReports,
  canExportData,
  canViewActivity,
  canViewAccount,
  canChangeAccountStatus,
  canChangeAdsStatus,
  canManageAccountStatuses,
  canManageAdsStatuses,
  canManageSignupRequests,
  filterInventoryAccounts,
  isAssignedEmployee,
  pickAccountUpdatePatch,
  redactActivityLogValue,
  credentialRevealAuditEntry,
  EMPTY_MANAGER_PERMISSIONS,
  DEFAULT_EMPLOYEE_PERMISSIONS,
  EMPLOYEE_PERMISSION_LABELS,
  type ManagerPermissions,
  type EmployeePermissions,
  type InstopsMe,
} from "@/lib/instops-permissions";

export function downloadCsv(filename: string, rows: (string | number | null)[][]) {
  const esc = (v: string | number | null) => {
    let s = v == null ? "" : String(v);
    if (/^[=+\-@]/.test(s)) s = "'" + s;
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = rows.map((r) => r.map(esc).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function resolveAccountStatus(
  acc: Account,
  catalog: AccountStatusRow[] | undefined,
  legacy?: Database["public"]["Enums"]["account_status"],
) {
  if (acc.account_status_id && catalog) {
    const row = catalog.find((s) => s.id === acc.account_status_id);
    if (row) return { id: row.id, name: row.name, slug: row.slug, color: row.color };
  }
  const slug = legacy ?? acc.account_status;
  return { id: acc.account_status_id, name: slug?.replace(/_/g, " ") ?? "—", slug: slug?.replace(/_/g, "-") ?? "", color: null };
}

export function resolveAdsStatus(
  acc: Account,
  catalog: AdsStatusRow[] | undefined,
  legacy?: Database["public"]["Enums"]["ads_status"],
) {
  if (acc.ads_status_id && catalog) {
    const row = catalog.find((s) => s.id === acc.ads_status_id);
    if (row) return { id: row.id, name: row.name, slug: row.slug, color: row.color };
  }
  const slug = legacy ?? acc.ads_status;
  return { id: acc.ads_status_id, name: slug?.replace(/_/g, " ") ?? "—", slug: slug?.replace(/_/g, "-") ?? "", color: null };
}
