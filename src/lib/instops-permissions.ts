import type { Database } from "@/integrations/supabase/types";

export type Role = Database["public"]["Enums"]["app_role"];
export type Account = Database["public"]["Tables"]["ig_accounts"]["Row"];

export type ManagerPermissions = {
  can_view_inventory: boolean;
  can_view_account_details: boolean;
  can_create_accounts: boolean;
  can_bulk_create_accounts: boolean;
  can_edit_account_fields: boolean;
  can_edit_notes: boolean;
  can_change_account_status: boolean;
  can_change_ads_status: boolean;
  can_assign_employees: boolean;
  can_bulk_edit: boolean;
  can_view_reports: boolean;
  can_export_data: boolean;
  can_reveal_credentials: boolean;
  can_view_activity: boolean;
  can_set_credentials: boolean;
  can_manage_account_statuses: boolean;
  can_manage_ads_statuses: boolean;
  can_manage_signup_requests: boolean;
};

export type EmployeePermissions = {
  can_edit_notes: boolean;
  can_change_account_status: boolean;
  can_change_ads_status: boolean;
  can_reveal_credentials: boolean;
};

export const EMPTY_MANAGER_PERMISSIONS: ManagerPermissions = {
  can_view_inventory: false,
  can_view_account_details: false,
  can_create_accounts: false,
  can_bulk_create_accounts: false,
  can_edit_account_fields: false,
  can_edit_notes: false,
  can_change_account_status: false,
  can_change_ads_status: false,
  can_assign_employees: false,
  can_bulk_edit: false,
  can_view_reports: false,
  can_export_data: false,
  can_reveal_credentials: false,
  can_view_activity: false,
  can_set_credentials: false,
  can_manage_account_statuses: false,
  can_manage_ads_statuses: false,
  can_manage_signup_requests: false,
};

/** Matches DB defaults when no employee_permissions row exists yet. */
export const DEFAULT_EMPLOYEE_PERMISSIONS: EmployeePermissions = {
  can_edit_notes: true,
  can_change_account_status: true,
  can_change_ads_status: true,
  can_reveal_credentials: false,
};

export const EMPLOYEE_PERMISSION_LABELS: Record<keyof EmployeePermissions, string> = {
  can_edit_notes: "Edit notes on assigned accounts",
  can_change_account_status: "Change account status on assigned accounts",
  can_change_ads_status: "Change ads status on assigned accounts",
  can_reveal_credentials: "View and copy password / 2FA on assigned accounts",
};

/** Mirrors client UI gates; Postgres RLS + triggers are authoritative. */
export type InstopsMe = {
  id: string;
  roles: Role[];
  isAdmin: boolean;
  isManager: boolean;
  isEmployee: boolean;
  managerPermissions: ManagerPermissions | null;
  employeePermissions: EmployeePermissions | null;
};

/** Assigned to this auth user (profiles.id / auth.uid()), not another employee. */
export function isAccountAssignedToMe(me: InstopsMe, acc: Account) {
  return acc.employee_id != null && acc.employee_id === me.id;
}

/** Employee role may edit assigned accounts (mirrors RLS employee_id = auth.uid()). */
export function isAssignedEmployee(me: InstopsMe, acc: Account) {
  if (me.isAdmin || me.isManager) return false;
  if (!isAccountAssignedToMe(me, acc)) return false;
  return me.roles.includes("employee");
}

export function buildMe(
  roles: Role[],
  managerPermissions: ManagerPermissions | null,
  id = "user-1",
  employeePermissions: EmployeePermissions | null = null,
): InstopsMe {
  const isAdmin = roles.includes("admin");
  const isManager = roles.includes("manager") && !isAdmin;
  const isEmployee = roles.includes("employee") && !isAdmin && !isManager;
  return {
    id,
    roles,
    isAdmin,
    isManager,
    isEmployee,
    managerPermissions: isManager ? managerPermissions : null,
    employeePermissions: isEmployee ? (employeePermissions ?? DEFAULT_EMPLOYEE_PERMISSIONS) : null,
  };
}

export function mp(me: InstopsMe): ManagerPermissions {
  return me.managerPermissions ?? EMPTY_MANAGER_PERMISSIONS;
}

export function ep(me: InstopsMe): EmployeePermissions {
  if (!me.isEmployee && !me.roles.includes("employee")) {
    return {
      can_edit_notes: false,
      can_change_account_status: false,
      can_change_ads_status: false,
      can_reveal_credentials: false,
    };
  }
  return { ...DEFAULT_EMPLOYEE_PERMISSIONS, ...(me.employeePermissions ?? {}) };
}

export function canViewAccount(me: InstopsMe, acc: Account) {
  if (me.isAdmin) return true;
  if (me.isManager) return mp(me).can_view_inventory || mp(me).can_view_account_details;
  if (isAssignedEmployee(me, acc)) return true;
  return false;
}

