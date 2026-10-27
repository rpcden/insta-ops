import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearPasswordRecoveryPending, markPasswordRecoveryPending } from "@/lib/auth-flow";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  resolvePostAuthPath: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getSession: mocks.getSession },
  },
}));

vi.mock("@/lib/app-access", () => ({
  resolvePostAuthPath: (...args: unknown[]) => mocks.resolvePostAuthPath(...args),
}));

import { redirectAuthenticatedUserIfAllowed } from "@/lib/auth-session-redirect";

describe("redirectAuthenticatedUserIfAllowed", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSession.mockResolvedValue({ data: { session: { user: { id: "u1" } } } });
    mocks.resolvePostAuthPath.mockResolvedValue("/home");
  });

  afterEach(() => {
    clearPasswordRecoveryPending();
  });

  it("does not redirect from reset-password when a recovery session exists", async () => {
    const navigate = vi.fn();
    const redirected = await redirectAuthenticatedUserIfAllowed("/auth/reset-password", navigate);
    expect(redirected).toBe(false);
    expect(navigate).not.toHaveBeenCalled();
    expect(mocks.resolvePostAuthPath).not.toHaveBeenCalled();
  });

  it("still does not redirect after 3+ seconds on reset-password (simulated polling)", async () => {
    vi.useFakeTimers();
    const navigate = vi.fn();

    await redirectAuthenticatedUserIfAllowed("/auth/reset-password", navigate);
    await vi.advanceTimersByTimeAsync(3500);
    await redirectAuthenticatedUserIfAllowed("/auth/reset-password", navigate);

    expect(navigate).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("redirects normal sign-in when not on deferred routes", async () => {
    const navigate = vi.fn();
    const redirected = await redirectAuthenticatedUserIfAllowed("/auth", navigate);
    expect(redirected).toBe(true);
    expect(navigate).toHaveBeenCalledWith({ to: "/home", replace: true });
  });

  it("does not redirect other routes while password recovery is pending", async () => {
    markPasswordRecoveryPending();
    const navigate = vi.fn();
    await redirectAuthenticatedUserIfAllowed("/", navigate);
    expect(navigate).not.toHaveBeenCalled();
  });
});
