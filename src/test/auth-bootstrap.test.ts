import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const authHandlers: Array<(event: string, session: { user: { id: string } } | null) => void> = [];

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  onAuthStateChange: vi.fn((cb: (event: string, session: { user: { id: string } } | null) => void) => {
    authHandlers.push(cb);
    return { data: { subscription: { unsubscribe: vi.fn() } } };
  }),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: mocks.getSession,
      onAuthStateChange: mocks.onAuthStateChange,
    },
  },
}));

import { ensureAuthBootstrapped, resetAuthBootstrapForTests } from "@/lib/auth-bootstrap.client";

describe("ensureAuthBootstrapped", () => {
  beforeEach(() => {
    resetAuthBootstrapForTests();
    authHandlers.length = 0;
    vi.clearAllMocks();
    mocks.getSession.mockResolvedValue({ data: { session: null } });
  });

  afterEach(() => {
    resetAuthBootstrapForTests();
  });

  it("resolves after INITIAL_SESSION with session", async () => {
    const session = { user: { id: "abcd-1234-5678-90ab" } };
    const promise = ensureAuthBootstrapped();
    expect(authHandlers.length).toBeGreaterThan(0);
    authHandlers[authHandlers.length - 1]!("INITIAL_SESSION", session);
    await expect(promise).resolves.toBe(session);
  });

  it("uses getSession on subsequent calls after bootstrap", async () => {
    const session = { user: { id: "user-one" } };
    const first = ensureAuthBootstrapped();
    authHandlers[0]!("INITIAL_SESSION", session);
    await first;

    mocks.getSession.mockResolvedValue({ data: { session } });
    await expect(ensureAuthBootstrapped()).resolves.toBe(session);
    expect(mocks.getSession).toHaveBeenCalled();
  });
});
