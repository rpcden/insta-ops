-- Manager permission: bulk add Instagram accounts (Home → Bulk), independent from single create.

ALTER TABLE public.manager_permissions
  ADD COLUMN IF NOT EXISTS can_bulk_create_accounts boolean NOT NULL DEFAULT false;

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
