import { useEffect, useRef } from "react";
import { useNavigate } from "@tanstack/react-router";
import { PushNotifications } from "@capacitor/push-notifications";
import type { PluginListenerHandle } from "@capacitor/core";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { DatabaseWithNotifications } from "@/lib/notifications-db";
import { ensureAuthBootstrapped } from "@/lib/auth-bootstrap.client";
import {
  ANDROID_PUSH_DEVICE_KEY,
  canPersistPushToken,
  describeCapacitorPlatform,
  isNativeAndroidCapacitor,
  normalizePushPermission,
  pushUserIdPrefix,
  safeTokenMeta,
} from "@/lib/push-android.client";
import { Capacitor } from "@capacitor/core";

const lastRegisteredToken = { current: null as string | null };

function pushLog(stage: string, detail?: Record<string, string | number | boolean | null>) {
  if (detail) console.info(`[push] ${stage}`, detail);
  else console.info(`[push] ${stage}`);
}

function pushWarn(stage: string, detail?: Record<string, string | number | boolean | null>) {
  if (detail) console.warn(`[push] ${stage}`, detail);
  else console.warn(`[push] ${stage}`);
}

function pushClient() {
  return supabase as unknown as SupabaseClient<DatabaseWithNotifications>;
}

function isPushPluginAvailable(): boolean {
  try {
    return Capacitor.isPluginAvailable("PushNotifications");
  } catch {
    return false;
  }
}

async function persistTokenToSupabase(token: string): Promise<boolean> {
  lastRegisteredToken.current = token;
  const meta = safeTokenMeta(token);
  pushLog("token received", { length: meta.length, prefix: meta.prefix });

  const session = await ensureAuthBootstrapped();
  const userId = session?.user?.id;
  const gate = canPersistPushToken({ tokenLength: token.length, userId });
  if (!gate.ok) {
    pushWarn("persist deferred", { reason: gate.reason, userPrefix: pushUserIdPrefix(userId) });
    return false;
  }

  pushLog("rpc start", {
    fn: "register_push_device_token",
    userPrefix: pushUserIdPrefix(userId),
    platform: "android",
    deviceKey: ANDROID_PUSH_DEVICE_KEY,
  });

  const { data: rowId, error } = await pushClient().rpc("register_push_device_token", {
    _token: token,
    _platform: "android",
    _device_key: ANDROID_PUSH_DEVICE_KEY,
  });

  if (error) {
    pushWarn("rpc error", {
      code: error.code ?? "unknown",
      message: error.message,
      userPrefix: pushUserIdPrefix(userId),
    });
    return false;
  }

  pushLog("rpc success", { userPrefix: pushUserIdPrefix(userId), rowId: rowId ?? "ok" });
  return true;
}

async function requestPermissionAndRegister(): Promise<void> {
  const perm = await PushNotifications.checkPermissions();
  const state = normalizePushPermission(perm.receive);
  pushLog("permission state", { receive: state });

  if (state === "prompt") {
    const req = await PushNotifications.requestPermissions();
    const after = normalizePushPermission(req.receive);
    pushLog("permission requested", { receive: after });
    if (after !== "granted") {
      pushWarn("permission not granted");
      return;
    }
  } else if (state !== "granted") {
    pushWarn("permission denied");
    return;
  }

  pushLog("native register() start");
  try {
    await PushNotifications.register();
    pushLog("native register() resolved");
  } catch (err) {
    pushWarn("native register() failed", { message: err instanceof Error ? err.message : String(err) });
  }
}