export function canEditAccountFields(me: InstopsMe, acc: Account) {
  if (acc.archived_at && !me.isAdmin) {
    return {
      notes: false,
      statuses: false,
      username: false,
      employee: false,
      credentials: false,
      archive: false,
    };
  }
  if (me.isAdmin) {
    return {
      notes: true,
      statuses: true,
      username: true,
      employee: true,
      credentials: true,
      archive: true,
    };
  }
  if (me.isManager && canViewAccount(me, acc)) {
    const p = mp(me);
    return {
      notes: p.can_edit_notes,
      statuses: p.can_change_account_status || p.can_change_ads_status,
      username: p.can_edit_account_fields,
      employee: p.can_assign_employees,
      credentials: p.can_set_credentials,
      archive: false,
    };
  }
  if (isAssignedEmployee(me, acc)) {
    const p = ep(me);
    return {
      notes: p.can_edit_notes,
      statuses: p.can_change_account_status || p.can_change_ads_status,
      username: false,
      employee: false,
      credentials: false,
      archive: false,
    };
  }
  return {
    notes: false,
    statuses: false,
    username: false,
    employee: false,
    credentials: false,
    archive: false,
  };
}

export function canChangeAccountStatus(me: InstopsMe, acc: Account) {
  if (me.isAdmin) return true;
  if (me.isManager && canViewAccount(me, acc)) return mp(me).can_change_account_status;
  if (isAssignedEmployee(me, acc)) return ep(me).can_change_account_status;
  return false;
}

export function canChangeAdsStatus(me: InstopsMe, acc: Account) {
  if (me.isAdmin) return true;
  if (me.isManager && canViewAccount(me, acc)) return mp(me).can_change_ads_status;
  if (isAssignedEmployee(me, acc)) return ep(me).can_change_ads_status;
  return false;
}

export function canRevealCredentials(me: InstopsMe, acc: Account) {
  if (me.isAdmin) return true;
  if (me.isManager && canViewAccount(me, acc)) return mp(me).can_reveal_credentials;
  if (isAssignedEmployee(me, acc)) return ep(me).can_reveal_credentials;
  return false;
}

export function canArchiveOrRestore(me: InstopsMe) {
  return me.isAdmin;
}

export function canCreateAccounts(me: InstopsMe) {
  return me.isAdmin || (me.isManager && mp(me).can_create_accounts);
}

export function canBulkCreateAccounts(me: InstopsMe) {
  return me.isAdmin || (me.isManager && mp(me).can_bulk_create_accounts);
}

export function canViewReports(me: InstopsMe) {
  return me.isAdmin || (me.isManager && mp(me).can_view_reports);
}

export function canExportData(me: InstopsMe) {
  return me.isAdmin || (me.isManager && mp(me).can_export_data);
}

export function canViewActivity(me: InstopsMe) {
  return me.isAdmin || (me.isManager && mp(me).can_view_activity);
}

export function canManageAccountStatuses(me: InstopsMe) {
  return me.isAdmin || (me.isManager && mp(me).can_manage_account_statuses);
}

export function canManageAdsStatuses(me: InstopsMe) {
  return me.isAdmin || (me.isManager && mp(me).can_manage_ads_statuses);
}

export function canManageSignupRequests(me: InstopsMe) {
  return me.isAdmin || (me.isManager && mp(me).can_manage_signup_requests);
}

export function filterInventoryAccounts(accounts: Account[], includeArchived: boolean) {
  return includeArchived ? accounts : accounts.filter((a) => !a.archived_at);
}

export function redactActivityLogValue(field: string, value: string | null): string | null {
  if (field === "credential_reveal") return "[redacted]";
  if (field.includes("password") || field.includes("two_factor")) return "[redacted]";
  return value;
}

export function credentialRevealAuditEntry(fields: string[]) {
  return { field: "credential_reveal", old_value: null, new_value: fields.join(",") };
}

/** Strip disallowed columns before employee PATCH (server trigger is authoritative). */
export function pickAccountUpdatePatch(
  me: InstopsMe,
  acc: Account,
  changes: Partial<Account>,
): Partial<Account> {
  if (!isAssignedEmployee(me, acc)) return changes;
  const p = ep(me);
  const patch: Partial<Account> = {};
  if (changes.notes !== undefined && p.can_edit_notes) patch.notes = changes.notes;
  if (changes.account_status_id !== undefined && p.can_change_account_status) {
    patch.account_status_id = changes.account_status_id;
  }
  if (changes.ads_status_id !== undefined && p.can_change_ads_status) {
    patch.ads_status_id = changes.ads_status_id;
  }
  return patch;
}
