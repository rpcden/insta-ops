-- Minimal patch: employee notes + account/ads status on assigned accounts.
-- Run if saves still fail after 0010 (or when 0010 could not be pasted in full).
-- Idempotent: safe to re-run.

CREATE TABLE IF NOT EXISTS public.employee_permissions (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  can_edit_notes boolean NOT NULL DEFAULT true,
  can_change_account_status boolean NOT NULL DEFAULT true,
  can_change_ads_status boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL
);

INSERT INTO public.employee_permissions (user_id)
SELECT ur.user_id FROM public.user_roles ur
WHERE ur.role = 'employee'::public.app_role
ON CONFLICT (user_id) DO NOTHING;

UPDATE public.employee_permissions
SET
  can_edit_notes = true,
  can_change_account_status = true,
  can_change_ads_status = true
WHERE can_edit_notes = false
   OR can_change_account_status = false
   OR can_change_ads_status = false;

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
