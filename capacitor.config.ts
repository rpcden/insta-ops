import type { CapacitorConfig } from "@capacitor/cli";

/**
 * InstaOps uses TanStack Start + Nitro (SSR/server functions). The mobile shell loads the
 * deployed HTTPS app in a native WebView — same Supabase auth/session as the browser.
 *
 * Override for staging: CAPACITOR_SERVER_URL=https://your-host.example npm run cap:sync
 */
const productionHost = "instaops.divdev.in";
const serverUrl = (process.env.CAPACITOR_SERVER_URL ?? `https://${productionHost}`).replace(/\/+$/, "");

const config: CapacitorConfig = {
  appId: "com.dencore.instaops",
  appName: "InstaOps",
  webDir: "capacitor-web",
  server: {
    url: serverUrl,
    cleartext: false,
    androidScheme: "https",
    allowNavigation: [productionHost, "*.supabase.co", "*.supabase.in"],
  },
  android: {
    allowMixedContent: false,
    backgroundColor: "#151b2b",
  },
  ios: {
    backgroundColor: "#151b2b",
    contentInset: "automatic",
    scrollEnabled: true,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1500,
      launchAutoHide: true,
      backgroundColor: "#151b2b",
      showSpinner: false,
    },
    StatusBar: {
      style: "DARK",
      backgroundColor: "#151b2b",
    },
    Keyboard: {
      resize: "body",
      resizeOnFullScreen: true,
    },
    PushNotifications: {
      presentationOptions: ["badge", "sound", "alert"],
    },
  },
};

export default config;
