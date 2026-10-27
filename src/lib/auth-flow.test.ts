import { afterEach, describe, expect, it } from "vitest";
import {
  clearPasswordRecoveryPending,
  isPasswordRecoveryPending,
  markPasswordRecoveryPending,
  shouldDeferAuthenticatedRedirect,
  urlIndicatesPasswordRecovery,
} from "@/lib/auth-flow";

describe("auth-flow password recovery", () => {
  afterEach(() => {
    clearPasswordRecoveryPending();
  });

  it("detects recovery tokens in URL", () => {
    expect(urlIndicatesPasswordRecovery("https://app.example/auth/reset-password#type=recovery")).toBe(true);
    expect(urlIndicatesPasswordRecovery("https://app.example/auth/confirm?code=abc")).toBe(false);
  });

  it("defers redirect on reset-password and confirm routes", () => {
    expect(shouldDeferAuthenticatedRedirect("/auth/reset-password")).toBe(true);
    expect(shouldDeferAuthenticatedRedirect("/auth/confirm")).toBe(true);
    expect(shouldDeferAuthenticatedRedirect("/auth")).toBe(false);
  });

  it("defers redirect globally while recovery is pending", () => {
    markPasswordRecoveryPending();
    expect(isPasswordRecoveryPending()).toBe(true);
    expect(shouldDeferAuthenticatedRedirect("/home")).toBe(true);
  });
});
