-- Manager permissions: manage Account Status and Ads Status catalogues (independent flags).
-- Idempotent; does not modify prior migrations.

ALTER TABLE public.manager_permissions
  ADD COLUMN IF NOT EXISTS can_manage_account_statuses boolean NOT NULL DEFAULT false;

ALTER TABLE public.manager_permissions
  ADD COLUMN IF NOT EXISTS can_manage_ads_statuses boolean NOT NULL DEFAULT false;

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
    can_view_inventory, can_view_account_details, can_create_accounts, can_edit_account_fields,
    can_edit_notes, can_change_account_status, can_change_ads_status, can_assign_employees,
    can_bulk_edit, can_view_reports, can_export_data, can_reveal_credentials, can_view_activity,
    can_set_credentials, can_manage_account_statuses, can_manage_ads_statuses,
    updated_at, updated_by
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
    COALESCE((_permissions->>'can_manage_account_statuses')::boolean, false),
    COALESCE((_permissions->>'can_manage_ads_statuses')::boolean, false),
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

DO $policies$
BEGIN
  IF to_regclass('public.account_statuses') IS NOT NULL THEN
    DROP POLICY IF EXISTS "account statuses admin write" ON public.account_statuses;
    CREATE POLICY "account statuses manage write" ON public.account_statuses
      FOR ALL TO authenticated
      USING (
        public.has_role(auth.uid(), 'admin')
        OR public.manager_can(auth.uid(), 'manage_account_statuses')
      )
      WITH CHECK (
        public.has_role(auth.uid(), 'admin')
        OR public.manager_can(auth.uid(), 'manage_account_statuses')
      );
  END IF;

  IF to_regclass('public.ads_statuses') IS NOT NULL THEN
    DROP POLICY IF EXISTS "ads statuses admin write" ON public.ads_statuses;
    CREATE POLICY "ads statuses manage write" ON public.ads_statuses
      FOR ALL TO authenticated
      USING (
        public.has_role(auth.uid(), 'admin')
        OR public.manager_can(auth.uid(), 'manage_ads_statuses')
      )
      WITH CHECK (
        public.has_role(auth.uid(), 'admin')
        OR public.manager_can(auth.uid(), 'manage_ads_statuses')
      );
  END IF;
END;
$policies$;

CREATE OR REPLACE FUNCTION public.delete_account_status(_id uuid, _replacement_id uuid DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  cnt bigint;
  uid uuid := auth.uid();
BEGIN
  IF NOT public.has_role(uid, 'admin')
     AND NOT public.manager_can(uid, 'manage_account_statuses') THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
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
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  cnt bigint;
  uid uuid := auth.uid();
BEGIN
  IF NOT public.has_role(uid, 'admin')
     AND NOT public.manager_can(uid, 'manage_ads_statuses') THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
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
