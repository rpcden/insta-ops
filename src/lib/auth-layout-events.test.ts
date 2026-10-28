import { describe, expect, it } from "vitest";
import { AUTH_LAYOUT_SESSION_EVENTS } from "@/lib/auth-session-redirect";

describe("AUTH_LAYOUT_SESSION_EVENTS", () => {
  it("does not redirect on token refresh (avoids repeated getUser + navigation)", () => {
    expect(AUTH_LAYOUT_SESSION_EVENTS.has("TOKEN_REFRESHED")).toBe(false);
    expect(AUTH_LAYOUT_SESSION_EVENTS.has("USER_UPDATED")).toBe(false);
  });

  it("redirects only on sign-in and initial session", () => {
    expect(AUTH_LAYOUT_SESSION_EVENTS.has("SIGNED_IN")).toBe(true);
    expect(AUTH_LAYOUT_SESSION_EVENTS.has("INITIAL_SESSION")).toBe(true);
  });
});
