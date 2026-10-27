import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearPasswordRecoveryPending, markPasswordRecoveryPending } from "@/lib/auth-flow";
import { redirectAuthenticatedUserIfAllowed } from "@/lib/auth-session-redirect";

const navigate = vi.fn();
const getSession = vi.fn();
const exchangeCodeForSession = vi.fn();
const onAuthStateChange = vi.fn();

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: { component: React.ComponentType }) => ({ options: opts }),
  useNavigate: () => navigate,
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => <a href={to}>{children}</a>,
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: (...args: unknown[]) => getSession(...args),
      exchangeCodeForSession: (...args: unknown[]) => exchangeCodeForSession(...args),
      onAuthStateChange: (cb: (event: string, session: unknown) => void) => {
        onAuthStateChange(cb);
        queueMicrotask(() => cb("PASSWORD_RECOVERY", { user: { id: "u1" } }));
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      },
      updateUser: vi.fn(),
    },
  },
}));

vi.mock("@/lib/app-access", () => ({
  resolvePostAuthPath: vi.fn().mockResolvedValue("/home"),
}));

import { Route as ResetPasswordRoute } from "@/routes/auth.reset-password";

const ResetPasswordPage = ResetPasswordRoute.options.component!;

describe("Reset password page regression", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearPasswordRecoveryPending();
    getSession.mockResolvedValue({ data: { session: { user: { id: "u1" } } }, error: null });
    exchangeCodeForSession.mockResolvedValue({ data: { session: {} }, error: null });
    Object.defineProperty(window, "location", {
      writable: true,
      value: { href: "https://app.example/auth/reset-password#type=recovery&access_token=x" },
    });
  });

  afterEach(() => {
    clearPasswordRecoveryPending();
    vi.useRealTimers();
  });

  it("keeps the password form visible after 3+ seconds and blocks auth-layout redirect", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });

    render(<ResetPasswordPage />);

    await waitFor(() => {
      expect(screen.getByTestId("reset-password-form")).toBeInTheDocument();
    });
    expect(screen.getByLabelText(/^new password$/i)).toBeInTheDocument();

    for (let i = 0; i < 4; i++) {
      await redirectAuthenticatedUserIfAllowed("/auth/reset-password", navigate);
      await vi.advanceTimersByTimeAsync(1000);
    }

    expect(navigate).not.toHaveBeenCalled();
    expect(screen.getByTestId("reset-password-form")).toBeInTheDocument();
    expect(screen.getByLabelText(/^new password$/i)).toBeInTheDocument();
  });
});
