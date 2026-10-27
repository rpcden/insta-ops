import { describe, expect, it } from "vitest";
import { validateEmail, validateFullName, validatePasswordPair } from "@/lib/auth-password";

describe("auth password validation", () => {
  it("requires matching passwords of minimum length", () => {
    expect(validatePasswordPair("short", "short")).toMatch(/at least/);
    expect(validatePasswordPair("longenough", "different")).toMatch(/do not match/);
    expect(validatePasswordPair("longenough", "longenough")).toBeNull();
  });

  it("validates email and full name", () => {
    expect(validateEmail("")).toMatch(/required/);
    expect(validateEmail("bad")).toMatch(/valid email/);
    expect(validateEmail("user@example.com")).toBeNull();
    expect(validateFullName("  ")).toMatch(/required/);
    expect(validateFullName("Jane Doe")).toBeNull();
  });
});
