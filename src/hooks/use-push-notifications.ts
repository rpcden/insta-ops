import { useEffect, useRef } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Capacitor } from "@capacitor/core";
import { PushNotifications } from "@capacitor/push-notifications";
import {
  registerPushDeviceTokenFn,
  unregisterPushDeviceTokenFn,
} from "@/lib/notifications.server";

const DEVICE_KEY = "instaops-android-primary";

const lastRegisteredToken = { current: null as string | null };

function isNativeAndroid() {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
}

/** Native Android FCM registration — no-op on web/PWA until browser push is configured separately. */
export function usePushNotifications(enabled: boolean) {
  const navigate = useNavigate();
  const started = useRef(false);

  useEffect(() => {
    if (!enabled || !isNativeAndroid() || started.current) return;
    started.current = true;

    async function syncToken(token: string) {
      lastRegisteredToken.current = token;
      try {
        await registerPushDeviceTokenFn({
          data: { token, platform: "android", deviceKey: DEVICE_KEY },
        });
      } catch (err) {
        console.warn("[push] token registration failed:", err);
      }
    }

    void PushNotifications.addListener("registration", (ev) => {
      if (ev.value) void syncToken(ev.value);
    });

    void PushNotifications.addListener("registrationError", (err) => {
      console.warn("[push] registration error:", err);
    });

    void PushNotifications.addListener("pushNotificationActionPerformed", (action) => {
      const deepLink = action.notification.data?.deepLink;
      if (typeof deepLink === "string" && deepLink.startsWith("/")) {
        void navigate({ to: deepLink as "/" });
      } else {
        void navigate({ to: "/notifications" });
      }
    });

    void (async () => {
      const perm = await PushNotifications.checkPermissions();
      if (perm.receive === "prompt") {
        const req = await PushNotifications.requestPermissions();
        if (req.receive !== "granted") return;
      } else if (perm.receive !== "granted") {
        return;
      }
      await PushNotifications.register();
    })();

    return () => {
      void PushNotifications.removeAllListeners();
    };
  }, [enabled, navigate]);
}

export async function unregisterPushOnSignOut() {
  if (!isNativeAndroid()) return;
  try {
    const data: { token?: string; deviceKey?: string } = { deviceKey: DEVICE_KEY };
    if (lastRegisteredToken.current) data.token = lastRegisteredToken.current;
    await unregisterPushDeviceTokenFn({ data });
  } catch {
    /* best effort */
  }
  lastRegisteredToken.current = null;
}
