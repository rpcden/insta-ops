import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

describe("push registration timing vs auth", () => {
  const authRoute = readFileSync(
    join(process.cwd(), "src", "routes", "_authenticated", "route.tsx"),
    "utf8",
  );
  const pushHook = readFileSync(
    join(process.cwd(), "src", "hooks", "use-push-notifications.ts"),
    "utf8",
  );

  it("waits for auth bootstrap in protected route guard", () => {
    expect(authRoute).toContain('from "@/lib/auth-bootstrap"');
    expect(authRoute).toContain("ensureAuthBootstrapped");
    expect(authRoute).not.toMatch(/beforeLoad:[\s\S]*getSession\(\)/);
  });

  it("enables push only when auth bootstrap reports a session", () => {
    expect(authRoute).toContain("useAuthBootstrap");
    expect(authRoute).toContain("usePushNotifications(auth.ready && !!auth.session?.user)");
  });

  it("persist uses ensureAuthBootstrapped before RPC", () => {
    expect(pushHook).toContain("await ensureAuthBootstrapped()");
    expect(pushHook).toContain('fn: "register_push_device_token"');
  });
});
