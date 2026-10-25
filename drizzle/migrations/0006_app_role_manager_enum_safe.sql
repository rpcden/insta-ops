-- Corrected app_role migration: admin | manager | employee
-- Fixes 2BP01 when dropping has_role(uuid, app_role) — drops dependent RLS policies first,
-- performs enum swap, recreates has_role, then restores policies (no CASCADE, no data loss).
-- Use this instead of re-running 0005_app_role_manager_enum.sql if that failed on DROP FUNCTION.
-- Idempotent when manager enum label already exists.

-- ─── Policy drop helpers (must match live policy names from 0000–0004) ───
CREATE OR REPLACE FUNCTION public._instops_drop_all_has_role_policies()
RETURNS void LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  DROP POLICY IF EXISTS "teams admin write" ON public.teams;
  DROP POLICY IF EXISTS "profiles self update" ON public.profiles;
  DROP POLICY IF EXISTS "roles admin insert" ON public.user_roles;
  DROP POLICY IF EXISTS "roles admin delete" ON public.user_roles;
  DROP POLICY IF EXISTS "accounts admin insert" ON public.ig_accounts;
  DROP POLICY IF EXISTS "accounts admin delete" ON public.ig_accounts;
  DROP POLICY IF EXISTS "accounts read" ON public.ig_accounts;
  DROP POLICY IF EXISTS "accounts update" ON public.ig_accounts;
  DROP POLICY IF EXISTS "funding read" ON public.funding_requests;
  DROP POLICY IF EXISTS "funding insert" ON public.funding_requests;
  DROP POLICY IF EXISTS "funding handle" ON public.funding_requests;
  DROP POLICY IF EXISTS "logs read" ON public.activity_logs;
  IF to_regclass('public.account_statuses') IS NOT NULL THEN
    DROP POLICY IF EXISTS "account statuses read" ON public.account_statuses;
    DROP POLICY IF EXISTS "account statuses admin write" ON public.account_statuses;
  END IF;
  IF to_regclass('public.ads_statuses') IS NOT NULL THEN
    DROP POLICY IF EXISTS "ads statuses read" ON public.ads_statuses;
    DROP POLICY IF EXISTS "ads statuses admin write" ON public.ads_statuses;
  END IF;
  IF to_regclass('public.manager_permissions') IS NOT NULL THEN
    DROP POLICY IF EXISTS "manager permissions read" ON public.manager_permissions;
    DROP POLICY IF EXISTS "manager permissions admin write" ON public.manager_permissions;
  END IF;
  IF to_regclass('public.security_audit_logs') IS NOT NULL THEN
    DROP POLICY IF EXISTS "security audit admin read" ON public.security_audit_logs;
  END IF;
END;
$$;

-- Recreate base policies (teams, profiles, roles, funding, status catalogues) — 0003 semantics, admin-only funding handle.
CREATE OR REPLACE FUNCTION public._instops_recreate_base_has_role_policies()
RETURNS void LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  CREATE POLICY "teams admin write" ON public.teams FOR ALL TO authenticated
    USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));

  CREATE POLICY "profiles self update" ON public.profiles FOR UPDATE TO authenticated
    USING (id = auth.uid() OR public.has_role(auth.uid(), 'admin'))
    WITH CHECK (id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

  CREATE POLICY "roles admin insert" ON public.user_roles FOR INSERT TO authenticated
    WITH CHECK (public.has_role(auth.uid(), 'admin'));
  CREATE POLICY "roles admin delete" ON public.user_roles FOR DELETE TO authenticated
    USING (public.has_role(auth.uid(), 'admin') AND user_id <> auth.uid());

  CREATE POLICY "accounts admin delete" ON public.ig_accounts FOR DELETE TO authenticated
    USING (public.has_role(auth.uid(), 'admin'));

  CREATE POLICY "funding read" ON public.funding_requests FOR SELECT TO authenticated
    USING (requested_by = auth.uid() OR public.can_view_account(auth.uid(), account_id));
  CREATE POLICY "funding insert" ON public.funding_requests FOR INSERT TO authenticated
    WITH CHECK (requested_by = auth.uid() AND status = 'pending' AND public.can_view_account(auth.uid(), account_id));
  CREATE POLICY "funding handle" ON public.funding_requests FOR UPDATE TO authenticated
    USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));

  IF to_regclass('public.account_statuses') IS NOT NULL THEN
    ALTER TABLE public.account_statuses ENABLE ROW LEVEL SECURITY;
    CREATE POLICY "account statuses read" ON public.account_statuses FOR SELECT TO authenticated USING (true);
    CREATE POLICY "account statuses admin write" ON public.account_statuses FOR ALL TO authenticated
      USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));
  END IF;
  IF to_regclass('public.ads_statuses') IS NOT NULL THEN
    ALTER TABLE public.ads_statuses ENABLE ROW LEVEL SECURITY;
    CREATE POLICY "ads statuses read" ON public.ads_statuses FOR SELECT TO authenticated USING (true);
    CREATE POLICY "ads statuses admin write" ON public.ads_statuses FOR ALL TO authenticated
      USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));
  END IF;
END;
$$;

