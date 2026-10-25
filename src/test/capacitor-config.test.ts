import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("Capacitor mobile shell config", () => {
  it("loads production HTTPS URL and InstaOps app id", () => {
    const ts = readFileSync(join(process.cwd(), "capacitor.config.ts"), "utf8");
    expect(ts).toContain('appId: "com.instaops.app"');
    expect(ts).toContain('appName: "InstaOps"');
    expect(ts).toContain("insta-ops.lovable.app");
    expect(ts).toContain("cleartext: false");
    expect(ts).toContain("webDir: \"capacitor-web\"");
  });
});
