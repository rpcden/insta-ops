# InstaOps Manager

InstaOps is an internal **Instagram account operations** app: inventory, role-based access, status catalogues, encrypted credentials, assignments, reports, and audit history. Authorization is enforced in **PostgreSQL (RLS and triggers)**, not only in the UI.

**Live app:** [insta-ops.lovable.app](https://insta-ops.lovable.app)

| Doc | Purpose |
|-----|---------|
| [SETUP.md](./SETUP.md) | Supabase env vars, SQL migrations, credential vault |
| [MOBILE.md](./MOBILE.md) | Android APK and iOS via Capacitor |

---

## What it does

- **Account inventory** — search, filter, account codes, notes, archive/restore (admin)
- **Roles** — Admin, Manager (per-user permissions), Employee (assigned accounts)
- **Status catalogues** — separate Account and Ads statuses with colours
- **Credentials** — encrypted at rest; reveal only via audited server RPC (never in lists or CSV)
- **Reports** — summaries and exports without secret fields
- **Mobile** — native Android/iOS shells load the same hosted app ([MOBILE.md](./MOBILE.md))

---

## Stack

- [TanStack Start](https://tanstack.com/start) + React, Vite, Nitro (Cloudflare deploy)
- [Supabase](https://supabase.com) — Auth, Postgres, RLS
- UI — Tailwind CSS, Radix/shadcn-style components
- Mobile — [Capacitor 7](https://capacitorjs.com) (`com.instaops.app`)

SQL migrations live in `drizzle/migrations/` (applied manually in Supabase — see SETUP).

---

## Local development

**Requirements:** Node.js 20+, npm, Supabase project with migrations applied.

```sh
npm install
# Create .env from SETUP.md (VITE_SUPABASE_* and server vars)
npm run dev
```

Dev server (default): [http://localhost:8080](http://localhost:8080) — exact port may vary; check the terminal after `npm run dev`.

**Quality checks:**

```sh
npm run typecheck
npm run test
npm run build
```

Do not commit `.env` or service-role keys.

---

## Environment (summary)

Browser/client (Vite):

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`

Server/SSR (host dashboard or local `.env`):

- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`

Full list and credential encryption setup: [SETUP.md](./SETUP.md).

---

## Roles (application)

| Role | Summary |
|------|---------|
| **Admin** | Full access, users, manager permissions, catalogues, archive/restore |
| **Manager** | Only what Admin grants (inventory, edits, reports, credentials, etc.) |
| **Employee** | Assigned accounts; notes by default unless policy allows more |

Legacy DB enum values (`team_leader`, etc.) are migrated via SQL; the app uses `admin` \| `manager` \| `employee`.

---

## Mobile builds

The web app is server-hosted (not a static APK bundle). Capacitor opens the **production HTTPS URL** in a WebView so behaviour matches the browser.

```sh
npm run cap:sync
npm run cap:android:open   # Android Studio
npm run cap:ios:open       # Xcode (macOS)
```

Debug APK: `npm run cap:android:apk:debug` (requires JDK 17+ and Android SDK). Details: [MOBILE.md](./MOBILE.md).

---

## Lovable

This repo syncs with [Lovable](https://lovable.dev/projects/403eed5b-4e3a-4a31-b401-819b5c34e39c). Avoid force-pushing rewritten history on the connected branch (see [AGENTS.md](./AGENTS.md)).

---

## Repository layout (high level)

```text
src/                 TanStack routes, UI, Supabase client
drizzle/migrations/  Postgres schema & RLS (manual apply)
capacitor.config.ts  Mobile shell (remote URL)
android/ ios/        Capacitor native projects
public/              PWA manifest, icons
mobile/              Unused Expo scaffold — use root Capacitor for InstaOps
```

---

## Security notes

- Use the **publishable (anon) key** in clients only; never ship the service-role key in the app or Capacitor project.
- Credential plaintext is not stored in the client bundle or activity exports.
- Apply pending Supabase migrations before production use (especially `0004` and `0006` for manager roles).
