import { describe, expect, it } from "vitest";
import { buildMe, canManageSignupRequests, EMPTY_MANAGER_PERMISSIONS } from "@/lib/instops-permissions";
import { hasAppAccess } from "@/lib/signup-access";

describe("signup access", () => {
  it("grants app access only with admin, manager, or employee role", () => {
    expect(hasAppAccess(["admin"])).toBe(true);
    expect(hasAppAccess(["manager"])).toBe(true);
    expect(hasAppAccess(["employee"])).toBe(true);
    expect(hasAppAccess([])).toBe(false);
  });

  it("allows signup review for admin or permitted manager", () => {
    const admin = buildMe(["admin"], null);
    const mgr = buildMe(["manager"], { ...EMPTY_MANAGER_PERMISSIONS, can_manage_signup_requests: true });
    const mgrOff = buildMe(["manager"], EMPTY_MANAGER_PERMISSIONS);
    expect(canManageSignupRequests(admin)).toBe(true);
    expect(canManageSignupRequests(mgr)).toBe(true);
    expect(canManageSignupRequests(mgrOff)).toBe(false);
  });
});
