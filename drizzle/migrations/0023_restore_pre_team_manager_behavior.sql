-- Forward-only corrective migration: restore InstaOps security behavior to post-0017 baseline
-- (app commit 816d6da). Does NOT drop tables/columns/enums/data/roles/teams.
-- Does NOT run UPDATE/DELETE/TRUNCATE on application data at apply time (definitions only).
-- Source of truth: committed migrations 0000, 0006, 0009, 0011, 0013, 0014, 0017.
-- Apply only after read-only verification. Idempotent where possible.
--
-- Expected production fingerprint (partial Team): profiles_team_guard,
-- user_roles_team_leader_seed present; team_leader enum / team_leader_permissions absent.
-- All DROP TRIGGER / DROP POLICY use IF EXISTS for objects that may be missing.

-- ─── A. Remove Team-era triggers not present through 0017 ───

DROP TRIGGER IF EXISTS profiles_team_guard ON public.profiles;
DROP TRIGGER IF EXISTS ig_accounts_sync_team_from_employee ON public.ig_accounts;
DROP TRIGGER IF EXISTS user_roles_team_leader_check ON public.user_roles;
DROP TRIGGER IF EXISTS user_roles_team_leader_seed ON public.user_roles;

-- ─── B. manager_can + set_manager_permissions (0017; supersedes 0022 manage_teams branch) ───
-- Note: manager_permissions.can_manage_teams column (0022) is left intact; 0017 RPC does not
-- read/write that flag, so existing values are preserved on permission updates.

