# InstaOps Manager — setup & deployment

TanStack Start web app + Supabase (Auth + Postgres). This document covers **manual** steps you run in Supabase; nothing here auto-applies to your project.

## 1. Prerequisites

- Node.js 20+, npm
- Supabase project ([supabase.com](https://supabase.com) or Lovable-linked project)

## 2. App environment (no secrets in git)

Create `.env` locally (never commit). From **Supabase → Project Settings → API**:

| Variable | Where used |
|----------|------------|
| `VITE_SUPABASE_URL` | Browser client (build-time) |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Browser client (anon / publishable key) |
| `SUPABASE_URL` | Server functions / SSR (recommended in production) |
| `SUPABASE_PUBLISHABLE_KEY` | Server functions (validates user JWT for RPCs such as signup approval) |

Server code also **falls back** to `VITE_SUPABASE_URL` / `VITE_SUPABASE_PUBLISHABLE_KEY` when the `SUPABASE_*` names are unset, but many hosts (Cloudflare Workers) only inject `VITE_*` at build time. For **signup approve/reject** and other server functions, configure **`SUPABASE_URL`** and **`SUPABASE_PUBLISHABLE_KEY`** in the **Lovable Cloud / Cloudflare** environment dashboard so they exist at **runtime** on the worker.

Optional (server-only, never `VITE_*`): `SUPABASE_SERVICE_ROLE_KEY` — only needed for admin client (`client.server.ts`), not for signup approval (uses the reviewer’s Bearer token + RLS/RPC).

Do **not** put `SUPABASE_SERVICE_ROLE_KEY`, `DENCORE_CREDENTIALS_KEY`, or `app.dencore_credentials_key` in `.env` committed to the repo. For production hosts (Lovable, Cloudflare), set env vars in the host dashboard only.

For **push notifications** (FCM, device tokens, admin broadcasts), apply `0025_notifications.sql` and follow [NOTIFICATIONS.md](./NOTIFICATIONS.md) — including Firebase `google-services.json` (not in git) and `FIREBASE_SERVICE_ACCOUNT_JSON` on the server only.

## 3. Apply database migrations (manual)

Migrations are in `drizzle/migrations/`. Apply **in order** on the Supabase SQL editor (or your migration pipeline):

1. `0000_migration.sql`
2. `0001_tighten_update_checks.sql`
3. `0002_hide_profile_emails.sql`
4. `0003_dencore_align.sql`
5. `0004_instops_managers.sql` (full manager permissions + RLS; idempotent)
6. `0005_app_role_manager_enum.sql` — superseded if it failed with `2BP01` on `DROP FUNCTION has_role`
7. **`0006_app_role_manager_enum_safe.sql`** — use this for the manager enum fix (drops dependent RLS policies first, then enum swap, then restores policies)
8. **`0007_profiles_employee_code.sql`** — optional admin-assigned **Employee ID** on profiles (`employee_code`)
9. **`0008_manager_can_execute.sql`** — grants `EXECUTE` on `manager_can` to `authenticated` (required for account create RLS after `0004`)
10. **`0009_employee_account_rls_execute.sql`** — grants `EXECUTE` on `has_role`, `can_view_account`, `can_mutate_account` for employee assigned-account RLS; tightens employee update guard
11. **`0010_employee_permissions.sql`** — `employee_permissions` + `employee_can` / `set_employee_permissions` (notes + status edits on assigned accounts)
12. **`0011_employee_assigned_edits_patch.sql`** — short re-run if employee saves fail (refreshes guard + enables default edit flags)
13. **`0012_manager_status_catalogue_permissions.sql`** — `can_manage_account_statuses` / `can_manage_ads_statuses` manager flags + RLS for status catalogues
14. **`0013_pgcrypto_qualified_credentials.sql`** — qualify `extensions.pgp_sym_encrypt` / `pgp_sym_decrypt` in credential RPCs (Supabase `pgcrypto` in `extensions` schema)
15. **`0014_employee_reveal_credentials.sql`** — `can_reveal_credentials` employee flag + `reveal_account_credentials` for assigned accounts
16. **`0015_create_account_with_credentials.sql`** — atomic create account + encrypted credentials from Home “Add account”
17. **`0016_bulk_usernames_taken_check.sql`** — `ig_accounts_usernames_taken` for bulk import duplicate detection
18. **`0017_manager_bulk_create_accounts.sql`** — `can_bulk_create_accounts` manager flag + bulk create RPC auth
19. **`0023_restore_pre_team_manager_behavior.sql`** — manager/employee RLS restore (if not already applied)
20. **`0024_signup_requests_onboarding.sql`** — self-service signup requests, `can_manage_signup_requests`, approval RPCs, and updated `handle_new_user` for pending-approval signups
21. **`0025_notifications.sql`** — push device tokens, in-app inbox, admin broadcasts, FCM logging, and RPCs including `list_my_notifications` / `list_notification_broadcasts_admin` (**required** for Alerts and Admin → Notifications)
22. **`0026_notification_inbox_list_rpcs.sql`** — optional repair if PostgREST reports missing `create_admin_notification_broadcast`, `list_notification_broadcasts_admin`, or `list_my_notifications` (re-creates those RPCs + helpers + `NOTIFY pgrst, 'reload schema'`). If tables/types are missing, run **`0025`** first.

**One shot:** paste each file’s contents → Run. Do not truncate or reset the database.

**Verify notification RPCs** (SQL Editor, after `0025` or `0026`):

```sql
SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS args
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'create_admin_notification_broadcast',
    'list_my_notifications',
    'list_notification_broadcasts_admin'
  )
ORDER BY 1;
-- create_admin_notification_broadcast(_title text, _body text, _audience notification_audience, _user_ids uuid[])
-- list_my_notifications(_limit integer)
-- list_notification_broadcasts_admin(_limit integer)
```

**Credential save errors on new accounts:** ensure **`0013_pgcrypto_qualified_credentials.sql`** is applied (Supabase `pgcrypto` in `extensions` schema) before **`0015`**. Bulk add also requires **`0015`** and **`0016`**.

**Fast fix for the manager enum error:** run **`0006_app_role_manager_enum_safe.sql`** in the SQL Editor (not `0005` if it failed on `has_role`), then verify:

```sql
SELECT enumlabel FROM pg_enum e
JOIN pg_type t ON e.enumtypid = t.oid
WHERE t.typname = 'app_role'
ORDER BY 1;
-- admin, employee, manager
```

### What `0003` does (non-destructive summary)

- Adds columns/tables (`account_statuses`, `ads_statuses`, `account_credentials`, archive fields).
- Backfills status FKs and team assignments when legacy `ig_accounts` rows exist.
- Maps legacy roles (`account_manager`, `ads_manager`, `funding_manager`) → `employee`, then shrinks `app_role` to `admin` | `team_leader` | `employee`.
- Does **not** `DROP TABLE`, `TRUNCATE`, or `DELETE FROM ig_accounts`.

**Re-run:** `0003` is mostly idempotent. If a prior run failed on `DROP TYPE app_role_legacy`, Supabase may have **committed** steps through `user_roles` conversion — you may have both `app_role` (3 values) and `app_role_legacy`. **Re-run the full `0003_dencore_align.sql` file** (do not use `CASCADE`). The script detects `app_role_legacy`, drops `has_role(uuid, app_role_legacy)`, drops the legacy type, then recreates `has_role` and RLS policies.

**Verify after success:**

```sql
SELECT typname FROM pg_type WHERE typname IN ('app_role', 'app_role_legacy');
-- expect only app_role

SELECT enumlabel FROM pg_enum e JOIN pg_type t ON e.enumtypid = t.oid WHERE t.typname = 'app_role' ORDER BY 1;
-- expect admin, employee, team_leader (before 0004) or admin, manager, employee (after 0004)

### What `0004` does (non-destructive summary)

- Renames role `team_leader` → `manager` in `app_role` (legacy enum values map safely).
- Adds `manager_permissions` (per-manager flags) and `security_audit_logs` for permission changes.
- Tightens `can_view_account`: employees see **assigned** accounts only; managers need granted inventory/detail permissions.
- Direct **employee assignment** via `ig_accounts.employee_id` (legacy `team_id` / team tables are left in place).
- Safe status deletion RPCs: `delete_account_status`, `delete_ads_status` (optional replacement id).
- Admin RPC: `set_manager_permissions(user_id, jsonb)`.

**After `0004`:** Re-grant manager permissions for every Manager user (defaults are all **off**). Users converted from Team Leader keep the Manager role but **no** privileges until Admin enables them.

**Unmapped legacy data:** Accounts with only a historical `team_id` and no `employee_id` stay unassigned; assign employees manually in the app or SQL.
```

## 4. Configure credential encryption key (required for passwords / 2FA)

RPCs `set_account_credentials` and `reveal_account_credentials` call `dencore_credentials_key()`, which reads **one** of:

### Option A — Supabase Vault (recommended)

In **SQL Editor** (replace the placeholder with a random string **≥ 16 characters**; do not commit it):

```sql
SELECT vault.create_secret(
  '<GENERATE_A_LONG_RANDOM_SECRET_MIN_16_CHARS>',
  'DENCORE_CREDENTIALS_KEY',
  'Symmetric key for Instagram credential encryption'
);
```

To rotate: create a new secret name/version and update application logic in a future migration (rotation not in MVP).

### Option B — Database custom setting

SQL Editor (session/database level; use a strong random value, min 16 chars):

```sql
ALTER DATABASE postgres SET app.dencore_credentials_key TO '<GENERATE_A_LONG_RANDOM_SECRET_MIN_16_CHARS>';
```

Note: `dencore_credentials_key()` is **not** granted to `authenticated`; only other `SECURITY DEFINER` RPCs invoke it, so the key is not exposed to the browser.

### Verify (after key is set)

As an authenticated admin in the app, open an account → set a test password → Save. If the key is missing, Supabase returns an error mentioning `Credential encryption key is not configured`.

## 5. First admin bootstrap

1. **Authentication → Users → Add user** (email + password), or use the first Google sign-in if enabled.
2. Sign in once. Trigger `handle_new_user` (from `0000`) assigns **`admin`** to the first user if no admin role exists yet.
3. Confirm in **Table Editor → `user_roles`**: your user has role `admin`.

## 6. Provision users & teams (Admin in app)

1. **Profile → Teams:** create teams (e.g. Alpha, Growth).
2. **Profile → Users & roles:** for each user from Auth:
   - Assign **team** on their profile.
   - Set **one** role: Admin, Team Leader, or Employee.
   - **Team Leader** requires a team on the profile (DB trigger enforces this).
3. **Profile → Account statuses / Ads statuses:** create at least one **active** row in each catalogue (required before **Add account** on Home).
4. **Home → Add account (Admin):** username, statuses, optional team; account code is generated via `next_account_code()`.

### Self-service signup & password reset (after `0024`)

1. **Authentication → Providers → Email:** enable email signups if employees may request access from `/auth/signup`.
2. **Authentication → URL configuration:** add redirect URLs for your deployed origin (and `http://localhost:8080` for local dev):
   - `/auth/confirm` (email verification)
   - `/auth/reset-password` (password recovery)
3. **Approval / rejection emails (server):** set on the host (not in git):
   - `RESEND_API_KEY` — if your Supabase SMTP uses Resend (common)
   - `INSTAOPS_EMAIL_FROM` — verified sender address (e.g. `InstaOps <onboarding@yourdomain.com>`)
   If these are unset, approve/reject still works in the database; emails are skipped with a server log warning.

Admin-provisioned users (Dashboard → **Add user**) still receive the **Employee** role on first sign-in unless metadata includes `signup_intent: pending_approval` (self-service signups set this automatically).

## 7. Run locally

```sh
npm install
npm run dev
```

Open http://localhost:8080/

## 8. Verify build

```sh
npm run typecheck
npm run test
npm run build
```

## 9. Deploy

```sh
npm run build
```

Deploy `.output/` via Lovable or your Nitro/Cloudflare workflow. Ensure the **same** Supabase project, env vars, migrations, and Vault secret are configured in production.

## 10. Role behavior (server-enforced)

| Role | Read inventory | Edit account | Credentials |
|------|----------------|--------------|-------------|
| Admin | All | All fields; assign team; archive/restore | Set + reveal |
| Team Leader | All | Own **team** only (statuses, notes, username) | Set + reveal own team |
| Employee | All | **Notes only** | Reveal (audited) |

Legacy `funding_requests` table remains; UI no longer uses it.

## 11. Remaining MVP gaps (not blockers for web inventory)

- No in-app Auth user CRUD (use Supabase Dashboard).
- No forced password-change / temp-password flow yet.
- No separate Hono API or mobile JWT (Phase 0 monorepo spec).
- Hard `DELETE` on accounts still possible via DB policy for admin; UI uses **archive** only.
