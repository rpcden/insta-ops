import { useEffect, useRef } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Capacitor } from "@capacitor/core";
import { PushNotifications } from "@capacitor/push-notifications";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { DatabaseWithNotifications } from "@/lib/notifications-db";

const DEVICE_KEY = "instaops-android-primary";

const lastRegisteredToken = { current: null as string | null };

function pushClient() {
  return supabase as unknown as SupabaseClient<DatabaseWithNotifications>;
}

function isNativeAndroid() {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
}

async function persistToken(token: string) {
  lastRegisteredToken.current = token;
  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData.session?.user) {
    console.warn("[push] skip token save — not signed in");
    return;
  }

  const { error } = await pushClient().rpc("register_push_device_token", {
    _token: token,
    _platform: "android",
    _device_key: DEVICE_KEY,
  });
  if (error) {
    console.warn("[push] token registration failed:", error.message);
    return;
  }
  console.info("[push] device token registered for user", sessionData.session.user.id.slice(0, 8));
}

async function requestPermissionAndRegister() {
  const perm = await PushNotifications.checkPermissions();
  if (perm.receive === "prompt") {
    const req = await PushNotifications.requestPermissions();
    if (req.receive !== "granted") {
      console.warn("[push] notification permission not granted");
      return;
    }
  } else if (perm.receive !== "granted") {
    console.warn("[push] notification permission denied");
    return;
  }

  try {
    await PushNotifications.register();
  } catch (err) {
    console.warn("[push] register failed:", err);
  }
}

/** Native Android FCM registration — no-op on web/PWA until browser push is configured separately. */
export function usePushNotifications(enabled: boolean) {
  const navigate = useNavigate();
  const listenersAttached = useRef(false);

  useEffect(() => {
    if (!enabled || !isNativeAndroid()) return;

    if (!listenersAttached.current) {
      listenersAttached.current = true;

      void PushNotifications.addListener("registration", (ev) => {
        if (ev.value) void persistToken(ev.value);
      });

      void PushNotifications.addListener("registrationError", (err) => {
        console.warn("[push] registration error:", err);
      });

      void PushNotifications.addListener("pushNotificationReceived", (notification) => {
        console.info("[push] foreground notification:", notification.title ?? "(no title)");
      });

      void PushNotifications.addListener("pushNotificationActionPerformed", (action) => {
        const deepLink = action.notification.data?.deepLink;
        if (typeof deepLink === "string" && deepLink.startsWith("/")) {
          void navigate({ to: deepLink as "/" });
        } else {
          void navigate({ to: "/notifications" });
        }
      });
    }

    void requestPermissionAndRegister();

    const onResume = () => {
      if (document.visibilityState === "visible") {
        void requestPermissionAndRegister();
      }
    };
    document.addEventListener("visibilitychange", onResume);
    window.addEventListener("focus", onResume);

    const { data: authSub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) void requestPermissionAndRegister();
    });

    return () => {
      document.removeEventListener("visibilitychange", onResume);
      window.removeEventListener("focus", onResume);
      authSub.subscription.unsubscribe();
    };
  }, [enabled, navigate]);
}

export async function unregisterPushOnSignOut() {
  if (!isNativeAndroid()) return;
  try {
    const args: { _token?: string; _device_key?: string } = { _device_key: DEVICE_KEY };
    if (lastRegisteredToken.current) args._token = lastRegisteredToken.current;
    const { error } = await pushClient().rpc("unregister_push_device_token", args);
    if (error) console.warn("[push] unregister failed:", error.message);
  } catch {
    /* best effort */
  }
  lastRegisteredToken.current = null;
}
