-- InstaOps: manager role with DB-backed permissions, direct employee assignment,
-- team_leader removal (enum -> manager), visibility without team scope.
-- Does not drop teams/team_id columns or truncate data.

-- ─── Manager permissions (one row per manager user) ───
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

CREATE TABLE IF NOT EXISTS public.security_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  field text NOT NULL,
  old_value text,
  new_value text,
  changed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.security_audit_logs ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.manager_permissions_row(_uid uuid)
RETURNS public.manager_permissions
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT * FROM public.manager_permissions WHERE user_id = _uid
$$;

REVOKE ALL ON FUNCTION public.manager_permissions_row(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.is_manager(_uid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.has_role(_uid, 'manager')
$$;

CREATE OR REPLACE FUNCTION public.manager_can(_uid uuid, _perm text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE mp public.manager_permissions;
BEGIN
  IF NOT public.is_manager(_uid) THEN RETURN false; END IF;
  SELECT * INTO mp FROM public.manager_permissions WHERE user_id = _uid;
  IF NOT FOUND THEN RETURN false; END IF;
  RETURN CASE _perm
    WHEN 'view_inventory' THEN mp.can_view_inventory
    WHEN 'view_account_details' THEN mp.can_view_account_details
    WHEN 'create_accounts' THEN mp.can_create_accounts
    WHEN 'edit_account_fields' THEN mp.can_edit_account_fields
    WHEN 'edit_notes' THEN mp.can_edit_notes
    WHEN 'change_account_status' THEN mp.can_change_account_status
    WHEN 'change_ads_status' THEN mp.can_change_ads_status
    WHEN 'assign_employees' THEN mp.can_assign_employees
    WHEN 'bulk_edit' THEN mp.can_bulk_edit
    WHEN 'view_reports' THEN mp.can_view_reports
    WHEN 'export_data' THEN mp.can_export_data
    WHEN 'reveal_credentials' THEN mp.can_reveal_credentials
    WHEN 'view_activity' THEN mp.can_view_activity
    WHEN 'set_credentials' THEN mp.can_set_credentials
    ELSE false
  END;
END;
$$;

REVOKE ALL ON FUNCTION public.manager_can(uuid, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.can_view_account(_uid uuid, _acc uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.ig_accounts a
    WHERE a.id = _acc
      AND (
        public.has_role(_uid, 'admin')
        OR (public.has_role(_uid, 'employee') AND a.employee_id = _uid)
        OR (
          public.has_role(_uid, 'manager')
          AND (
            public.manager_can(_uid, 'view_inventory')
            OR public.manager_can(_uid, 'view_account_details')
          )
        )
      )
  )
$$;

CREATE OR REPLACE FUNCTION public.can_mutate_account(_uid uuid, _acc uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT
    public.has_role(_uid, 'admin')
    OR (
      public.has_role(_uid, 'manager')
      AND EXISTS (SELECT 1 FROM public.ig_accounts a WHERE a.id = _acc AND a.archived_at IS NULL)
      AND (
        public.manager_can(_uid, 'edit_account_fields')
        OR public.manager_can(_uid, 'edit_notes')
        OR public.manager_can(_uid, 'change_account_status')
        OR public.manager_can(_uid, 'change_ads_status')
        OR public.manager_can(_uid, 'assign_employees')
        OR public.manager_can(_uid, 'bulk_edit')
      )
    )
$$;

-- ─── Role enum: admin | manager | employee (from team_leader) ───
DO $instops_role_enum$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'app_role_legacy') THEN
    DROP FUNCTION IF EXISTS public.has_role(uuid, public.app_role_legacy);
    DROP TYPE public.app_role_legacy;
  ELSIF EXISTS (
    SELECT 1 FROM pg_enum e JOIN pg_type t ON e.enumtypid = t.oid
    WHERE t.typname = 'app_role' AND e.enumlabel = 'team_leader'
  ) THEN
    ALTER TYPE public.app_role RENAME TO app_role_legacy;
    CREATE TYPE public.app_role AS ENUM ('admin', 'manager', 'employee');
    ALTER TABLE public.user_roles ALTER COLUMN role TYPE public.app_role
      USING (
        CASE role::text
          WHEN 'admin' THEN 'admin'::public.app_role
          WHEN 'team_leader' THEN 'manager'::public.app_role
          WHEN 'employee' THEN 'employee'::public.app_role
          ELSE 'employee'::public.app_role
        END
      );
    DROP TYPE public.app_role_legacy;
  END IF;
END;
$instops_role_enum$;

-- Ensure manager rows for all managers (no privileges until admin grants)
INSERT INTO public.manager_permissions (user_id)
SELECT ur.user_id FROM public.user_roles ur
WHERE ur.role = 'manager'::public.app_role
ON CONFLICT (user_id) DO NOTHING;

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

-- Legacy team_leader_id -> employee_id only when employee_id is null and target is an employee role user
UPDATE public.ig_accounts a SET employee_id = a.team_leader_id
WHERE a.employee_id IS NULL
  AND a.team_leader_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = a.team_leader_id AND ur.role = 'employee'::public.app_role);

-- Report unmapped team-only accounts (no employee_id) — see SETUP.md; columns left intact.

CREATE OR REPLACE FUNCTION public._instops_drop_account_policies()
RETURNS void LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  DROP POLICY IF EXISTS "accounts read" ON public.ig_accounts;
  DROP POLICY IF EXISTS "accounts admin insert" ON public.ig_accounts;
  DROP POLICY IF EXISTS "accounts update" ON public.ig_accounts;
  DROP POLICY IF EXISTS "logs read" ON public.activity_logs;
  DROP POLICY IF EXISTS "manager permissions read" ON public.manager_permissions;
  DROP POLICY IF EXISTS "manager permissions admin write" ON public.manager_permissions;
  DROP POLICY IF EXISTS "security audit admin read" ON public.security_audit_logs;
END;
$$;

CREATE OR REPLACE FUNCTION public._instops_recreate_account_policies()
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

  CREATE POLICY "manager permissions read" ON public.manager_permissions FOR SELECT TO authenticated
    USING (
      public.has_role(auth.uid(), 'admin')
      OR user_id = auth.uid()
    );

  CREATE POLICY "manager permissions admin write" ON public.manager_permissions FOR ALL TO authenticated
    USING (public.has_role(auth.uid(), 'admin'))
    WITH CHECK (public.has_role(auth.uid(), 'admin'));

  CREATE POLICY "security audit admin read" ON public.security_audit_logs FOR SELECT TO authenticated
    USING (public.has_role(auth.uid(), 'admin'));
END;
$$;

SELECT public._instops_drop_account_policies();
SELECT public._instops_recreate_account_policies();

REVOKE ALL ON FUNCTION public._instops_drop_account_policies() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._instops_recreate_account_policies() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.ig_accounts_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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
    IF new.internal_id IS DISTINCT FROM old.internal_id
      OR new.archived_at IS DISTINCT FROM old.archived_at OR new.archived_by IS DISTINCT FROM old.archived_by THEN
      RAISE EXCEPTION 'Account not found';
    END IF;
    IF new.team_id IS DISTINCT FROM old.team_id
      OR new.team_leader_id IS DISTINCT FROM old.team_leader_id
      OR new.account_manager_id IS DISTINCT FROM old.account_manager_id
      OR new.ads_manager_id IS DISTINCT FROM old.ads_manager_id
      OR new.funding_status IS DISTINCT FROM old.funding_status
      OR new.error_description IS DISTINCT FROM old.error_description THEN
      RAISE EXCEPTION 'Account not found';
    END IF;
    IF new.username IS DISTINCT FROM old.username AND NOT public.manager_can(uid, 'edit_account_fields') THEN
      RAISE EXCEPTION 'Account not found';
    END IF;
    IF new.notes IS DISTINCT FROM old.notes AND NOT public.manager_can(uid, 'edit_notes') THEN
      RAISE EXCEPTION 'Account not found';
    END IF;
    IF (new.account_status_id IS DISTINCT FROM old.account_status_id OR new.account_status IS DISTINCT FROM old.account_status)
      AND NOT public.manager_can(uid, 'change_account_status') THEN
      RAISE EXCEPTION 'Account not found';
    END IF;
    IF (new.ads_status_id IS DISTINCT FROM old.ads_status_id OR new.ads_status IS DISTINCT FROM old.ads_status)
      AND NOT public.manager_can(uid, 'change_ads_status') THEN
      RAISE EXCEPTION 'Account not found';
    END IF;
    IF new.employee_id IS DISTINCT FROM old.employee_id AND NOT public.manager_can(uid, 'assign_employees') THEN
      RAISE EXCEPTION 'Account not found';
    END IF;
    new.updated_at := now();
    new.updated_by := uid;
    RETURN new;
  END IF;

  IF public.has_role(uid, 'employee') THEN
    IF old.employee_id IS DISTINCT FROM uid THEN RAISE EXCEPTION 'Account not found'; END IF;
    IF new.notes IS DISTINCT FROM old.notes
      AND new.internal_id IS NOT DISTINCT FROM old.internal_id
      AND new.username IS NOT DISTINCT FROM old.username
      AND new.employee_id IS NOT DISTINCT FROM old.employee_id
      AND new.account_status_id IS NOT DISTINCT FROM old.account_status_id
      AND new.ads_status_id IS NOT DISTINCT FROM old.ads_status_id
      AND new.account_status IS NOT DISTINCT FROM old.account_status
      AND new.ads_status IS NOT DISTINCT FROM old.ads_status
      AND new.profile_url IS NOT DISTINCT FROM old.profile_url
      AND new.archived_at IS NOT DISTINCT FROM old.archived_at
      AND new.team_id IS NOT DISTINCT FROM old.team_id THEN
      new.updated_at := now();
      new.updated_by := uid;
      RETURN new;
    END IF;
    RAISE EXCEPTION 'Forbidden';
  END IF;

  RAISE EXCEPTION 'Account not found';
END;
$$;

CREATE OR REPLACE FUNCTION public.set_account_credentials(
  _account_id uuid,
  _password text DEFAULT NULL,
  _two_factor text DEFAULT NULL
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); k text;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF public.has_role(uid, 'admin') THEN
    NULL;
  ELSIF public.has_role(uid, 'manager')
    AND public.manager_can(uid, 'set_credentials')
    AND public.can_view_account(uid, _account_id) THEN
    NULL;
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

  IF _password IS NOT NULL AND length(trim(_password)) > 0 THEN
    INSERT INTO public.activity_logs(account_id, field, old_value, new_value, changed_by)
    VALUES (_account_id, 'password', NULL, 'updated', uid);
  END IF;
  IF _two_factor IS NOT NULL THEN
    INSERT INTO public.activity_logs(account_id, field, old_value, new_value, changed_by)
    VALUES (_account_id, 'two_factor', NULL, CASE WHEN length(trim(coalesce(_two_factor, ''))) > 0 THEN 'updated' ELSE 'cleared' END, uid);
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.reveal_account_credentials(_account_id uuid, _fields text[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); k text; rec public.account_credentials%ROWTYPE; out jsonb := '{}'::jsonb; f text;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;

  IF public.has_role(uid, 'admin') THEN
    NULL;
  ELSIF public.has_role(uid, 'manager')
    AND public.manager_can(uid, 'reveal_credentials')
    AND public.can_view_account(uid, _account_id) THEN
    NULL;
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
$$;

CREATE OR REPLACE FUNCTION public.next_account_code()
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n bigint;
BEGIN
  IF NOT (
    public.has_role(auth.uid(), 'admin')
    OR (public.has_role(auth.uid(), 'manager') AND public.manager_can(auth.uid(), 'create_accounts'))
  ) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  SELECT COALESCE(MAX((substring(internal_id from 4))::bigint), 1000) + 1 INTO n FROM public.ig_accounts;
  RETURN 'IG-' || lpad(n::text, 4, '0');
END;
$$;

CREATE OR REPLACE FUNCTION public.ig_accounts_log()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF new.account_status_id IS DISTINCT FROM old.account_status_id THEN
    INSERT INTO public.activity_logs(account_id, field, old_value, new_value, changed_by)
    VALUES (new.id, 'account_status', old.account_status_id::text, new.account_status_id::text, auth.uid());
  ELSIF new.account_status IS DISTINCT FROM old.account_status THEN
    INSERT INTO public.activity_logs(account_id, field, old_value, new_value, changed_by)
    VALUES (new.id, 'account_status', old.account_status::text, new.account_status::text, auth.uid());
  END IF;
  IF new.ads_status_id IS DISTINCT FROM old.ads_status_id THEN
    INSERT INTO public.activity_logs(account_id, field, old_value, new_value, changed_by)
    VALUES (new.id, 'ads_status', old.ads_status_id::text, new.ads_status_id::text, auth.uid());
  ELSIF new.ads_status IS DISTINCT FROM old.ads_status THEN
    INSERT INTO public.activity_logs(account_id, field, old_value, new_value, changed_by)
    VALUES (new.id, 'ads_status', old.ads_status::text, new.ads_status::text, auth.uid());
  END IF;
  IF new.notes IS DISTINCT FROM old.notes THEN
    INSERT INTO public.activity_logs(account_id, field, old_value, new_value, changed_by)
    VALUES (new.id, 'notes', left(old.notes, 200), left(new.notes, 200), auth.uid());
  END IF;
  IF new.employee_id IS DISTINCT FROM old.employee_id THEN
    INSERT INTO public.activity_logs(account_id, field, old_value, new_value, changed_by)
    VALUES (new.id, 'employee', old.employee_id::text, new.employee_id::text, auth.uid());
  END IF;
  IF new.username IS DISTINCT FROM old.username THEN
    INSERT INTO public.activity_logs(account_id, field, old_value, new_value, changed_by)
    VALUES (new.id, 'instagram_username', old.username, new.username, auth.uid());
  END IF;
  RETURN new;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_manager_permissions(
  _user_id uuid,
  _permissions jsonb
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); old_row public.manager_permissions; new_row public.manager_permissions;
BEGIN
  IF NOT public.has_role(uid, 'admin') THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = 'manager') THEN
    RAISE EXCEPTION 'User is not a manager';
  END IF;

  SELECT * INTO old_row FROM public.manager_permissions WHERE user_id = _user_id;

  INSERT INTO public.manager_permissions (
    user_id,
    can_view_inventory, can_view_account_details, can_create_accounts, can_edit_account_fields,
    can_edit_notes, can_change_account_status, can_change_ads_status, can_assign_employees,
    can_bulk_edit, can_view_reports, can_export_data, can_reveal_credentials, can_view_activity,
    can_set_credentials, updated_at, updated_by
  ) VALUES (
    _user_id,
    COALESCE((_permissions->>'can_view_inventory')::boolean, false),
    COALESCE((_permissions->>'can_view_account_details')::boolean, false),
    COALESCE((_permissions->>'can_create_accounts')::boolean, false),
    COALESCE((_permissions->>'can_edit_account_fields')::boolean, false),
    COALESCE((_permissions->>'can_edit_notes')::boolean, false),
    COALESCE((_permissions->>'can_change_account_status')::boolean, false),
    COALESCE((_permissions->>'can_change_ads_status')::boolean, false),
    COALESCE((_permissions->>'can_assign_employees')::boolean, false),
    COALESCE((_permissions->>'can_bulk_edit')::boolean, false),
    COALESCE((_permissions->>'can_view_reports')::boolean, false),
    COALESCE((_permissions->>'can_export_data')::boolean, false),
    COALESCE((_permissions->>'can_reveal_credentials')::boolean, false),
    COALESCE((_permissions->>'can_view_activity')::boolean, false),
    COALESCE((_permissions->>'can_set_credentials')::boolean, false),
    now(),
    uid
  )
  ON CONFLICT (user_id) DO UPDATE SET
    can_view_inventory = EXCLUDED.can_view_inventory,
    can_view_account_details = EXCLUDED.can_view_account_details,
    can_create_accounts = EXCLUDED.can_create_accounts,
    can_edit_account_fields = EXCLUDED.can_edit_account_fields,
    can_edit_notes = EXCLUDED.can_edit_notes,
    can_change_account_status = EXCLUDED.can_change_account_status,
    can_change_ads_status = EXCLUDED.can_change_ads_status,
    can_assign_employees = EXCLUDED.can_assign_employees,
    can_bulk_edit = EXCLUDED.can_bulk_edit,
    can_view_reports = EXCLUDED.can_view_reports,
    can_export_data = EXCLUDED.can_export_data,
    can_reveal_credentials = EXCLUDED.can_reveal_credentials,
    can_view_activity = EXCLUDED.can_view_activity,
    can_set_credentials = EXCLUDED.can_set_credentials,
    updated_at = now(),
    updated_by = uid
  RETURNING * INTO new_row;

  INSERT INTO public.security_audit_logs(subject_user_id, field, old_value, new_value, changed_by)
  VALUES (
    _user_id,
    'manager_permissions',
    CASE WHEN old_row IS NULL THEN NULL ELSE row_to_json(old_row)::text END,
    row_to_json(new_row)::text,
    uid
  );
END;
$$;
GRANT EXECUTE ON FUNCTION public.set_manager_permissions(uuid, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.delete_account_status(_id uuid, _replacement_id uuid DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE cnt bigint;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Forbidden'; END IF;
  SELECT count(*) INTO cnt FROM public.ig_accounts WHERE account_status_id = _id;
  IF cnt > 0 AND _replacement_id IS NULL THEN
    RAISE EXCEPTION 'Status in use by % account(s); provide replacement id', cnt;
  END IF;
  IF _replacement_id IS NOT NULL THEN
    UPDATE public.ig_accounts SET account_status_id = _replacement_id WHERE account_status_id = _id;
  END IF;
  DELETE FROM public.account_statuses WHERE id = _id;
END;
$$;
GRANT EXECUTE ON FUNCTION public.delete_account_status(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.delete_ads_status(_id uuid, _replacement_id uuid DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE cnt bigint;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Forbidden'; END IF;
  SELECT count(*) INTO cnt FROM public.ig_accounts WHERE ads_status_id = _id;
  IF cnt > 0 AND _replacement_id IS NULL THEN
    RAISE EXCEPTION 'Status in use by % account(s); provide replacement id', cnt;
  END IF;
  IF _replacement_id IS NOT NULL THEN
    UPDATE public.ig_accounts SET ads_status_id = _replacement_id WHERE ads_status_id = _id;
  END IF;
  DELETE FROM public.ads_statuses WHERE id = _id;
END;
$$;
GRANT EXECUTE ON FUNCTION public.delete_ads_status(uuid, uuid) TO authenticated;

GRANT SELECT ON public.manager_permissions TO authenticated;
GRANT ALL ON public.manager_permissions TO service_role;
GRANT SELECT ON public.security_audit_logs TO authenticated;
GRANT ALL ON public.security_audit_logs TO service_role;