CREATE OR REPLACE FUNCTION public.manager_can(_uid uuid, _perm text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  mp public.manager_permissions;
BEGIN
  IF auth.uid() IS NOT NULL AND _uid IS DISTINCT FROM auth.uid() THEN
    RETURN false;
  END IF;

  IF NOT public.is_manager(_uid) THEN
    RETURN false;
  END IF;

  SELECT * INTO mp FROM public.manager_permissions WHERE user_id = _uid;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  RETURN CASE _perm
    WHEN 'view_inventory' THEN mp.can_view_inventory
    WHEN 'view_account_details' THEN mp.can_view_account_details
    WHEN 'create_accounts' THEN mp.can_create_accounts
    WHEN 'bulk_create_accounts' THEN mp.can_bulk_create_accounts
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
    WHEN 'manage_account_statuses' THEN mp.can_manage_account_statuses
    WHEN 'manage_ads_statuses' THEN mp.can_manage_ads_statuses
    ELSE false
  END;
END;
$$;

REVOKE ALL ON FUNCTION public.manager_can(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manager_can(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_manager_permissions(
  _user_id uuid,
  _permissions jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  old_row public.manager_permissions;
  new_row public.manager_permissions;
BEGIN
  IF NOT public.has_role(uid, 'admin') THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = 'manager') THEN
    RAISE EXCEPTION 'User is not a manager';
  END IF;

  SELECT * INTO old_row FROM public.manager_permissions WHERE user_id = _user_id;

  INSERT INTO public.manager_permissions (
    user_id,
    can_view_inventory, can_view_account_details, can_create_accounts, can_bulk_create_accounts,
    can_edit_account_fields, can_edit_notes, can_change_account_status, can_change_ads_status,
    can_assign_employees, can_bulk_edit, can_view_reports, can_export_data, can_reveal_credentials,
    can_view_activity, can_set_credentials, can_manage_account_statuses, can_manage_ads_statuses,
    updated_at, updated_by
  ) VALUES (
    _user_id,
    COALESCE((_permissions->>'can_view_inventory')::boolean, false),
    COALESCE((_permissions->>'can_view_account_details')::boolean, false),
    COALESCE((_permissions->>'can_create_accounts')::boolean, false),
    COALESCE((_permissions->>'can_bulk_create_accounts')::boolean, false),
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
    COALESCE((_permissions->>'can_manage_account_statuses')::boolean, false),
    COALESCE((_permissions->>'can_manage_ads_statuses')::boolean, false),
    now(),
    uid
  )
  ON CONFLICT (user_id) DO UPDATE SET
    can_view_inventory = EXCLUDED.can_view_inventory,
    can_view_account_details = EXCLUDED.can_view_account_details,
    can_create_accounts = EXCLUDED.can_create_accounts,
    can_bulk_create_accounts = EXCLUDED.can_bulk_create_accounts,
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
    can_manage_account_statuses = EXCLUDED.can_manage_account_statuses,
    can_manage_ads_statuses = EXCLUDED.can_manage_ads_statuses,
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

-- ─── C. Account access helpers (0009) ───

CREATE OR REPLACE FUNCTION public.can_view_account(_uid uuid, _acc uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.ig_accounts a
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
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.has_role(_uid, 'admin')
    OR (
      public.has_role(_uid, 'manager')
      AND EXISTS (
        SELECT 1
        FROM public.ig_accounts a
        WHERE a.id = _acc
          AND a.archived_at IS NULL
      )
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

REVOKE ALL ON FUNCTION public.can_view_account(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_account(uuid, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.can_mutate_account(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_mutate_account(uuid, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated;

-- ─── D. account_credential_flags (0009; depends on can_view_account) ───

CREATE OR REPLACE FUNCTION public.account_credential_flags(_account_id uuid)
RETURNS TABLE (has_password boolean, has_two_factor boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT (c.password_enc IS NOT NULL), (c.twofa_enc IS NOT NULL)
  FROM public.account_credentials c
  WHERE c.account_id = _account_id
    AND public.can_view_account(auth.uid(), _account_id)
$$;

GRANT EXECUTE ON FUNCTION public.account_credential_flags(uuid) TO authenticated;

-- ─── E. employee_can (0014; required by ig_accounts_guard + reveal) ───

CREATE OR REPLACE FUNCTION public.employee_can(_uid uuid, _perm text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $fn_employee_can$
DECLARE ep public.employee_permissions;
BEGIN
  IF auth.uid() IS NOT NULL AND _uid IS DISTINCT FROM auth.uid() THEN
    RETURN false;
  END IF;

  IF NOT public.has_role(_uid, 'employee') THEN
    RETURN false;
  END IF;

  SELECT * INTO ep FROM public.employee_permissions WHERE user_id = _uid;
  IF NOT FOUND THEN
    RETURN CASE _perm
      WHEN 'edit_notes' THEN true
      WHEN 'change_account_status' THEN true
      WHEN 'change_ads_status' THEN true
      WHEN 'reveal_credentials' THEN false
      ELSE false
    END;
  END IF;

  RETURN CASE _perm
    WHEN 'edit_notes' THEN ep.can_edit_notes
    WHEN 'change_account_status' THEN ep.can_change_account_status
    WHEN 'change_ads_status' THEN ep.can_change_ads_status
    WHEN 'reveal_credentials' THEN ep.can_reveal_credentials
    ELSE false
  END;
END;
$fn_employee_can$;

REVOKE ALL ON FUNCTION public.employee_can(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.employee_can(uuid, text) TO authenticated;

-- ─── G. ig_accounts_guard (0011) ───

CREATE OR REPLACE FUNCTION public.ig_accounts_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn_ig_accounts_guard$
DECLARE uid uuid := auth.uid();
BEGIN
  IF uid IS NULL THEN
    RETURN new;
  END IF;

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
      OR new.archived_at IS DISTINCT FROM old.archived_at
      OR new.archived_by IS DISTINCT FROM old.archived_by THEN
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
    IF old.employee_id IS DISTINCT FROM uid THEN
      RAISE EXCEPTION 'Account not found';
    END IF;

    IF new.internal_id IS DISTINCT FROM old.internal_id
      OR new.username IS DISTINCT FROM old.username
      OR new.username_normalized IS DISTINCT FROM old.username_normalized
      OR new.employee_id IS DISTINCT FROM old.employee_id
      OR new.profile_url IS DISTINCT FROM old.profile_url
      OR new.archived_at IS DISTINCT FROM old.archived_at
      OR new.archived_by IS DISTINCT FROM old.archived_by
      OR new.team_id IS DISTINCT FROM old.team_id
      OR new.team_leader_id IS DISTINCT FROM old.team_leader_id
      OR new.account_manager_id IS DISTINCT FROM old.account_manager_id
      OR new.ads_manager_id IS DISTINCT FROM old.ads_manager_id
      OR new.funding_status IS DISTINCT FROM old.funding_status
      OR new.error_description IS DISTINCT FROM old.error_description THEN
      RAISE EXCEPTION 'Forbidden';
    END IF;

    IF new.notes IS DISTINCT FROM old.notes AND NOT public.employee_can(uid, 'edit_notes') THEN
      RAISE EXCEPTION 'Forbidden';
    END IF;
    IF (new.account_status_id IS DISTINCT FROM old.account_status_id OR new.account_status IS DISTINCT FROM old.account_status)
      AND NOT public.employee_can(uid, 'change_account_status') THEN
      RAISE EXCEPTION 'Forbidden';
    END IF;
    IF (new.ads_status_id IS DISTINCT FROM old.ads_status_id OR new.ads_status IS DISTINCT FROM old.ads_status)
      AND NOT public.employee_can(uid, 'change_ads_status') THEN
      RAISE EXCEPTION 'Forbidden';
    END IF;

    new.updated_at := now();
    new.updated_by := uid;
    RETURN new;
  END IF;

  RAISE EXCEPTION 'Account not found';
END;
$fn_ig_accounts_guard$;

-- ─── H. Credentials (0013 set, 0014 reveal with employee branch) ───

CREATE OR REPLACE FUNCTION public.set_account_credentials(
  _account_id uuid,
  _password text DEFAULT NULL,
  _two_factor text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  k text;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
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
    CASE
      WHEN _password IS NOT NULL AND length(trim(_password)) > 0
        THEN extensions.pgp_sym_encrypt(_password, k)
      ELSE NULL
    END,
    CASE
      WHEN _two_factor IS NOT NULL AND length(trim(_two_factor)) > 0
        THEN extensions.pgp_sym_encrypt(_two_factor, k)
      ELSE NULL
    END,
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
    VALUES (
      _account_id,
      'two_factor',
      NULL,
      CASE WHEN length(trim(coalesce(_two_factor, ''))) > 0 THEN 'updated' ELSE 'cleared' END,
      uid
    );
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.reveal_account_credentials(_account_id uuid, _fields text[])
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  k text;
  rec public.account_credentials%ROWTYPE;
  out jsonb := '{}'::jsonb;
  f text;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF public.has_role(uid, 'admin') THEN
    NULL;
  ELSIF public.has_role(uid, 'manager')
    AND public.manager_can(uid, 'reveal_credentials')
    AND public.can_view_account(uid, _account_id) THEN
    NULL;
  ELSIF public.has_role(uid, 'employee')
    AND public.employee_can(uid, 'reveal_credentials')
    AND EXISTS (
      SELECT 1 FROM public.ig_accounts a
      WHERE a.id = _account_id
        AND a.employee_id = uid
        AND a.archived_at IS NULL
    ) THEN
    NULL;
  ELSE
    RAISE EXCEPTION 'Account not found';
  END IF;

  SELECT * INTO rec FROM public.account_credentials WHERE account_id = _account_id;
  IF NOT FOUND THEN
    RETURN out;
  END IF;

  k := public.dencore_credentials_key();
  FOREACH f IN ARRAY _fields LOOP
    IF f = 'password' AND rec.password_enc IS NOT NULL THEN
      out := out || jsonb_build_object('password', extensions.pgp_sym_decrypt(rec.password_enc, k));
    ELSIF f = 'twoFactor' AND rec.twofa_enc IS NOT NULL THEN
      out := out || jsonb_build_object('twoFactor', extensions.pgp_sym_decrypt(rec.twofa_enc, k));
    END IF;
  END LOOP;

  INSERT INTO public.activity_logs(account_id, field, old_value, new_value, changed_by)
  VALUES (_account_id, 'credential_reveal', NULL, array_to_string(_fields, ','), uid);

  RETURN out;
END;
$$;

GRANT EXECUTE ON FUNCTION public.set_account_credentials(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reveal_account_credentials(uuid, text[]) TO authenticated;

-- ─── I. Bulk / create account RPCs (0017) ───

CREATE OR REPLACE FUNCTION public.manager_can_create_ig_account(_uid uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.has_role(_uid, 'admin')
    OR (
      public.has_role(_uid, 'manager')
      AND (
        public.manager_can(_uid, 'create_accounts')
        OR public.manager_can(_uid, 'bulk_create_accounts')
      )
    );
$$;

REVOKE ALL ON FUNCTION public.manager_can_create_ig_account(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manager_can_create_ig_account(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.create_ig_account_with_credentials(
  _username text,
  _password text,
  _two_factor text DEFAULT NULL,
  _employee_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  k text;
  code text;
  acc_id uuid;
  st_acc uuid;
  st_ads uuid;
  uname text;
  n bigint;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF NOT public.manager_can_create_ig_account(uid) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  uname := trim(both '@' from _username);
  IF char_length(uname) > 30 OR uname !~ '^[a-zA-Z0-9._]+$' THEN
    RAISE EXCEPTION 'Invalid Instagram username';
  END IF;
  IF _password IS NULL OR length(trim(_password)) = 0 THEN
    RAISE EXCEPTION 'Password is required';
  END IF;

  SELECT COALESCE(MAX((substring(internal_id FROM 4))::bigint), 1000) + 1 INTO n FROM public.ig_accounts;
  code := 'IG-' || lpad(n::text, 4, '0');

  SELECT s.id INTO st_acc
  FROM public.account_statuses s
  WHERE s.is_active AND s.slug = 'working'
  ORDER BY s.sort_order
  LIMIT 1;
  IF st_acc IS NULL THEN
    SELECT s.id INTO st_acc
    FROM public.account_statuses s
    WHERE s.is_active
    ORDER BY s.sort_order, s.created_at
    LIMIT 1;
  END IF;

  SELECT s.id INTO st_ads
  FROM public.ads_statuses s
  WHERE s.is_active AND s.slug = 'not-running'
  ORDER BY s.sort_order
  LIMIT 1;
  IF st_ads IS NULL THEN
    SELECT s.id INTO st_ads
    FROM public.ads_statuses s
    WHERE s.is_active
    ORDER BY s.sort_order, s.created_at
    LIMIT 1;
  END IF;

  INSERT INTO public.ig_accounts (
    internal_id,
    username,
    profile_url,
    employee_id,
    account_status_id,
    ads_status_id
  ) VALUES (
    code,
    uname,
    'https://instagram.com/' || uname,
    _employee_id,
    st_acc,
    st_ads
  )
  RETURNING id INTO acc_id;

  k := public.dencore_credentials_key();
  INSERT INTO public.account_credentials (account_id, password_enc, twofa_enc, updated_by, updated_at)
  VALUES (
    acc_id,
    extensions.pgp_sym_encrypt(_password, k),
    CASE
      WHEN _two_factor IS NOT NULL AND length(trim(_two_factor)) > 0
        THEN extensions.pgp_sym_encrypt(_two_factor, k)
      ELSE NULL
    END,
    uid,
    now()
  );

  INSERT INTO public.activity_logs(account_id, field, old_value, new_value, changed_by)
  VALUES (acc_id, 'password', NULL, 'updated', uid);
  IF _two_factor IS NOT NULL AND length(trim(_two_factor)) > 0 THEN
    INSERT INTO public.activity_logs(account_id, field, old_value, new_value, changed_by)
    VALUES (acc_id, 'two_factor', NULL, 'updated', uid);
  END IF;

  RETURN acc_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_ig_account_with_credentials(text, text, text, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.ig_accounts_usernames_taken(_usernames text[])
RETURNS text[]
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF NOT public.manager_can_create_ig_account(uid) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  RETURN COALESCE(
    ARRAY(
      SELECT DISTINCT lower(trim(both '@' from u))
      FROM unnest(_usernames) AS u
      WHERE length(trim(both '@' from u)) > 0
        AND EXISTS (
          SELECT 1
          FROM public.ig_accounts a
          WHERE a.username_normalized = lower(trim(both '@' from u))
             OR lower(a.username) = lower(trim(both '@' from u))
        )
    ),
    ARRAY[]::text[]
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.ig_accounts_usernames_taken(text[]) TO authenticated;

-- ─── J. profile_emails (0006) ───

CREATE OR REPLACE FUNCTION public.profile_emails()
RETURNS TABLE (id uuid, email text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.id, p.email FROM public.profiles p
  WHERE p.id = auth.uid() OR public.has_role(auth.uid(), 'admin'::public.app_role)
$$;

REVOKE EXECUTE ON FUNCTION public.profile_emails() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.profile_emails() TO authenticated;

-- ─── K. RLS policies (after security helpers restored; 0000 profiles, 0006 logs) ───

DROP POLICY IF EXISTS "profiles read scoped" ON public.profiles;
DROP POLICY IF EXISTS "profiles read" ON public.profiles;
CREATE POLICY "profiles read" ON public.profiles
  FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "logs read" ON public.activity_logs;
CREATE POLICY "logs read" ON public.activity_logs
  FOR SELECT TO authenticated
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
