import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  buildMe,
  canArchiveOrRestore,
  canCreateAccounts,
  canEditAccountFields,
  canRevealCredentials,
  canViewAccount,
  canViewReports,
  pickAccountUpdatePatch,
  credentialRevealAuditEntry,
  EMPTY_MANAGER_PERMISSIONS,
  filterInventoryAccounts,
  redactActivityLogValue,
  type Account,
  type ManagerPermissions,
} from "@/lib/instops-permissions";

const employeeA = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

function account(overrides: Partial<Account> = {}): Account {
  return {
    id: "acc-1",
    internal_id: "IG-1001",
    username: "demo.user",
    username_normalized: "demo.user",
    account_status: "working",
    ads_status: "not_running",
    account_status_id: "st-1",
    ads_status_id: "ad-1",
    team_id: null,
    notes: "",
    profile_url: null,
    archived_at: null,
    archived_by: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    updated_by: null,
    employee_id: employeeA,
    team_leader_id: null,
    account_manager_id: null,
    ads_manager_id: null,
    error_description: "",
    funding_status: "funded",
    ...overrides,
  };
}

const fullManagerPerms: ManagerPermissions = {
  can_view_inventory: true,
  can_view_account_details: true,
  can_create_accounts: true,
  can_edit_account_fields: true,
  can_edit_notes: true,
  can_change_account_status: true,
  can_change_ads_status: true,
  can_assign_employees: true,
  can_bulk_edit: true,
  can_view_reports: true,
  can_export_data: true,
  can_reveal_credentials: true,
  can_view_activity: true,
  can_set_credentials: true,
};

describe("InstaOps permissions (UI mirror of server rules)", () => {
  const admin = buildMe(["admin"], null);
  const manager = buildMe(["manager"], fullManagerPerms);
  const managerLocked = buildMe(["manager"], EMPTY_MANAGER_PERMISSIONS);
  const employee = buildMe(["employee"], null, employeeA);
  const acc = account();
  const unassigned = account({ id: "acc-2", employee_id: null });

  it("admin has full edit and archive", () => {
    expect(canEditAccountFields(admin, acc)).toMatchObject({ notes: true, archive: true, employee: true });
    expect(canArchiveOrRestore(admin)).toBe(true);
    expect(canCreateAccounts(admin)).toBe(true);
  });

  it("manager without grants cannot view or edit", () => {
    expect(canViewAccount(managerLocked, acc)).toBe(false);
    expect(canEditAccountFields(managerLocked, acc).notes).toBe(false);
    expect(canRevealCredentials(managerLocked, acc)).toBe(false);
    expect(canViewReports(managerLocked)).toBe(false);
  });

  it("manager with grants can view inventory and edit notes", () => {
    expect(canViewAccount(manager, acc)).toBe(true);
    expect(canEditAccountFields(manager, acc)).toMatchObject({ notes: true, archive: false });
    expect(canRevealCredentials(manager, acc)).toBe(true);
    expect(canViewReports(manager)).toBe(true);
  });

  it("employee sees assigned accounts only; notes-only edit", () => {
    expect(canViewAccount(employee, acc)).toBe(true);
    expect(canViewAccount(employee, unassigned)).toBe(false);
    expect(canEditAccountFields(employee, acc)).toEqual({
      notes: true,
      statuses: false,
      username: false,
      employee: false,
      credentials: false,
      archive: false,
    });
    expect(canRevealCredentials(employee, acc)).toBe(false);
    expect(
      pickAccountUpdatePatch(employee, acc, { notes: "x", username: "hacked" }),
    ).toEqual({ notes: "x" });
  });

  it("inventory listing excludes archived by default", () => {
    const rows = [
      account({ id: "1", archived_at: null }),
      account({ id: "2", archived_at: "2026-01-01T00:00:00Z" }),
    ];
    expect(filterInventoryAccounts(rows, false)).toHaveLength(1);
  });

  it("credential reveal audit records field names only", () => {
    expect(credentialRevealAuditEntry(["password", "twoFactor"]).new_value).toBe("password,twoFactor");
  });

  it("export redacts secret-related activity fields", () => {
    expect(redactActivityLogValue("password", "secret-value")).toBe("[redacted]");
    expect(redactActivityLogValue("notes", "hello")).toBe("hello");
  });
});

describe("migration 0004 safety review (static)", () => {
  const sql = readFileSync(join(process.cwd(), "drizzle/migrations/0004_instops_managers.sql"), "utf8");
  const lower = sql.toLowerCase();

  it("does not drop core data tables", () => {
    expect(lower).not.toMatch(/truncate table/);
    expect(lower).not.toMatch(/drop table public\.(ig_accounts|profiles|teams)/);
  });

  it("stores manager permissions and audits changes", () => {
    expect(sql).toContain("manager_permissions");
    expect(sql).toContain("security_audit_logs");
    expect(sql).toContain("set_manager_permissions");
  });

  it("renames team_leader to manager in enum migration path", () => {
    expect(sql).toContain("'team_leader' THEN 'manager'");
  });

  it("restricts account read visibility", () => {
    expect(sql).toContain("can_view_account(auth.uid(), id)");
    expect(lower).not.toMatch(/accounts read.*using \(true\)/);
  });
});
