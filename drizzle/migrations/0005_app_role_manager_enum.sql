-- Fix: invalid input value for enum app_role: "manager"
-- Live DBs after 0003 have app_role = admin | team_leader | employee.
-- Application inserts manager. This migration is idempotent and safe to re-run.
-- Does not truncate or drop user/account tables.

-- ─── Ensure manager_permissions exists (0004 may not have been applied) ───
CREATE TABLE IF NOT EXISTS public.manager_permissions (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  can_view_inventory boolean NOT NULL DEFAULT false,
  can_view_account_details boolean NOT NULL DEFAULT false,
  can_create_accounts boolean NOT NULL DEFAULT false,
  can_edit_account_fields boolean NOT NULL DEFAULT false,
  can_edit_notes boolean NOT NULL DEFAULT false,
  can_change_account_status boolean NOT NULL DEFAULT false,
  can_change_ads_status boolean NOT NULL DEFAULT false,
  can_assign_employees boolean NOT NULL DEFAULT false,
  can_bulk_edit boolean NOT NULL DEFAULT false,
  can_view_reports boolean NOT NULL DEFAULT false,
  can_export_data boolean NOT NULL DEFAULT false,
  can_reveal_credentials boolean NOT NULL DEFAULT false,
  can_view_activity boolean NOT NULL DEFAULT false,
  can_set_credentials boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL
);

ALTER TABLE public.manager_permissions ENABLE ROW LEVEL SECURITY;

-- ─── Enum: admin | manager | employee ───
DO $app_role_manager$
DECLARE
  has_manager boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM pg_enum e JOIN pg_type t ON e.enumtypid = t.oid
    WHERE t.typname = 'app_role' AND e.enumlabel = 'manager'
  ) INTO has_manager;

  IF has_manager THEN
    RAISE NOTICE 'app_role already includes manager; skipping enum swap';
    RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'app_role_legacy') THEN
    DROP FUNCTION IF EXISTS public.has_role(uuid, public.app_role_legacy);
    DROP TYPE public.app_role_legacy;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'app_role') THEN
    RAISE EXCEPTION 'public.app_role type missing; apply 0000_migration.sql first';
  END IF;

  DROP FUNCTION IF EXISTS public.has_role(uuid, public.app_role);

  RAISE NOTICE 'Remapping roles: team_leader->manager; account_manager, ads_manager, funding_manager->employee';

  ALTER TYPE public.app_role RENAME TO app_role_legacy;
  CREATE TYPE public.app_role AS ENUM ('admin', 'manager', 'employee');

  ALTER TABLE public.user_roles ALTER COLUMN role TYPE public.app_role
    USING (
      CASE role::text
        WHEN 'admin' THEN 'admin'::public.app_role
        WHEN 'manager' THEN 'manager'::public.app_role
        WHEN 'team_leader' THEN 'manager'::public.app_role
        WHEN 'employee' THEN 'employee'::public.app_role
        WHEN 'account_manager' THEN 'employee'::public.app_role
        WHEN 'ads_manager' THEN 'employee'::public.app_role
        WHEN 'funding_manager' THEN 'employee'::public.app_role
        ELSE 'employee'::public.app_role
      END
    );

  DROP FUNCTION IF EXISTS public.has_role(uuid, public.app_role_legacy);
  DROP TYPE public.app_role_legacy;
END;
$app_role_manager$;

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role)
$$;

DROP TRIGGER IF EXISTS user_roles_team_leader_check ON public.user_roles;
DROP FUNCTION IF EXISTS public.user_roles_team_leader_check();

CREATE OR REPLACE FUNCTION public.user_roles_manager_seed()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF new.role = 'manager'::public.app_role THEN
    INSERT INTO public.manager_permissions (user_id) VALUES (new.user_id)
    ON CONFLICT (user_id) DO NOTHING;
  END IF;
  IF TG_OP = 'UPDATE' AND old.role = 'manager'::public.app_role AND new.role <> 'manager'::public.app_role THEN
    DELETE FROM public.manager_permissions WHERE user_id = new.user_id;
  END IF;
  RETURN new;
