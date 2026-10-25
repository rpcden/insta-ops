-- Admin-configured employee edit permissions on assigned accounts.
-- Defaults: notes + both statuses enabled until Admin restricts.
-- Uses tagged dollar-quotes so multi-function scripts parse reliably in Supabase SQL Editor.

CREATE TABLE IF NOT EXISTS public.employee_permissions (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  can_edit_notes boolean NOT NULL DEFAULT true,
  can_change_account_status boolean NOT NULL DEFAULT true,
  can_change_ads_status boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL
);

ALTER TABLE public.employee_permissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "employee permissions read" ON public.employee_permissions;
CREATE POLICY "employee permissions read" ON public.employee_permissions
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR user_id = auth.uid());

DROP POLICY IF EXISTS "employee permissions admin write" ON public.employee_permissions;
CREATE POLICY "employee permissions admin write" ON public.employee_permissions
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

INSERT INTO public.employee_permissions (user_id)
SELECT ur.user_id FROM public.user_roles ur
WHERE ur.role = 'employee'::public.app_role
ON CONFLICT (user_id) DO NOTHING;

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
      ELSE false
    END;
  END IF;

  RETURN CASE _perm
    WHEN 'edit_notes' THEN ep.can_edit_notes
    WHEN 'change_account_status' THEN ep.can_change_account_status
    WHEN 'change_ads_status' THEN ep.can_change_ads_status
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
    updated_at,
    updated_by
  ) VALUES (
    _user_id,
    COALESCE((_permissions->>'can_edit_notes')::boolean, true),
    COALESCE((_permissions->>'can_change_account_status')::boolean, true),
    COALESCE((_permissions->>'can_change_ads_status')::boolean, true),
    now(),
    uid
  )
  ON CONFLICT (user_id) DO UPDATE SET
    can_edit_notes = EXCLUDED.can_edit_notes,
    can_change_account_status = EXCLUDED.can_change_account_status,
    can_change_ads_status = EXCLUDED.can_change_ads_status,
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

CREATE OR REPLACE FUNCTION public.user_roles_employee_seed()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn_user_roles_employee_seed$
BEGIN
  IF new.role = 'employee'::public.app_role THEN
    INSERT INTO public.employee_permissions (user_id) VALUES (new.user_id)
    ON CONFLICT (user_id) DO NOTHING;
  END IF;
  IF TG_OP = 'UPDATE' AND old.role = 'employee'::public.app_role AND new.role <> 'employee'::public.app_role THEN
    DELETE FROM public.employee_permissions WHERE user_id = new.user_id;
  END IF;
  RETURN new;
END;
$fn_user_roles_employee_seed$;

DROP TRIGGER IF EXISTS user_roles_employee_seed ON public.user_roles;
CREATE TRIGGER user_roles_employee_seed
  AFTER INSERT OR UPDATE ON public.user_roles
  FOR EACH ROW
  EXECUTE FUNCTION public.user_roles_employee_seed();

-- ig_accounts_guard: same manager/admin rules as 0009; employee branch uses employee_can (from this migration).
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
