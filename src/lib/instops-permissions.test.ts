import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  buildMe,
  canArchiveOrRestore,
  canChangeAccountStatus,
  canChangeAdsStatus,
  canBulkCreateAccounts,
  canCreateAccounts,
  canEditAccountFields,
  canManageAccountStatuses,
  canManageAdsStatuses,
  canManageSignupRequests,
  canRevealCredentials,
  canViewAccount,
  canViewReports,
  credentialRevealAuditEntry,
  DEFAULT_EMPLOYEE_PERMISSIONS,
  EMPTY_MANAGER_PERMISSIONS,
  filterInventoryAccounts,
  pickAccountUpdatePatch,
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
  can_bulk_create_accounts: true,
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
  can_manage_account_statuses: true,
  can_manage_ads_statuses: true,
  can_manage_signup_requests: true,
};

describe("InstaOps permissions (UI mirror of server rules)", () => {
  const admin = buildMe(["admin"], null);
  const manager = buildMe(["manager"], fullManagerPerms);
  const managerLocked = buildMe(["manager"], EMPTY_MANAGER_PERMISSIONS);
  const employee = buildMe(["employee"], null, employeeA);
  const employeeNotesOnly = buildMe(["employee"], null, employeeA, {
    can_edit_notes: true,
    can_change_account_status: false,
    can_change_ads_status: false,
    can_reveal_credentials: false,
  });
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

  it("status catalogue permissions are independent", () => {
    const accountCatalogOnly = buildMe(["manager"], {
      ...EMPTY_MANAGER_PERMISSIONS,
      can_manage_account_statuses: true,
    });
    const adsCatalogOnly = buildMe(["manager"], {
      ...EMPTY_MANAGER_PERMISSIONS,
      can_manage_ads_statuses: true,
    });
    expect(canManageAccountStatuses(admin)).toBe(true);
    expect(canManageAdsStatuses(admin)).toBe(true);
    expect(canManageAccountStatuses(managerLocked)).toBe(false);
    expect(canManageAdsStatuses(managerLocked)).toBe(false);
    expect(canManageAccountStatuses(accountCatalogOnly)).toBe(true);
    expect(canManageAdsStatuses(accountCatalogOnly)).toBe(false);
    expect(canManageAccountStatuses(adsCatalogOnly)).toBe(false);
    expect(canManageAdsStatuses(adsCatalogOnly)).toBe(true);
  });

  it("bulk create permission is independent from single create", () => {
    const bulkOnly = buildMe(["manager"], {
      ...EMPTY_MANAGER_PERMISSIONS,
      can_bulk_create_accounts: true,
    });
    const singleOnly = buildMe(["manager"], {
      ...EMPTY_MANAGER_PERMISSIONS,
      can_create_accounts: true,
    });
    expect(canBulkCreateAccounts(bulkOnly)).toBe(true);
    expect(canCreateAccounts(bulkOnly)).toBe(false);
    expect(canBulkCreateAccounts(singleOnly)).toBe(false);
    expect(canCreateAccounts(singleOnly)).toBe(true);
  });

  it("employee sees assigned accounts; default edit includes notes and statuses", () => {
    expect(canViewAccount(employee, acc)).toBe(true);
    expect(canViewAccount(employee, unassigned)).toBe(false);
    expect(canChangeAccountStatus(employee, acc)).toBe(true);
    expect(canChangeAdsStatus(employee, acc)).toBe(true);
    expect(canEditAccountFields(employee, acc)).toEqual({
      notes: true,
      statuses: true,
      username: false,
      employee: false,
      credentials: false,
      archive: false,
    });
    expect(canRevealCredentials(employee, acc)).toBe(false);
    expect(
      pickAccountUpdatePatch(employee, acc, {
        notes: "x",
        account_status_id: "st-2",
        ads_status_id: "ad-2",
        username: "hacked",
      }),
    ).toEqual({ notes: "x", account_status_id: "st-2", ads_status_id: "ad-2" });
  });

  it("employee respects admin-configured status denials", () => {
    expect(canChangeAccountStatus(employeeNotesOnly, acc)).toBe(false);
    expect(canChangeAdsStatus(employeeNotesOnly, acc)).toBe(false);
    expect(canEditAccountFields(employeeNotesOnly, acc).statuses).toBe(false);
    expect(
      pickAccountUpdatePatch(employeeNotesOnly, acc, {
        notes: "ok",
        account_status_id: "st-2",
        username: "hacked",
      }),
    ).toEqual({ notes: "ok" });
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

  it("default employee permissions match product defaults", () => {
    expect(DEFAULT_EMPLOYEE_PERMISSIONS).toEqual({
      can_edit_notes: true,
      can_change_account_status: true,
      can_change_ads_status: true,
      can_reveal_credentials: false,
    });
  });

  it("employee can reveal credentials on assigned account when granted", () => {
    const employeeReveal = buildMe(["employee"], null, employeeA, {
      can_edit_notes: true,
      can_change_account_status: true,
      can_change_ads_status: true,
      can_reveal_credentials: true,
    });
    expect(canRevealCredentials(employee, acc)).toBe(false);
    expect(canRevealCredentials(employeeReveal, acc)).toBe(true);
    expect(canRevealCredentials(employeeReveal, unassigned)).toBe(false);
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

describe("migration 0017 manager bulk create accounts (static)", () => {
  const sql = readFileSync(
    join(process.cwd(), "drizzle/migrations/0017_manager_bulk_create_accounts.sql"),
    "utf8",
  );

  it("adds bulk create flag and RPC auth helper", () => {
    expect(sql).toContain("can_bulk_create_accounts");
    expect(sql).toContain("bulk_create_accounts");
    expect(sql).toContain("manager_can_create_ig_account");
  });
});

describe("migration 0016 bulk usernames taken (static)", () => {
  const sql = readFileSync(
    join(process.cwd(), "drizzle/migrations/0016_bulk_usernames_taken_check.sql"),
    "utf8",
  );

  it("defines authorized username duplicate check", () => {
    expect(sql).toContain("ig_accounts_usernames_taken");
    expect(sql).toContain("create_accounts");
  });
});

describe("migration 0015 create account with credentials (static)", () => {
  const sql = readFileSync(
    join(process.cwd(), "drizzle/migrations/0015_create_account_with_credentials.sql"),
    "utf8",
  );

  it("creates account and encrypts credentials atomically", () => {
    expect(sql).toContain("create_ig_account_with_credentials");
    expect(sql).toContain("extensions.pgp_sym_encrypt");
    expect(sql).toContain("slug = 'working'");
    expect(sql).toContain("slug = 'not-running'");
  });
});

describe("migration 0014 employee reveal credentials (static)", () => {
  const sql = readFileSync(
    join(process.cwd(), "drizzle/migrations/0014_employee_reveal_credentials.sql"),
    "utf8",
  );

  it("adds employee reveal flag and RPC branch", () => {
    expect(sql).toContain("can_reveal_credentials");
    expect(sql).toContain("reveal_credentials");
    expect(sql).toContain("employee_can");
    expect(sql).toContain("employee_id = uid");
  });
});

describe("migration 0013 pgcrypto qualified credentials (static)", () => {
  const sql = readFileSync(
    join(process.cwd(), "drizzle/migrations/0013_pgcrypto_qualified_credentials.sql"),
    "utf8",
  );

  it("uses extensions schema for pgcrypto and preserves RPC grants", () => {
    expect(sql).toContain("extensions.pgp_sym_encrypt");
    expect(sql).toContain("extensions.pgp_sym_decrypt");
    expect(sql).not.toMatch(/(?<!extensions\.)pgp_sym_encrypt\(/);
    expect(sql).not.toMatch(/(?<!extensions\.)pgp_sym_decrypt\(/);
    expect(sql).toContain("GRANT EXECUTE ON FUNCTION public.set_account_credentials(uuid, text, text)");
    expect(sql).toContain("GRANT EXECUTE ON FUNCTION public.reveal_account_credentials(uuid, text[])");
  });
});

describe("migration 0012 manager status catalogue permissions (static)", () => {
  const sql = readFileSync(
    join(process.cwd(), "drizzle/migrations/0012_manager_status_catalogue_permissions.sql"),
    "utf8",
  );

  it("adds catalogue flags and enforces RLS + delete RPCs", () => {
    expect(sql).toContain("can_manage_account_statuses");
    expect(sql).toContain("can_manage_ads_statuses");
    expect(sql).toContain("manage_account_statuses");
    expect(sql).toContain("manage_ads_statuses");
    expect(sql).toContain("account statuses manage write");
    expect(sql).toContain("ads statuses manage write");
  });
});

describe("migration 0024 signup requests onboarding (static)", () => {
  const sql = readFileSync(
    join(process.cwd(), "drizzle/migrations/0024_signup_requests_onboarding.sql"),
    "utf8",
  );
  const lower = sql.toLowerCase();

  it("does not drop core tables or store passwords", () => {
    expect(lower).not.toMatch(/drop table public\.(ig_accounts|profiles|user_roles)/);
    expect(lower).not.toMatch(/password text/);
  });

  it("defines signup workflow and manager permission", () => {
    expect(sql).toContain("signup_requests");
    expect(sql).toContain("can_manage_signup_requests");
    expect(sql).toContain("decide_signup_request");
    expect(sql).toContain("signup_intent");
    expect(sql).toContain("has_app_access");
  });
});

describe("migration 0010 employee permissions (static)", () => {
  const sql = readFileSync(join(process.cwd(), "drizzle/migrations/0010_employee_permissions.sql"), "utf8");

  it("defines employee_can and set_employee_permissions", () => {
    expect(sql).toContain("employee_permissions");
    expect(sql).toContain("employee_can");
    expect(sql).toContain("set_employee_permissions");
  });
});
