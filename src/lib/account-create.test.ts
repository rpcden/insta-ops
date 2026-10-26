import { describe, expect, it } from "vitest";

import {
  normalizeInstagramUsername,
  validateNewAccountPassword,
  validateNewAccountUsername,
} from "@/lib/account-create";

describe("new account form validation", () => {
  it("normalizes and validates usernames", () => {
    expect(normalizeInstagramUsername("@Brand.new")).toBe("Brand.new");
    expect(validateNewAccountUsername("valid_user")).toBeNull();
    expect(validateNewAccountUsername("bad name")).toMatch(/Invalid username/);
  });

  it("requires a non-empty password", () => {
    expect(validateNewAccountPassword("secret")).toBeNull();
    expect(validateNewAccountPassword("   ")).toBe("Password is required");
  });
});
