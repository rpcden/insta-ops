import type { Database } from "@/integrations/supabase/types";

export type Role = Database["public"]["Enums"]["app_role"];
export type Account = Database["public"]["Tables"]["ig_accounts"]["Row"];

export type ManagerPermissions = {
  can_view_inventory: boolean;
  can_view_account_details: boolean;
  can_create_accounts: boolean;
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
};

export const EMPTY_MANAGER_PERMISSIONS: ManagerPermissions = {
  can_view_inventory: false,
  can_view_account_details: false,
  can_create_accounts: false,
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
};

/** Mirrors client UI gates; Postgres RLS + triggers are authoritative. */
export type InstopsMe = {
  id: string;
  roles: Role[];
  isAdmin: boolean;
  isManager: boolean;
  isEmployee: boolean;
  managerPermissions: ManagerPermissions | null;
};

/** Mirrors Postgres: employee role + row assigned to auth user id (not a client-supplied id). */
export function isAssignedEmployee(me: InstopsMe, acc: Account) {
  if (me.isAdmin || me.isManager) return false;
  if (acc.employee_id !== me.id) return false;
  return me.isEmployee || me.roles.includes("employee");
}

export function buildMe(
  roles: Role[],
  managerPermissions: ManagerPermissions | null,
  id = "user-1",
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
  };
}

export function mp(me: InstopsMe): ManagerPermissions {
  return me.managerPermissions ?? EMPTY_MANAGER_PERMISSIONS;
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
    return {
      notes: true,
      statuses: false,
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
  return false;
}

export function canChangeAdsStatus(me: InstopsMe, acc: Account) {
  if (me.isAdmin) return true;
  if (me.isManager && canViewAccount(me, acc)) return mp(me).can_change_ads_status;
  return false;
}

export function canRevealCredentials(me: InstopsMe, acc: Account) {
  if (me.isAdmin) return true;
  if (me.isManager && canViewAccount(me, acc)) return mp(me).can_reveal_credentials;
  return false;
}

export function canArchiveOrRestore(me: InstopsMe) {
  return me.isAdmin;
}

export function canCreateAccounts(me: InstopsMe) {
  return me.isAdmin || (me.isManager && mp(me).can_create_accounts);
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

/** Employees may persist notes only; server trigger enforces the same. */
export function pickAccountUpdatePatch(
  me: InstopsMe,
  acc: Account,
  changes: Partial<Account>,
): Partial<Account> {
  if (!isAssignedEmployee(me, acc)) return changes;
  const notes = changes.notes;
  return notes !== undefined ? { notes } : {};
}
