# InstaOps — Capacitor (Android APK & iOS)

The web app is **TanStack Start + Nitro** with server-side rendering and server functions. It is **not** a static SPA bundle. Mobile uses **Capacitor** to load the **production HTTPS deployment** in a native WebView so all routes, Supabase auth, and RLS-backed API behavior stay identical to the browser.

**Default production URL:** `https://insta-ops.lovable.app` (see [README.md](./README.md))

## Architecture

| Layer | Approach |
|--------|-----------|
| UI & logic | Hosted InstaOps web app (unchanged) |
| Native shell | Capacitor Android / iOS |
| Auth & data | Same Supabase project (publishable key in hosted build env) |
| Backend | Same TanStack Start server (Lovable / Cloudflare), not bundled in APK |

Offline: the shell shows a minimal local page in `capacitor-web/`; full app requires network.

## Prerequisites

- Node.js 20+
- **Android:** Android Studio, SDK, JDK 17+
- **iOS (macOS only):** Xcode, CocoaPods
- A **deployed** InstaOps build at the URL in `capacitor.config.ts` (or set `CAPACITOR_SERVER_URL`)

## One-time setup

From the repository root:

```sh
npm install
npm run cap:init
```

`cap:init` adds Android and iOS projects if missing (`android/`, `ios/`).

### App identity

- **Name:** InstaOps  
- **Application ID:** `com.instaops.app`  
- Config: `capacitor.config.ts`

### Icons & splash

Source assets: `public/icon-512.png`, `public/icon-192.png`, theme `#151b2b`.

Optional (recommended before store builds):

```sh
npm install -D @capacitor/assets
npx capacitor-assets generate --iconBackgroundColor "#151b2b" --splashBackgroundColor "#151b2b" --ios --android
```

Place a 1024×1024 icon at `resources/icon.png` first, or copy `public/icon-512.png` to `resources/icon.png`.

## Sync native projects

After changing `capacitor.config.ts` or `capacitor-web/`:

```sh
npm run cap:sync
```

Staging / custom host:

```sh
# PowerShell
$env:CAPACITOR_SERVER_URL="https://your-preview.example"; npm run cap:sync
```

## Android — debug APK

```sh
npm run cap:sync
npm run cap:android:open
```

In Android Studio: **Build → Build Bundle(s) / APK(s) → Build APK(s)**.

Or from the repo root (Windows):

```sh
npm run cap:android:apk:debug
```

Output: `android/app/build/outputs/apk/debug/app-debug.apk`

### Release APK / AAB

Configure signing in Android Studio (**Build → Generate Signed Bundle / APK**). Do not commit keystore passwords.

## iOS

On macOS:

```sh
npm run cap:sync
npm run cap:ios:open
```

In Xcode: select a team, then **Product → Run** (simulator/device) or **Archive** for TestFlight/App Store.

`ios/App/App/Info.plist` uses HTTPS App Transport Security defaults; navigation is limited to InstaOps and Supabase hosts via Capacitor `allowNavigation`.

## Session & security

- Login/logout use the hosted app’s Supabase client (secure storage in the WebView / browser cookie jar).
- Use **HTTPS only** (`cleartext: false`).
- Do not embed service-role keys or credential encryption keys in the native project.
- Credential reveal remains server/RLS enforced on the hosted app.

## PWA

The web app already ships `public/manifest.webmanifest` for installable browser/PWA use. Capacitor is additive and does not replace PWA.

## Separate `mobile/` folder

An unused Expo scaffold may exist under `mobile/`. **InstaOps Capacitor builds use the repo root** (`capacitor.config.ts`, `android/`, `ios/`). Do not confuse the two.

## Troubleshooting

| Issue | Action |
|--------|--------|
| Blank WebView | Confirm `CAPACITOR_SERVER_URL` is reachable from the device/emulator |
| SSL errors | Use a valid HTTPS host; no self-signed cert in production |
| Stale UI after deploy | Close app fully; hosted URL updates without rebuilding APK |
| Role/enum DB errors | Apply SQL migrations in [SETUP.md](./SETUP.md) (`0006` for `manager` enum) |