async function attachPushListeners(navigate: ReturnType<typeof useNavigate>): Promise<PluginListenerHandle[]> {
  const handles: PluginListenerHandle[] = [];

  handles.push(
    await PushNotifications.addListener("registration", (ev) => {
      if (ev.value) void persistTokenToSupabase(ev.value);
      else pushWarn("registration event without token");
    }),
  );

  handles.push(
    await PushNotifications.addListener("registrationError", (err) => {
      pushWarn("registrationError", {
        message: typeof err === "object" && err && "error" in err ? String((err as { error: unknown }).error) : String(err),
      });
    }),
  );

  handles.push(
    await PushNotifications.addListener("pushNotificationReceived", (notification) => {
      pushLog("foreground notification", { title: notification.title ?? "(no title)" });
    }),
  );

  handles.push(
    await PushNotifications.addListener("pushNotificationActionPerformed", (action) => {
      const deepLink = action.notification.data?.deepLink;
      if (typeof deepLink === "string" && deepLink.startsWith("/")) {
        void navigate({ to: deepLink as "/" });
      } else {
        void navigate({ to: "/notifications" });
      }
    }),
  );

  pushLog("listeners attached", { count: handles.length });
  return handles;
}

/** Native Android FCM registration — no-op on web/PWA until browser push is configured separately. */
export function usePushNotifications(enabled: boolean) {
  const navigate = useNavigate();
  const listenersAttached = useRef(false);
  const listenerHandles = useRef<PluginListenerHandle[]>([]);

  useEffect(() => {
    const platform = describeCapacitorPlatform();
    pushLog("effect", {
      enabled,
      ...platform,
    });

    if (!enabled) {
      pushLog("skip — disabled (waiting for auth session)");
      return;
    }
    if (!isNativeAndroidCapacitor()) {
      pushLog("skip — not native Android Capacitor", platform);
      return;
    }
    if (!isPushPluginAvailable()) {
      pushWarn("skip — PushNotifications plugin unavailable");
      return;
    }

    let cancelled = false;

    void (async () => {
      if (!listenersAttached.current) {
        listenersAttached.current = true;
        listenerHandles.current = await attachPushListeners(navigate);
      }

      if (cancelled) return;

      await requestPermissionAndRegister();

      if (cancelled) return;

      const session = await ensureAuthBootstrapped();
      if (session?.user && lastRegisteredToken.current) {
        pushLog("session ready — retry persist after listeners", {
          userPrefix: pushUserIdPrefix(session.user.id),
        });
        await persistTokenToSupabase(lastRegisteredToken.current);
      }
    })();

    const onResume = () => {
      if (document.visibilityState !== "visible") return;
      pushLog("app visible — re-register");
      void requestPermissionAndRegister().then(() => {
        if (lastRegisteredToken.current) void persistTokenToSupabase(lastRegisteredToken.current);
      });
    };
    document.addEventListener("visibilitychange", onResume);
    window.addEventListener("focus", onResume);

    const { data: authSub } = supabase.auth.onAuthStateChange((event, session) => {
      pushLog("auth state", {
        event,
        userPrefix: pushUserIdPrefix(session?.user?.id),
      });
      if (session?.user) {
        void requestPermissionAndRegister().then(() => {
          if (lastRegisteredToken.current) void persistTokenToSupabase(lastRegisteredToken.current);
        });
      }
    });

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onResume);
      window.removeEventListener("focus", onResume);
      authSub.subscription.unsubscribe();
      for (const h of listenerHandles.current) void h.remove();
      listenerHandles.current = [];
      listenersAttached.current = false;
    };
  }, [enabled, navigate]);
}

export async function unregisterPushOnSignOut() {
  if (!isNativeAndroidCapacitor()) return;
  try {
    const args: { _token?: string; _device_key?: string } = { _device_key: ANDROID_PUSH_DEVICE_KEY };
    if (lastRegisteredToken.current) args._token = lastRegisteredToken.current;
    pushLog("rpc start", { fn: "unregister_push_device_token" });
    const { error } = await pushClient().rpc("unregister_push_device_token", args);
    if (error) pushWarn("unregister rpc error", { code: error.code ?? "unknown", message: error.message });
    else pushLog("unregister rpc success");
  } catch (err) {
    pushWarn("unregister failed", { message: err instanceof Error ? err.message : String(err) });
  }
  lastRegisteredToken.current = null;
}
