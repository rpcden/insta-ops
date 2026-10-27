import type { Role } from "@/lib/roles";

/** User may use InstaOps dashboards (admin, manager, or employee). */
export function hasAppAccess(roles: Role[]): boolean {
  return roles.some((r) => r === "admin" || r === "manager" || r === "employee");
}
