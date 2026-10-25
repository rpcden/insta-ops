-- Employee assigned-account access: RLS policies call can_view_account / can_mutate_account /
-- has_role as the logged-in user. Without EXECUTE on authenticated, Postgres may error
-- (including when evaluating OR branches) with "permission denied for function …".
-- Also harden definer helpers and ig_accounts_guard for employee notes-only updates.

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

CREATE OR REPLACE FUNCTION public.ig_accounts_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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
    IF new.notes IS DISTINCT FROM old.notes
      AND new.internal_id IS NOT DISTINCT FROM old.internal_id
      AND new.username IS NOT DISTINCT FROM old.username
      AND new.username_normalized IS NOT DISTINCT FROM old.username_normalized
      AND new.employee_id IS NOT DISTINCT FROM old.employee_id
      AND new.account_status_id IS NOT DISTINCT FROM old.account_status_id
      AND new.ads_status_id IS NOT DISTINCT FROM old.ads_status_id
      AND new.account_status IS NOT DISTINCT FROM old.account_status
      AND new.ads_status IS NOT DISTINCT FROM old.ads_status
      AND new.profile_url IS NOT DISTINCT FROM old.profile_url
      AND new.archived_at IS NOT DISTINCT FROM old.archived_at
      AND new.archived_by IS NOT DISTINCT FROM old.archived_by
      AND new.team_id IS NOT DISTINCT FROM old.team_id
      AND new.team_leader_id IS NOT DISTINCT FROM old.team_leader_id
      AND new.account_manager_id IS NOT DISTINCT FROM old.account_manager_id
      AND new.ads_manager_id IS NOT DISTINCT FROM old.ads_manager_id
      AND new.funding_status IS NOT DISTINCT FROM old.funding_status
      AND new.error_description IS NOT DISTINCT FROM old.error_description THEN
      new.updated_at := now();
      new.updated_by := uid;
      RETURN new;
    END IF;
    RAISE EXCEPTION 'Forbidden';
  END IF;

  RAISE EXCEPTION 'Account not found';
END;
$$;

REVOKE ALL ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated;

REVOKE ALL ON FUNCTION public.can_view_account(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_account(uuid, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.can_mutate_account(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_mutate_account(uuid, uuid) TO authenticated;
