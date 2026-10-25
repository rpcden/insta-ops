import type { Database } from "@/integrations/supabase/types";

export type Role = Database["public"]["Enums"]["app_role"];

const SUPPORTED: Role[] = ["admin", "manager", "employee"];

/** Maps legacy DB enum labels to InstaOps roles (for reads before/after migration). */
export function normalizeAppRole(raw: string): Role {
  switch (raw) {
    case "admin":
    case "manager":
    case "employee":
      return raw;
    case "team_leader":
      return "manager";
    case "account_manager":
    case "ads_manager":
    case "funding_manager":
      return "employee";
    default:
      return "employee";
  }
}

export function primaryAppRole(roles: string[]): Role {
  const normalized = roles.map(normalizeAppRole);
  if (normalized.includes("admin")) return "admin";
  if (normalized.includes("manager")) return "manager";
  return "employee";
}

export function isSupportedAppRole(value: string): value is Role {
  return (SUPPORTED as string[]).includes(value);
}
