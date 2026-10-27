import { describe, expect, it } from "vitest";
import { signupApprovalEmailText, signupRejectionEmailText } from "@/lib/transactional-email.server";

describe("transactional email copy", () => {
  it("includes approval sign-in message", () => {
    expect(signupApprovalEmailText()).toContain("approved");
    expect(signupApprovalEmailText()).toContain("sign in");
  });

  it("includes rejection reason when provided", () => {
    expect(signupRejectionEmailText()).not.toContain("Reason:");
    expect(signupRejectionEmailText("Not hiring")).toContain("Not hiring");
  });
});