END;
$$;

DROP TRIGGER IF EXISTS user_roles_manager_seed ON public.user_roles;
CREATE TRIGGER user_roles_manager_seed AFTER INSERT OR UPDATE ON public.user_roles
  FOR EACH ROW EXECUTE FUNCTION public.user_roles_manager_seed();

INSERT INTO public.manager_permissions (user_id)
SELECT ur.user_id FROM public.user_roles ur
WHERE ur.role = 'manager'::public.app_role
ON CONFLICT (user_id) DO NOTHING;

-- If 0004 permission functions are not installed, replace team_leader checks with manager (0003-era behaviour).
DO $patch_team_leader_functions$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON p.pronamespace = n.oid
    WHERE n.nspname = 'public' AND p.proname = 'manager_can'
  ) THEN
    RAISE NOTICE 'manager_can present; run 0004_instops_managers.sql for full InstaOps authorization if not already applied';
    RETURN;
  END IF;

  CREATE OR REPLACE FUNCTION public.can_mutate_account(_uid uuid, _acc uuid)
  RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
    SELECT
      public.has_role(_uid, 'admin')
      OR (
        public.has_role(_uid, 'manager')
        AND EXISTS (
          SELECT 1 FROM public.ig_accounts a
          WHERE a.id = _acc AND a.archived_at IS NULL
            AND a.team_id IS NOT NULL AND a.team_id = public.user_team_id(_uid)
        )
      )
  $fn$;

  CREATE OR REPLACE FUNCTION public.ig_accounts_guard()
  RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
  DECLARE uid uuid := auth.uid();
  BEGIN
    IF uid IS NULL THEN RETURN new; END IF;
    IF TG_OP = 'UPDATE' AND old.archived_at IS NOT NULL AND NOT public.has_role(uid, 'admin') THEN
      RAISE EXCEPTION 'Account is archived';
    END IF;
    new.username := trim(both '@' from new.username);
    new.username_normalized := lower(new.username);
    IF public.has_role(uid, 'admin') THEN
      new.updated_at := now();
      new.updated_by := uid;
      RETURN new;
    END IF;
    IF public.has_role(uid, 'manager') AND public.can_mutate_account(uid, old.id) THEN
      IF new.internal_id IS DISTINCT FROM old.internal_id OR new.team_id IS DISTINCT FROM old.team_id
        OR new.archived_at IS DISTINCT FROM old.archived_at OR new.archived_by IS DISTINCT FROM old.archived_by THEN
        RAISE EXCEPTION 'Account not found';
      END IF;
      IF new.employee_id IS DISTINCT FROM old.employee_id OR new.team_leader_id IS DISTINCT FROM old.team_leader_id
        OR new.account_manager_id IS DISTINCT FROM old.account_manager_id OR new.ads_manager_id IS DISTINCT FROM old.ads_manager_id
        OR new.funding_status IS DISTINCT FROM old.funding_status OR new.error_description IS DISTINCT FROM old.error_description THEN
        RAISE EXCEPTION 'Account not found';
      END IF;
      new.updated_at := now();
      new.updated_by := uid;
      RETURN new;
    END IF;
    IF public.has_role(uid, 'employee') THEN
      IF new.notes IS DISTINCT FROM old.notes
        AND new.internal_id IS NOT DISTINCT FROM old.internal_id
        AND new.username IS NOT DISTINCT FROM old.username
        AND new.team_id IS NOT DISTINCT FROM old.team_id
        AND new.account_status_id IS NOT DISTINCT FROM old.account_status_id
        AND new.ads_status_id IS NOT DISTINCT FROM old.ads_status_id
        AND new.account_status IS NOT DISTINCT FROM old.account_status
        AND new.ads_status IS NOT DISTINCT FROM old.ads_status
        AND new.profile_url IS NOT DISTINCT FROM old.profile_url
        AND new.archived_at IS NOT DISTINCT FROM old.archived_at THEN
        new.updated_at := now();
        new.updated_by := uid;
        RETURN new;
      END IF;
      RAISE EXCEPTION 'Forbidden';
    END IF;
    RAISE EXCEPTION 'Account not found';
  END;
  $fn$;

  CREATE OR REPLACE FUNCTION public.set_account_credentials(
    _account_id uuid,
    _password text DEFAULT NULL,
    _two_factor text DEFAULT NULL
  )
  RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
  DECLARE uid uuid := auth.uid(); k text; team uuid;
  BEGIN
    IF uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
    IF public.has_role(uid, 'admin') THEN
      NULL;
    ELSIF public.has_role(uid, 'manager') THEN
      SELECT p.team_id INTO team FROM public.profiles p WHERE p.id = uid;
      IF team IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.ig_accounts a WHERE a.id = _account_id AND a.team_id = team AND a.archived_at IS NULL
      ) THEN
        RAISE EXCEPTION 'Account not found';
      END IF;
    ELSE
      RAISE EXCEPTION 'Account not found';
    END IF;
    k := public.dencore_credentials_key();
    INSERT INTO public.account_credentials (account_id, password_enc, twofa_enc, updated_by, updated_at)
    VALUES (
      _account_id,
      CASE WHEN _password IS NOT NULL AND length(trim(_password)) > 0 THEN pgp_sym_encrypt(_password, k) ELSE NULL END,
      CASE WHEN _two_factor IS NOT NULL AND length(trim(_two_factor)) > 0 THEN pgp_sym_encrypt(_two_factor, k) ELSE NULL END,
      uid,
      now()
    )
    ON CONFLICT (account_id) DO UPDATE SET
      password_enc = COALESCE(EXCLUDED.password_enc, account_credentials.password_enc),
      twofa_enc = COALESCE(EXCLUDED.twofa_enc, account_credentials.twofa_enc),
      updated_by = uid,
      updated_at = now();
  END;
  $fn$;

  CREATE OR REPLACE FUNCTION public.reveal_account_credentials(_account_id uuid, _fields text[])
  RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
  DECLARE uid uuid := auth.uid(); k text; team uuid; rec public.account_credentials%ROWTYPE; out jsonb := '{}'::jsonb; f text;
  BEGIN
    IF uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
    IF public.has_role(uid, 'admin') THEN
      NULL;
    ELSIF public.has_role(uid, 'manager') THEN
      SELECT p.team_id INTO team FROM public.profiles p WHERE p.id = uid;
      IF team IS NULL OR NOT EXISTS (SELECT 1 FROM public.ig_accounts a WHERE a.id = _account_id AND a.team_id = team) THEN
        RAISE EXCEPTION 'Account not found';
      END IF;
    ELSE
      RAISE EXCEPTION 'Account not found';
    END IF;
    SELECT * INTO rec FROM public.account_credentials WHERE account_id = _account_id;
    IF NOT FOUND THEN RETURN out; END IF;
    k := public.dencore_credentials_key();
    FOREACH f IN ARRAY _fields LOOP
      IF f = 'password' AND rec.password_enc IS NOT NULL THEN
        out := out || jsonb_build_object('password', pgp_sym_decrypt(rec.password_enc, k));
      ELSIF f = 'twoFactor' AND rec.twofa_enc IS NOT NULL THEN
        out := out || jsonb_build_object('twoFactor', pgp_sym_decrypt(rec.twofa_enc, k));
      END IF;
    END LOOP;
    INSERT INTO public.activity_logs(account_id, field, old_value, new_value, changed_by)
    VALUES (_account_id, 'credential_reveal', NULL, array_to_string(_fields, ','), uid);
    RETURN out;
  END;
  $fn$;
END;
$patch_team_leader_functions$;

-- Verify (run manually after apply):
-- SELECT enumlabel FROM pg_enum e JOIN pg_type t ON e.enumtypid = t.oid WHERE t.typname = 'app_role' ORDER BY 1;
-- expect: admin, employee, manager
