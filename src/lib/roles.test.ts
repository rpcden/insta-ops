import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { isSupportedAppRole, normalizeAppRole, primaryAppRole } from "@/lib/roles";

describe("app_role normalization", () => {
  it("maps legacy labels to supported roles", () => {
    expect(normalizeAppRole("team_leader")).toBe("manager");
    expect(normalizeAppRole("account_manager")).toBe("employee");
    expect(normalizeAppRole("ads_manager")).toBe("employee");
    expect(normalizeAppRole("funding_manager")).toBe("employee");
    expect(normalizeAppRole("manager")).toBe("manager");
  });

  it("picks primary role for UI selection", () => {
    expect(primaryAppRole(["employee", "manager"])).toBe("manager");
    expect(primaryAppRole(["admin", "employee"])).toBe("admin");
    expect(primaryAppRole(["team_leader"])).toBe("manager");
  });

  it("only allows supported values for writes", () => {
    expect(isSupportedAppRole("manager")).toBe(true);
    expect(isSupportedAppRole("team_leader")).toBe(false);
  });
});

describe("migration 0006 app_role manager enum safe (static)", () => {
  const sql = readFileSync(join(process.cwd(), "drizzle/migrations/0006_app_role_manager_enum_safe.sql"), "utf8");

  it("drops has_role-dependent policies before dropping has_role", () => {
    expect(sql).toContain("_instops_drop_all_has_role_policies");
    expect(sql).toMatch(/PERFORM public\._instops_drop_all_has_role_policies\(\)/);
    const dropFnIdx = sql.indexOf("DROP FUNCTION IF EXISTS public.has_role(uuid, public.app_role)");
    const dropPoliciesIdx = sql.indexOf("_instops_drop_all_has_role_policies()");
    expect(dropPoliciesIdx).toBeGreaterThan(-1);
    expect(dropFnIdx).toBeGreaterThan(dropPoliciesIdx);
    expect(sql.toLowerCase()).not.toMatch(/drop function[^;]*cascade/);
  });

  it("creates admin | manager | employee and maps legacy roles", () => {
    expect(sql).toContain("CREATE TYPE public.app_role AS ENUM ('admin', 'manager', 'employee')");
    expect(sql).toContain("WHEN 'team_leader' THEN 'manager'");
    expect(sql).toContain("WHEN 'account_manager' THEN 'employee'");
  });

  it("restores RLS after enum swap", () => {
    expect(sql).toContain("_instops_restore_all_rls_after_enum");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.has_role");
    expect(sql).not.toMatch(/truncate table/i);
  });
});
