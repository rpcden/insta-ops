-- Employee permission: view/copy password and 2FA on assigned accounts (admin-granted).
-- Idempotent forward migration.

ALTER TABLE public.employee_permissions
  ADD COLUMN IF NOT EXISTS can_reveal_credentials boolean NOT NULL DEFAULT false;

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

CREATE OR REPLACE FUNCTION public.set_employee_permissions(_user_id uuid, _permissions jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn_set_employee_permissions$
DECLARE
  uid uuid := auth.uid();
  old_row public.employee_permissions;
  new_row public.employee_permissions;
BEGIN
  IF NOT public.has_role(uid, 'admin') THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = 'employee'::public.app_role
  ) THEN
    RAISE EXCEPTION 'User is not an employee';
  END IF;

  SELECT * INTO old_row FROM public.employee_permissions WHERE user_id = _user_id;

  INSERT INTO public.employee_permissions (
    user_id,
    can_edit_notes,
    can_change_account_status,
    can_change_ads_status,
    can_reveal_credentials,
    updated_at,
    updated_by
  ) VALUES (
    _user_id,
    COALESCE((_permissions->>'can_edit_notes')::boolean, true),
    COALESCE((_permissions->>'can_change_account_status')::boolean, true),
    COALESCE((_permissions->>'can_change_ads_status')::boolean, true),
    COALESCE((_permissions->>'can_reveal_credentials')::boolean, false),
    now(),
    uid
  )
  ON CONFLICT (user_id) DO UPDATE SET
    can_edit_notes = EXCLUDED.can_edit_notes,
    can_change_account_status = EXCLUDED.can_change_account_status,
    can_change_ads_status = EXCLUDED.can_change_ads_status,
    can_reveal_credentials = EXCLUDED.can_reveal_credentials,
    updated_at = now(),
    updated_by = uid
  RETURNING * INTO new_row;

  INSERT INTO public.security_audit_logs(subject_user_id, field, old_value, new_value, changed_by)
  VALUES (
    _user_id,
    'employee_permissions',
    CASE WHEN old_row IS NULL THEN NULL ELSE row_to_json(old_row)::text END,
    row_to_json(new_row)::text,
    uid
  );
END;
$fn_set_employee_permissions$;

GRANT EXECUTE ON FUNCTION public.set_employee_permissions(uuid, jsonb) TO authenticated;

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

GRANT EXECUTE ON FUNCTION public.reveal_account_credentials(uuid, text[]) TO authenticated;
