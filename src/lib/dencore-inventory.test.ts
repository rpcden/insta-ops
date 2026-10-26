import { describe, expect, it } from "vitest";

import { validateNewAccountPassword, validateNewAccountUsername } from "@/lib/account-create";
import { resolveAccountStatus, resolveAdsStatus, type Account } from "@/lib/ops";

/** Account create prerequisites and list resolution (no live Supabase). */
describe("Dencore inventory flows", () => {
  const acc = {
    id: "a1",
    internal_id: "IG-1013",
    username: "brand.new",
    account_status_id: "s1",
    ads_status_id: "d1",
    account_status: "working",
    ads_status: "active",
  } as Account;

  it("resolves catalogue labels for list/detail when FKs are set", () => {
    const catalog = [{ id: "s1", name: "Working", slug: "working", sort_order: 0, is_active: true, color: null, description: null, created_at: "" }];
    const ads = [{ id: "d1", name: "Not Running", slug: "not-running", sort_order: 0, is_active: true, color: null, description: null, created_at: "" }];
    expect(resolveAccountStatus(acc, catalog).name).toBe("Working");
    expect(resolveAdsStatus(acc, ads).name).toBe("Not Running");
  });

  it("new account form requires password validation before RPC", () => {
    expect(validateNewAccountUsername("brand.new")).toBeNull();
    expect(validateNewAccountPassword("")).toMatch(/required/i);
  });
});