-- Account / log / manager-permission policies (0004 InstaOps when manager_can exists).
CREATE OR REPLACE FUNCTION public._instops_recreate_account_rls_policies()
RETURNS void LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  CREATE POLICY "accounts read" ON public.ig_accounts FOR SELECT TO authenticated
    USING (public.can_view_account(auth.uid(), id));

  CREATE POLICY "accounts admin insert" ON public.ig_accounts FOR INSERT TO authenticated
    WITH CHECK (
      public.has_role(auth.uid(), 'admin')
      OR (public.has_role(auth.uid(), 'manager') AND public.manager_can(auth.uid(), 'create_accounts'))
    );

  CREATE POLICY "accounts update" ON public.ig_accounts FOR UPDATE TO authenticated
    USING (
      archived_at IS NULL AND (
        public.has_role(auth.uid(), 'admin')
        OR public.can_mutate_account(auth.uid(), id)
        OR (public.has_role(auth.uid(), 'employee') AND employee_id = auth.uid())
      )
    )
    WITH CHECK (
      archived_at IS NULL AND (
        public.has_role(auth.uid(), 'admin')
        OR public.can_mutate_account(auth.uid(), id)
        OR (public.has_role(auth.uid(), 'employee') AND employee_id = auth.uid())
      )
    );

  CREATE POLICY "logs read" ON public.activity_logs FOR SELECT TO authenticated
    USING (
      public.has_role(auth.uid(), 'admin')
      OR (
        public.can_view_account(auth.uid(), account_id)
        AND (
          public.has_role(auth.uid(), 'employee')
          OR public.manager_can(auth.uid(), 'view_activity')
        )
      )
    );

  IF to_regclass('public.manager_permissions') IS NOT NULL THEN
    ALTER TABLE public.manager_permissions ENABLE ROW LEVEL SECURITY;
    CREATE POLICY "manager permissions read" ON public.manager_permissions FOR SELECT TO authenticated
      USING (public.has_role(auth.uid(), 'admin') OR user_id = auth.uid());
    CREATE POLICY "manager permissions admin write" ON public.manager_permissions FOR ALL TO authenticated
      USING (public.has_role(auth.uid(), 'admin'))
      WITH CHECK (public.has_role(auth.uid(), 'admin'));
  END IF;

  IF to_regclass('public.security_audit_logs') IS NOT NULL THEN
    ALTER TABLE public.security_audit_logs ENABLE ROW LEVEL SECURITY;
    CREATE POLICY "security audit admin read" ON public.security_audit_logs FOR SELECT TO authenticated
      USING (public.has_role(auth.uid(), 'admin'));
  END IF;
END;
$$;

-- Legacy 0003 account policies (full inventory read) when manager_can is not installed yet.
CREATE OR REPLACE FUNCTION public._instops_recreate_legacy_account_rls_policies()
RETURNS void LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  CREATE POLICY "accounts read" ON public.ig_accounts FOR SELECT TO authenticated USING (true);
  CREATE POLICY "accounts admin insert" ON public.ig_accounts FOR INSERT TO authenticated
    WITH CHECK (public.has_role(auth.uid(), 'admin'));
  CREATE POLICY "accounts update" ON public.ig_accounts FOR UPDATE TO authenticated
    USING (
      archived_at IS NULL AND (
        public.has_role(auth.uid(), 'admin')
        OR public.can_mutate_account(auth.uid(), id)
        OR public.has_role(auth.uid(), 'employee')
      )
    )
    WITH CHECK (
      archived_at IS NULL AND (
        public.has_role(auth.uid(), 'admin')
        OR public.can_mutate_account(auth.uid(), id)
        OR public.has_role(auth.uid(), 'employee')
      )
    );
  CREATE POLICY "logs read" ON public.activity_logs FOR SELECT TO authenticated
    USING (public.can_view_account(auth.uid(), account_id));
END;
$$;

CREATE OR REPLACE FUNCTION public._instops_restore_all_rls_after_enum()
RETURNS void LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  PERFORM public._instops_recreate_base_has_role_policies();
  IF EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON p.pronamespace = n.oid
    WHERE n.nspname = 'public' AND p.proname = 'manager_can'
  ) THEN
    PERFORM public._instops_recreate_account_rls_policies();
  ELSE
    PERFORM public._instops_recreate_legacy_account_rls_policies();
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public._instops_drop_all_has_role_policies() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._instops_recreate_base_has_role_policies() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._instops_recreate_account_rls_policies() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._instops_recreate_legacy_account_rls_policies() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._instops_restore_all_rls_after_enum() FROM PUBLIC, anon, authenticated;

-- ─── manager_permissions table (from 0004/0005; no-op if present) ───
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

-- ─── Enum swap (only when manager label missing) ───
DO $instops_enum_manager$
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

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'app_role') THEN
    RAISE EXCEPTION 'public.app_role missing; apply 0000_migration.sql first';
  END IF;

  IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'app_role_legacy') THEN
    PERFORM public._instops_drop_all_has_role_policies();
    DROP FUNCTION IF EXISTS public.has_role(uuid, public.app_role_legacy);
    DROP TYPE public.app_role_legacy;
  END IF;

  PERFORM public._instops_drop_all_has_role_policies();

  DROP FUNCTION IF EXISTS public.has_role(uuid, public.app_role);

  RAISE NOTICE 'Mapping team_leader->manager; account_manager, ads_manager, funding_manager->employee';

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
$instops_enum_manager$;

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role)
$$;

CREATE OR REPLACE FUNCTION public.profile_emails()
RETURNS TABLE (id uuid, email text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.id, p.email FROM public.profiles p
  WHERE p.id = auth.uid() OR public.has_role(auth.uid(), 'admin'::public.app_role)
$$;

REVOKE EXECUTE ON FUNCTION public.profile_emails() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.profile_emails() TO authenticated;

SELECT public._instops_restore_all_rls_after_enum();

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

-- Manual verification:
-- SELECT enumlabel FROM pg_enum e JOIN pg_type t ON e.enumtypid = t.oid WHERE t.typname = 'app_role' ORDER BY 1;
-- SELECT policyname, tablename FROM pg_policies WHERE schemaname = 'public' ORDER BY tablename, policyname;
