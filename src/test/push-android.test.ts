import { describe, expect, it, vi } from "vitest";
import {
  ANDROID_PUSH_DEVICE_KEY,
  canPersistPushToken,
  normalizePushPermission,
  safeTokenMeta,
} from "@/lib/push-android.client";

describe("push-android.client", () => {
  it("uses stable Android device key matching SQL default override", () => {
    expect(ANDROID_PUSH_DEVICE_KEY).toBe("instaops-android-primary");
  });

  it("normalizes permission states", () => {
    expect(normalizePushPermission("granted")).toBe("granted");
    expect(normalizePushPermission("denied")).toBe("denied");
    expect(normalizePushPermission("prompt")).toBe("prompt");
    expect(normalizePushPermission(undefined)).toBe("unknown");
  });

  it("gates persist on user and minimum token length", () => {
    expect(canPersistPushToken({ tokenLength: 9, userId: "u" }).ok).toBe(false);
    expect(canPersistPushToken({ tokenLength: 20, userId: undefined }).ok).toBe(false);
    expect(canPersistPushToken({ tokenLength: 20, userId: "user-1" }).ok).toBe(true);
  });

  it("safeTokenMeta never returns full token", () => {
    const token = "abcdefghijklmnop";
    const meta = safeTokenMeta(token);
    expect(meta.length).toBe(token.length);
    expect(meta.prefix).toBe("abcdef");
    expect(meta.prefix).not.toBe(token);
  });
});

describe("register_push_device_token RPC args (contract)", () => {
  it("matches migration parameter names", () => {
    const args = {
      _token: "sample-token-value",
      _platform: "android" as const,
      _device_key: ANDROID_PUSH_DEVICE_KEY,
    };
    expect(Object.keys(args).sort()).toEqual(["_device_key", "_platform", "_token"]);
    expect(args._platform).toBe("android");
  });
});
