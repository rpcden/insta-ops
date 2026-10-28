# InstaOps — Notifications setup

Push (Android FCM), in-app inbox, and admin broadcasts. **Requires manual Firebase and Supabase configuration** before push works on a device.

## 1. Database migration

Apply in Supabase SQL Editor (after existing migrations — see [SETUP.md](./SETUP.md) §3 for the full ordered list):

1. **`drizzle/migrations/0025_notifications.sql`** (full notifications schema + all RPCs)
2. If the app still reports **“Could not find the function … in the schema cache”** for `create_admin_notification_broadcast`, `list_my_notifications`, or `list_notification_broadcasts_admin`, run **`drizzle/migrations/0026_notification_inbox_list_rpcs.sql`** (re-applies those RPCs plus recipient helpers and sends `NOTIFY pgrst, 'reload schema'`).

This adds device tokens, inbox, broadcast history, push attempt logs, RLS, and RPCs.

**Not live until applied:** the Android/web app loads your deployed host; RPC errors mean the **Supabase project** backing `instaops.divdev.in` does not yet expose these functions (migration not applied or PostgREST cache stale).

## 2. Firebase (you must do this)

1. Create or open a [Firebase project](https://console.firebase.google.com/) linked to the same org as InstaOps.
2. Add an **Android app** with package name **`com.dencore.instaops`** (must match `capacitor.config.ts` / `android/app/build.gradle`).
3. Download **`google-services.json`** and place it at:

   `android/app/google-services.json`

   (The Capacitor Android module is `android/app/`. A copy under `mobile/app/` is **not** read by Gradle.)

   **Do not commit** this file if your policy forbids it; add to `.gitignore` and inject in CI for release builds.

4. In Firebase → Project settings → **Cloud Messaging**, ensure the Firebase Cloud Messaging API (V1) is enabled for the project.
5. Create a **service account** (Google Cloud → IAM → Service accounts → Keys → JSON). Store the JSON as a **server secret** only:

   | Host env (Lovable / Cloudflare / server) | Value |
   |------------------------------------------|--------|
   | `FIREBASE_SERVICE_ACCOUNT_JSON` | Full JSON string of the service account key |

   Never set this as `VITE_*` or ship it in the APK.

## 3. Supabase / server secrets

| Variable | Purpose |
|----------|---------|
| `SUPABASE_SERVICE_ROLE_KEY` | Already used server-side; required to deliver push and write inbox rows |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | FCM HTTP v1 sends |
| `NOTIFICATION_WEBHOOK_SECRET` | Shared secret for signup-request webhook |
| `INSTAOPS_NOTIFICATION_WEBHOOK_URL` | (Edge Function only) URL to `signupRequestNotifyWebhookFn` on your deployed InstaOps host |

Deploy the updated InstaOps server after setting `FIREBASE_SERVICE_ACCOUNT_JSON`.

The service account JSON **`project_id`** must match the Firebase project used by the Android app (`google-services.json` → `project_id`, e.g. `dencore-4879c`). A mismatch yields FCM errors even when device tokens are registered.

### Why admin UI shows `FCM accepted 0/0`

| Count | Meaning |
|-------|--------|
| **0/0** | No active rows in `push_device_tokens` for recipients. Each recipient must **open the InstaOps Android app** (not mobile browser), **sign in**, and **allow notifications** so FCM can register. |
| **0/N with N>0** | Tokens exist but **every send failed** or was skipped — check `last_error` on the broadcast and server logs. |
| **Skipped** toast | `FIREBASE_SERVICE_ACCOUNT_JSON` is missing on the **production server** (Lovable/Cloudflare runtime env). |

Web deploy updates token registration JS; **APK rebuild is only needed** for native Firebase/`google-services.json` changes, not for server-side FCM env vars.

### Debug native registration (Android)

After deploying the web app, open the APK, sign in, allow notifications, then capture logcat:

```bash
adb logcat -s Capacitor/Plugin Capacitor chromium | findstr /i push
```

Or filter JS console lines tagged **`[push]`** (platform detection, permission, `register()`, RPC start/error/success — never full tokens).

## 4. Signup request → reviewer push (optional webhook)

1. Deploy edge function: `supabase/functions/signup-request-notify`
2. Set function secrets: `NOTIFICATION_WEBHOOK_SECRET`, `INSTAOPS_NOTIFICATION_WEBHOOK_URL`
3. Supabase Dashboard → **Database → Webhooks** → new webhook on `public.signup_requests`, event **INSERT**, target the edge function.

The edge function forwards to your TanStack server function so reviewers get inbox + Android push **after** the row exists.

## 5. Capacitor Android

From repo root:

```powershell
npm install
npm run cap:sync
```

Installs `@capacitor/push-notifications` and copies web assets / plugin config into `android/`.

### Debug APK

```powershell
npm run cap:sync
npm run cap:android:apk:debug
```

Output: `android/app/build/outputs/apk/debug/app-debug.apk`

Or open Android Studio: `npm run cap:android:open` → Build APK.

**Push is not verified until** you install a build with valid `google-services.json`, sign in on device, grant notification permission, and send a test from Admin → Notifications.

## 6. Web / PWA

- **In-app inbox:** `/notifications` (bottom nav **Alerts**).
- **Browser push:** not enabled in v1. Users still receive in-app inbox entries. Web Push would need a separate VAPID + service worker setup (document if you add it later).

## 7. Admin usage

Profile → **Notifications** (admin only):

- Title, message, audience (all active / admins / managers / individuals).
- Preview → confirm → send.
- History shows recipient counts, FCM **accepted** counts (not device delivery), and errors.

Only users with **`admin`** role can broadcast.

## 8. Automatic events

| Event | When | Audience |
|-------|------|----------|
| Signup request | After INSERT (webhook) | Admins + managers with signup review permission |
| Signup approved / rejected | After `decide_signup_request` RPC succeeds | Affected user |
| Admin broadcast | After admin confirm | Selected audience |

No notification is sent if the underlying action fails. Message text never includes credentials or account secrets.

## 9. Testing checklist

- [ ] Migrations `0025` (and `0026` if needed) applied; RPCs callable as authenticated user
- [ ] `FIREBASE_SERVICE_ACCOUNT_JSON` set on server; no FCM config in client bundle
- [ ] `google-services.json` in `android/app/`; APK rebuilt and installed
- [ ] Android: permission prompt → allow → token registers (check `push_device_tokens`)
- [ ] Admin broadcast to **individual** user → inbox row + FCM attempt logged
- [ ] Admin broadcast to **all active** → recipient count matches roles
- [ ] Signup approve/reject → applicant inbox (+ push if token present)
- [ ] Signup INSERT webhook → reviewers notified (if webhook configured)
- [ ] Denied notification permission → app usable; no crash
- [ ] Invalid FCM token → row marked invalidated; no infinite retry loop
- [ ] Sign out → token unregistered (invalidated)
- [ ] Tap push → opens deep link or `/notifications`
- [ ] Web: `/notifications` lists history without Android push

## 10. What we do *not* claim

- FCM **acceptance** is recorded when the HTTP API returns success; that is **not** proof the user saw the notification.
- Browser/PWA push without extra setup.
- Mandatory in-app update / APK update system.
