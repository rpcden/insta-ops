import { Capacitor } from "@capacitor/core";

export const ANDROID_PUSH_DEVICE_KEY = "instaops-android-primary";

/** True only inside the Capacitor Android shell (including when WebView loads a remote server URL). */
export function isNativeAndroidCapacitor(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
  } catch {
    return false;
  }
}

export function describeCapacitorPlatform(): {
  isNativePlatform: boolean;
  platform: string;
  isNativeAndroid: boolean;
} {
  try {
    return {
      isNativePlatform: Capacitor.isNativePlatform(),
      platform: Capacitor.getPlatform(),
      isNativeAndroid: isNativeAndroidCapacitor(),
    };
  } catch {
    return { isNativePlatform: false, platform: "unknown", isNativeAndroid: false };
  }
}

export type PushPermissionState = "granted" | "denied" | "prompt" | "unknown";

export function normalizePushPermission(receive: string | undefined): PushPermissionState {
  if (receive === "granted" || receive === "denied" || receive === "prompt") return receive;
  return "unknown";
}

/** Whether we should attempt Supabase RPC persist (never log the token itself). */
export function canPersistPushToken(input: {
  tokenLength: number;
  userId: string | undefined;
}): { ok: true } | { ok: false; reason: string } {
  if (input.tokenLength < 10) return { ok: false, reason: "token too short" };
  if (!input.userId) return { ok: false, reason: "no authenticated user" };
  return { ok: true };
}

export function pushUserIdPrefix(userId: string | undefined): string | null {
  if (!userId) return null;
  return userId.slice(0, 8);
}

export function safeTokenMeta(token: string): { length: number; prefix: string } {
  return { length: token.length, prefix: token.slice(0, 6) };
}
